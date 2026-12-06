import uuid
"""Local docking service. Run from the main project with the provided launcher."""
import json
import os
import re
import tempfile
import threading
import traceback
import shutil
import importlib.util
import subprocess
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel
from docking_stages import start_trace, Stage
from cpi_data import ROOT, connect, init, normalize
from cpi_sequence_docking import predict_and_dock, structure_home, p2rank_directory
from docking.targets import verify_target, validate_ligand, VerificationUnavailable
from cpi_contacts import analyze
from cpi_job_errors import classify_failure, failure_detail
from cpi_motion import plan, heavy_coordinates
from rdkit import Chem
import numpy as np

app = FastAPI(title="Local CPI docking")
app.add_middleware(CORSMiddleware, allow_origins=[os.getenv("PERCEIVER_APP_URL","http://127.0.0.1:8000"), os.getenv("PERCEIVER_APP_URL","http://127.0.0.1:8000").replace("127.0.0.1","localhost")],allow_methods=["GET","POST"],allow_headers=["Content-Type"])
pool = ThreadPoolExecutor(max_workers=2)
guard = threading.Lock()
with init() as db:
    interrupted = dict(pose_available=False, stage="interrupted",
                       detail="Docking service restarted during this job. Submit the pair again.")
    db.execute("UPDATE jobs SET status='failed', result=?, error=? WHERE status IN ('queued','running')",
               (json.dumps(interrupted), interrupted["detail"]))

class Query(BaseModel):
    dataset: str = "davis"
    smiles: str
    sequence: str
    method: str = "dock"
    no_cache: bool = False

def execute(jid, smiles, sequence, no_cache):
    with connect() as db:
        db.execute("UPDATE jobs SET status='running' WHERE id=?", (jid,))
    parent = ROOT / "processed/predicted" / jid
    def progress(stage, timings):
        with connect() as db:
            db.execute("UPDATE jobs SET result=? WHERE id=?",
                       (json.dumps(dict(stage=stage, timings=timings)), jid))
    timings = start_trace(progress)
    try:
        parent.mkdir(parents=True, exist_ok=True)
        folder = parent / ("run-" + uuid.uuid4().hex)
        folder.mkdir()  # Inherit the project ACL for persisted artifacts.
        docking = predict_and_dock(smiles, sequence, folder, force_rebuild=no_cache)
        result = dict(pose_available=True, docking=docking, route=docking["protein_source"],
                      directory=folder.name, artifact_base=f"/api/jobs/{jid}/files")
        warnings = []
        try:
            result["contacts"] = analyze(folder)["contacts"]
        except Exception as exc:
            warnings.append(dict(stage="contacts", detail=str(exc), traceback=traceback.format_exc()))
            result["contacts"] = None
        try:
            with Stage("motion"):
                ligand = Chem.SDMolSupplier(str(folder / "ligand.sdf"))[0]
                result["motion"] = plan(np.asarray(ligand.GetConformer().GetPositions()),
                                        heavy_coordinates((folder / "protein.pdb").read_text()))
        except Exception as exc:
            warnings.append(dict(stage="motion", detail=str(exc), traceback=traceback.format_exc()))
            result["motion"] = dict(available=False)
        result["warnings"] = warnings
        state, error = "completed", None
    except Exception as exc:
        error = traceback.format_exc()
        stage = getattr(exc, "docking_stage", None) or classify_failure(error)
        result = dict(pose_available=False,stage=stage,detail=failure_detail(stage)+" "+error.strip().splitlines()[-1])
        state = "failed"
    result["timings"] = timings
    with connect() as db:
        db.execute("UPDATE jobs SET status=?,result=?,error=? WHERE id=?",(state,json.dumps(result),error,jid))

@app.get("/api/complexes")
def health():
    return []


@app.get("/api/capabilities")
def capabilities():
    home = structure_home()
    python = Path(os.environ.get("CPI_STRUCTURE_PYTHON", str(home / ("Scripts/python.exe" if os.name == "nt" else "bin/python"))))
    p2rank = p2rank_directory() / "bin/p2rank.jar"
    checks = {
        "vina": (ROOT / "tools/vina.exe").is_file(),
        "meeko": importlib.util.find_spec("meeko") is not None,
        "openbabel": importlib.util.find_spec("openbabel") is not None,
        "plip": importlib.util.find_spec("plip") is not None,
        "folding_python": python.is_file(),
        "p2rank": p2rank.is_file(),
        "java": shutil.which("java") is not None,
    }
    checks['folding_dependencies'] = False
    checks['cuda'] = False
    weights = home / 'huggingface' / 'hub' / 'models--facebook--esmfold_v1' / 'snapshots'
    checks['folding_weights'] = any(p.stat().st_size > 1_000_000_000 for p in weights.glob('*/pytorch_model.bin'))
    runtime_error = ''
    if checks['folding_python']:
        try:
            probe = subprocess.run([str(python), '-c',
                'import torch; from transformers import EsmForProteinFolding; print(int(torch.cuda.is_available()))'],
                capture_output=True, text=True, timeout=30)
            checks['folding_dependencies'] = probe.returncode == 0
            checks['cuda'] = probe.returncode == 0 and probe.stdout.strip().endswith('1')
            runtime_error = probe.stderr.strip().splitlines()[-1] if probe.stderr.strip() else ''
        except (OSError, subprocess.TimeoutExpired) as exc:
            runtime_error = str(exc)
    missing = []
    if not checks["folding_python"]:
        missing.append(f"ESMFold Python environment missing: {python}. Set CPI_STRUCTURE_PYTHON.")
    if not checks["p2rank"]:
        missing.append(f"P2Rank missing: {p2rank}. Set CPI_P2RANK_HOME.")
    if not checks["java"]:
        missing.append("Java is not on PATH; P2Rank requires Java 17 or newer.")
    if not checks['folding_dependencies']:
        missing.append('Folding Python dependencies are not ready. ' + runtime_error)
    if not checks['cuda']:
        missing.append('CUDA is not available in the folding environment.')
    if not checks['folding_weights']:
        missing.append('ESMFold model weights have not finished downloading.')
    for name in ("vina", "meeko", "openbabel", "plip"):
        if not checks[name]:
            missing.append(f"Required docking dependency missing: {name}.")
    return dict(checks=checks, missing=missing,
                docking_available=all(checks[k] for k in ("vina", "meeko", "openbabel")),
                alphafold_db_docking_available=all(checks[k] for k in ("p2rank", "java", "vina", "meeko")),
                folding_environment_available=all(checks[k] for k in ("folding_python", "folding_dependencies", "folding_weights", "cuda", "p2rank", "java")),
                detail="Folding additionally requires usable ESMFold weights and sufficient memory; each job reports its actual outcome.")

@app.post("/api/jobs")
def submit(q: Query):
    try:
        validate_ligand(q.smiles)
        jid,smiles,sequence,key=normalize(q.smiles,q.sequence)
        verify_target(sequence)
    except VerificationUnavailable as error:
        raise HTTPException(503,str(error))
    except ValueError as error:
        raise HTTPException(400,str(error))
    with guard, connect() as db:
        previous=db.execute("SELECT status FROM jobs WHERE id=?",(jid,)).fetchone()
        if not previous or previous["status"]=="failed" or (q.no_cache and previous["status"] not in ("queued","running")):
            db.execute("INSERT OR REPLACE INTO jobs VALUES (?,?,?,?,?)",(jid,jid,"queued",None,None))
            db.commit()
            pool.submit(execute,jid,smiles,sequence,q.no_cache)
    return {"id":jid}

@app.get("/api/jobs/{jid}")
def status(jid: str, request: Request):
    with connect() as db:
        row=db.execute("SELECT * FROM jobs WHERE id=?",(jid,)).fetchone()
    if row is None: raise HTTPException(404,"Job not found.")
    result=dict(row)
    result["result"]=json.loads(result["result"]) if result["result"] else None
    if result["result"] and result["result"].get("artifact_base"):
        result["result"]["artifact_base"]=str(request.base_url).rstrip("/")+result["result"]["artifact_base"]
    if result["status"] in ("queued", "running") and result["result"]:
        result["stage"] = result["result"].get("stage")
    if result["status"]=="failed":
        result.update(stage=result["result"]["stage"],detail=result["result"]["detail"])
    return result


@app.get("/api/jobs/{jid}/error")
def job_error(jid: str):
    with connect() as db:
        row = db.execute("SELECT status,result,error FROM jobs WHERE id=?", (jid,)).fetchone()
    if row is None:
        raise HTTPException(404, "Job not found.")
    result = json.loads(row["result"]) if row["result"] else {}
    return dict(id=jid, status=row["status"], stage=result.get("stage"),
                detail=result.get("detail"), traceback=row["error"], timings=result.get("timings", []))

@app.get("/api/jobs/{jid}/files/{name}")
def artifact(jid: str, name: str):
    if not re.fullmatch("[0-9a-f]{64}",jid) or name not in ("protein.pdb","pocket.pdb","ligand.sdf","metadata.json","graph.npz"):
        raise HTTPException(404)
    with connect() as db:
        row = db.execute("SELECT status, result FROM jobs WHERE id=?", (jid,)).fetchone()
    if not row or row["status"] != "completed":
        raise HTTPException(404, "Pose files are available after a successful docking run.")
    record = json.loads(row["result"])
    folder = ROOT / "processed/predicted" / jid / record.get("directory", "")
    if not (folder/name).is_file(): raise HTTPException(404)
    if name=="metadata.json":
        result=json.loads((folder/name).read_text())
        analysis = folder / "interaction_analysis.json"
        result["interaction_analysis"] = json.loads(analysis.read_text()) if analysis.is_file() else None
        return result
    return FileResponse(folder/name, filename=name)
