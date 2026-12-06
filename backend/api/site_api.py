"""The /api/* endpoints the cpi.html front end calls.

That page was written against the project partner's 3D demo backend. This module implements the
same contract on top of our own trained models, so the page works as the project's real interface:

  POST /api/predict          affinity score for a pair, plus whether a solved structure exists
  GET  /api/pairs            browse and search the cleaned Davis / KIBA / Metz data
  GET  /api/pairs/{id}       one pair, with the laboratory measurements behind it
  POST /api/jobs             the docking job. Honest 503 until the 3D service is connected.
  GET  /api/coverage         how much of the data has a solved structure

Field names and shapes are dictated by cpi.js and are not ours to choose: `score_label`,
`source_measurements`, `sequence_limit` and so on are read directly by that file.
"""
import hashlib
import json
import os
import re
import sqlite3
import sys
from functools import lru_cache
from pathlib import Path

import httpx
import pandas as pd
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, field_validator
from docking.inputs import clean_sequence
from docking.targets import verify_target, validate_ligand, VerificationUnavailable

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'model'))

import predict_api                      # noqa: E402
from api import advisor, assistant, structures  # noqa: E402
from api import accounts

router = APIRouter(prefix='/api')

DATASETS = ('davis', 'kiba', 'metz')
DOCKING_TIMEOUT = 900.0          # folding plus docking can take ten minutes
PAGE = 50


class AssistRequest(BaseModel):
    context: dict = {}
    question: str = ''
    history: list = []


class Query2D(BaseModel):
    dataset: str = 'davis'
    smiles: str
    sequence: str
    method: str = 'lookup'
    no_cache: bool = False

    @field_validator("sequence")
    @classmethod
    def normalize_sequence(cls, value):
        return clean_sequence(value)

    @field_validator('smiles')
    @classmethod
    def valid_ligand(cls, value):
        validate_ligand(value)
        return value.strip()


@lru_cache(maxsize=4)
def table(name):
    """The cleaned dataset, with a stable id per row so the page can link back to it."""
    if name not in DATASETS:
        raise HTTPException(status_code=404, detail=f'Unknown dataset {name!r}')
    path = ROOT / "data" / f"{name}.csv"
    if not path.is_file():
        return pd.DataFrame(columns=["id", "smiles", "sequence", "label"])
    frame = pd.read_csv(path)
    frame['id'] = [
        hashlib.md5(f'{s}|{q}'.encode()).hexdigest()[:12]
        for s, q in zip(frame['smiles'], frame['sequence'])
    ]
    return frame


def measurements_for(name, smiles, sequence):
    """Every laboratory value recorded for this exact pair, so a prediction can be checked."""
    frame = table(name)
    rows = frame[(frame['smiles'] == smiles) & (frame['sequence'] == sequence)]
    return [{'original_score': round(float(r.label), 4), 'row_id': int(i)}
            for i, r in rows.iterrows()]


@router.get('/examples')
def dataset_examples(dataset: str = 'davis'):
    if dataset not in DATASETS:
        raise HTTPException(404, 'Unknown dataset.')
    path = ROOT / 'data' / 'dataset_examples.json'
    if not path.is_file():
        raise HTTPException(503, 'Dataset samples have not been prepared.')
    return json.loads(path.read_text(encoding='utf-8')).get(dataset, [])


@router.get('/pairs')
def pairs(dataset: str = 'davis', q: str = '', matched: bool = False, offset: int = 0):
    """Search the dataset. `matched` keeps only pairs we can show a real structure for.

    A search looks through the WHOLE dataset, not a window of it - with 30k to 118k rows per
    dataset, scanning a slice meant a specific compound would usually not be found. Only the
    unfiltered browse is paged, since there is nothing to search for there.
    """
    frame = table(dataset)
    if q:
        needle = q.strip()
        frame = frame[frame['smiles'].str.contains(needle, case=False, regex=False)
                       | frame['sequence'].str.upper().str.contains(needle.upper(), regex=False)]
        total = len(frame)
        frame = frame.iloc[offset:]
    else:
        total = len(frame)
        frame = frame.iloc[offset:]

    found = []
    for _, row in frame.iterrows():
        if matched:
            hit = structures.find(row['smiles'], row['sequence'])
            available = hit['level'] in ('exact_complex', 'same_target', 'same_compound')
            if not available:
                continue
        else:
            available = None            # not looked up: checking every row would be far too slow
        found.append({
            'id': row['id'],
            'smiles': row['smiles'],
            'sequence_preview': row['sequence'][:28] + '…',
            'pose_available': available,
            'total_matches': total,
        })
        if len(found) >= PAGE:
            break
    return found


@router.get('/pairs/{pair_id}')
def pair(pair_id: str, dataset: str = 'davis'):
    frame = table(dataset)
    rows = frame[frame['id'] == pair_id]
    if rows.empty:
        raise HTTPException(status_code=404, detail='No such pair in this dataset.')
    row = rows.iloc[0]
    return {
        'id': pair_id,
        'smiles': row['smiles'],
        'sequence': row['sequence'],
        'measurements': measurements_for(dataset, row['smiles'], row['sequence']),
    }


def require_verified_target(sequence):
    try:
        verify_target(sequence)
    except VerificationUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post('/predict')
def predict(request: Query2D, http_request: Request):
    """The affinity score, in the shape cpi.js expects."""
    require_verified_target(request.sequence)
    dataset = request.dataset if request.dataset in DATASETS else 'davis'
    user = accounts.session_user(http_request, required=False) if http_request.cookies.get(accounts.COOKIE) else None
    try:
        result = predict_api.predict(request.smiles, request.sequence, dataset)
    except predict_api.InvalidInput as error:
        raise HTTPException(status_code=422, detail=str(error))

    sequence = ''.join(request.sequence.split())
    structure = structures.find(request.smiles, sequence)
    suggestion = advisor.advise(request.smiles, sequence)

    response = {
        'score': result['score'],
        'score_label': result['unit'],
        'band': result['band'],
        'confidence': result['confidence'],
        'confidence_label': result['confidence_label'],
        'dataset': dataset,
        'bands': {'strong': predict_api.registry()[dataset]['bands']['strong'],
                  'moderate': predict_api.registry()[dataset]['bands']['moderate']},
        'measurement_table_available': (ROOT / "data" / f"{dataset}.csv").is_file(),
        'source_measurements': measurements_for(dataset, request.smiles, sequence),
        'truncated': result['truncated'],
        'sequence_limit': result['sequence_limit'],
        'sequence_tokens': result['sequence_tokens'],
        'similarity_to_training': result['similarity_to_training'],
        'warnings': result['warnings'],
        'structure': structure,
        'advice': {
            'recommended': suggestion['recommended'],
            'confidence': suggestion['confidence'],
            'summary': suggestion['summary'],
            'options': suggestion['options'],
        },
    }
    if user:
        try:
            accounts.save_prediction(user['id'], request, response)
        except sqlite3.Error:
            response['warnings'] = [*response.get('warnings', []), 'This prediction could not be saved to your history.']
    return response


# Docking runs in the partner's service (AutoDock Vina, P2Rank, PLIP). Point this at it and the
# job endpoints forward there; leave it unset and they say so honestly instead of faking a job.
#   $env:PERCEIVER_DOCKING_URL = "http://192.168.1.42:8010"
DOCKING_URL = os.environ.get('PERCEIVER_DOCKING_URL', '').rstrip('/')
NOT_CONNECTED = ('Pose prediction by docking is not connected to this server. A solved '
                 'experimental structure is shown instead when one exists. To connect it, set '
                 'PERCEIVER_DOCKING_URL - see docs/3D_INTEGRATION.md.')


def _forward(method, path, json_body=None):
    """Pass a job request through to the docking service, unchanged."""
    if not DOCKING_URL:
        raise HTTPException(status_code=503, detail=NOT_CONNECTED)
    try:
        with httpx.Client(timeout=DOCKING_TIMEOUT) as client:
            response = client.request(method, f'{DOCKING_URL}{path}', json=json_body)
    except httpx.HTTPError as error:
        raise HTTPException(
            status_code=503,
            detail=f'The docking service at {DOCKING_URL} did not answer ({error}). Check it is '
                   f'running with --host 0.0.0.0 and that both machines are on the same network.')
    if response.status_code >= 400:
        try:
            detail = response.json().get('detail', response.text[:200])
        except ValueError:
            detail = response.text[:200]
        raise HTTPException(status_code=response.status_code, detail=detail)
    return response.json()


@router.get('/docking/status')
def docking_status():
    """Is a docking service configured, and is it answering?"""
    if not DOCKING_URL:
        return {'connected': False, 'url': None, 'detail': NOT_CONNECTED}
    try:
        with httpx.Client(timeout=5.0) as client:
            ok = client.get(f'{DOCKING_URL}/api/complexes').status_code < 500
        return {'connected': ok, 'url': DOCKING_URL,
                'detail': 'Reachable.' if ok else 'Configured but returning errors.'}
    except httpx.HTTPError as error:
        return {'connected': False, 'url': DOCKING_URL, 'detail': f'Not reachable: {error}'}


@router.post('/jobs')
def jobs(request: Query2D):
    """Start a docking job on the partner's service."""
    require_verified_target(request.sequence)
    return _forward('POST', '/api/jobs', request.model_dump())


@router.get('/jobs/{job_id}')
def job_status(job_id: str):
    data = _forward('GET', f'/api/jobs/{job_id}')
    if (data.get('result') or {}).get('artifact_base'):
        data['result']['artifact_base'] = f'/api/jobs/{job_id}/files'
    return data


@router.get('/jobs/{job_id}/error')
def job_error(job_id: str):
    return _forward('GET', f'/api/jobs/{job_id}/error')


@router.get('/docking/capabilities')
def docking_capabilities():
    return _forward('GET', '/api/capabilities')


@router.get('/jobs/{job_id}/files/{name}')
def pose_file(job_id: str, name: str):
    if not re.fullmatch(r'[0-9a-f]{64}', job_id) or name not in {
        'protein.pdb', 'pocket.pdb', 'ligand.sdf', 'metadata.json'
    }:
        raise HTTPException(404, 'Unknown pose artifact.')
    if not DOCKING_URL:
        raise HTTPException(503, NOT_CONNECTED)
    try:
        upstream = httpx.get(f'{DOCKING_URL}/api/jobs/{job_id}/files/{name}', timeout=45)
    except httpx.HTTPError as exc:
        raise HTTPException(503, 'The docking service could not serve the pose files.') from exc
    return Response(upstream.content, status_code=upstream.status_code,
                    media_type=upstream.headers.get('content-type', 'application/octet-stream'))


def experimental_tools():
    # Use the docking pipeline's coordinate cache and contacting-chain validation.
    scripts = str(ROOT / 'docking' / 'scripts')
    if scripts not in sys.path:
        sys.path.insert(0, scripts)
    import cpi_experimental
    return cpi_experimental


@router.get('/structures/{pdb_id}.pdb')
def experimental_coordinates(pdb_id: str):
    if not re.fullmatch('[0-9][A-Za-z0-9]{3}', pdb_id):
        raise HTTPException(422, 'Enter a four-character PDB identifier starting with a digit.')
    try:
        path = experimental_tools().pdb_file(pdb_id)
    except (OSError, ValueError) as exc:
        raise HTTPException(502, f'RCSB coordinates for {pdb_id} are unavailable: {exc}') from exc
    return FileResponse(path, media_type='chemical/x-pdb', filename=path.name)


@router.post('/experimental/pose')
def experimental_pose(request: Query2D):
    hit = structures.find(request.smiles, request.sequence)
    code = hit.get('ligand_code')
    indexed_ids = structures.index() or {}
    target_ids = set(indexed_ids.get('sequences', {}).get(request.sequence, []))
    candidates = [p for p in hit['pdb_ids'] if p in target_ids]
    if hit['level'] != 'exact_complex' or not code or not candidates:
        raise HTTPException(404, 'No experimental complex matches this compound and sequence. Select the docking route to compute a pose.')
    tools = experimental_tools()
    errors = []
    for pdb_id in candidates:
        try:
            coords = tools.pdb_file(pdb_id).read_text(encoding='ascii')
            filtered = '\n'.join(line for line in coords.splitlines()
                                 if not line.startswith('HETATM') or line[17:20].strip() == code)
            _, _, site = tools.experimental_pocket(filtered, request.sequence)
            return dict(pdb_id=pdb_id, ligand_code=code, **site)
        except (OSError, ValueError) as exc:
            errors.append(f'{pdb_id}: {exc}')
    raise HTTPException(422, 'Could not verify the bound ligand on the submitted target. ' + ' | '.join(errors))


@router.get('/models')
def served_models():
    """What each dataset's served model is and how accurate it measurably is.

    The About page reads this instead of repeating figures in the markup, so the page can never
    drift from the checkpoints actually loaded. Everything here comes from models/registry.json.
    """
    out = {}
    for name, spec in predict_api.registry().items():
        bands = spec['bands']
        out[name] = {
            'unit': spec['unit'],
            'bands': {'strong': bands['strong'], 'moderate': bands['moderate'],
                      'source': bands['source'], 'floor_note': bands.get('floor_note')},
            'test_mse': spec['test_mse'],
            'test_rmse': round(spec['test_mse'] ** .5, 3) if spec.get('test_mse') else None,
            'test_ci': spec.get('test_ci'),
            'paper_mse': spec['paper_mse'],
            'paper_ci': spec.get('paper_ci'),
            'guess_average_mse': spec['guess_average_mse'],
            'checkpoints': len(spec['checkpoints']),
            'training_compounds': spec['scope']['compounds'],
            'training_proteins': spec['scope']['proteins'],
            'rows': int(len(table(name))) if (ROOT / 'data' / f'{name}.csv').is_file() else None,
            'why': spec['why'],
        }
    return {'models': out,
            'split': 'novel pair, fold 0 - the test set shares no compound and no protein with training',
            'warning': 'Each dataset has its own scale. Scores from different models must never be '
                       'compared with one another.'}


@router.get('/coverage')
def coverage():
    stats = structures.stats()
    return {
        'processed': stats.get('source_rows', 0),
        'valid_pairs': stats.get('exact_pairs', 0),
        'pose_ready_pairs': stats.get('exact_pairs', 0),
        'animation_ready_pairs': 0,
        'structures': stats,
        'datasets': {name: int(len(table(name))) for name in DATASETS},
    }


@router.post('/assist')
def assist(request: AssistRequest):
    """Explain a result, or answer a question about it. Grounded - see backend/assistant.py."""
    return assistant.ask(request.context, request.question, request.history)


@router.get('/assist/status')
def assist_status():
    return {'available': assistant.available(), 'model': assistant.MODEL}
