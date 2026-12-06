# Backend

The affinity API, the Perceiver CPI model, the structure pipeline and the data tooling.

| Folder | Contents |
| --- | --- |
| `api/` | FastAPI application and its tests |
| `model/` | Perceiver CPI implementation; `predict_api.py` is the only entry point the API uses |
| `docking/` | Docking service, its stages and the bundled `vina.exe` |
| `weights/` | Trained checkpoints, `registry.json` and the per-dataset model cards |
| `data/` | Dataset preparation, split construction, structure index builder |
| `reference/` | Upstream model archive and the raw datasets (not in version control) |
| `scripts/` | Service launcher and manual check scripts |

## Running

From the repository root, `start.ps1` starts everything. To start only the services:

```powershell
.\scripts\start_local.ps1
```

It launches the docking service and the affinity API, waits for both to answer, and records their
ports in `.runtime/local_servers.json` so a second run reuses them. For a single reloading API
process during development:

```powershell
.venv\Scripts\python.exe -m uvicorn api.app:app --reload --port 8000
```

Set `PERCEIVER_PRELOAD=0` to skip loading checkpoints at startup, which is what you want with
`--reload`. Interactive API documentation is at `/docs`.

## Tests

```powershell
.venv\Scripts\python.exe -m pytest api -q
```

21 tests: health, the model list, a real prediction, determinism, scope warnings, six kinds of bad
input, history, accounts and the structure routes.

## Rebuilding

| Task | Command |
| --- | --- |
| Clean the datasets | `.venv\Scripts\python.exe data\prepare_datasets.py` |
| Check them | `.venv\Scripts\python.exe data\check_datasets.py` |
| Build the splits | `.venv\Scripts\python.exe data\make_splits.py` |
| Check the splits | `.venv\Scripts\python.exe data\check_splits.py` |
| Build the structure index | `.venv\Scripts\python.exe data\build_structure_index.py` |
| Collect weights and write the registry | `.venv\Scripts\python.exe weights\build_registry.py` |
| Recalibrate the confidence cut-offs | `.venv\Scripts\python.exe weights\calibrate_confidence.py` |

Further detail is in [`../docs`](../docs).
