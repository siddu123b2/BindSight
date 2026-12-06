# Setup

Tested on Windows 11 with Python 3.12.10 and Node.js 24. The affinity model runs on the CPU; a GPU
is only needed for training and for ESMFold.

## 1. Python environment

```powershell
cd backend
py -3.12 -m venv .venv
.venv\Scripts\python.exe -m pip install torch==2.15.0+cpu --index-url https://download.pytorch.org/whl/cpu
.venv\Scripts\python.exe -m pip install -r requirements-runtime-lock.txt
```

`requirements-runtime-lock.txt` pins every version used to produce the measured results.
`requirements-runtime.txt` holds the same dependencies as ranges, for a fresh resolve.

## 2. Docking dependencies

```powershell
.venv\Scripts\python.exe -m pip install meeko==0.8.0 gemmi==0.7.5 openbabel-wheel==3.1.1.23 lxml==6.1.3
.venv\Scripts\python.exe -m pip install --no-deps plip==3.0.1
```

PLIP imports Open Babel from the wheel installed on the line above, which is why it is installed
with `--no-deps`. AutoDock Vina itself is bundled at `backend/docking/tools/vina.exe` and needs no
installation.

## 3. Web interface

```powershell
cd ..\frontend
npm.cmd ci
```

## 4. Trained weights

The three checkpoints are committed under `backend/weights/<dataset>/model_0.pt`, so the
application runs straight after installation. `backend/weights/registry.json` records which
training run each one came from, its unit, its band thresholds and its measured accuracy;
`build_registry.py` regenerates both the folder and the registry from `research/`.

## 5. Datasets (optional)

The application scores any pair without them. They add the dataset browser and the comparison
against recorded laboratory values for pairs that appear in the data.

Place `davis.csv`, `kiba.csv` and `metz.csv` — columns `compound_iso_smiles,target_sequence,affinity`
— in `backend/reference/data/`, then:

```powershell
cd backend
.venv\Scripts\python.exe data\prepare_datasets.py
```

This writes the cleaned `backend/data/<name>.csv` and a report. Expect 30,056 Davis rows, 117,657
KIBA rows and 35,259 Metz rows. See [datasets.md](datasets.md) for what the cleaning does and why.

## 6. Structure prediction (optional)

Docking against a deposited receptor works with the steps above. Folding a receptor from sequence
needs three external pieces, none of which is bundled:

| Component | Default location | Override |
| --- | --- | --- |
| ESMFold environment and weights | `%LOCALAPPDATA%\cpi-fold-gpu\Scripts\python.exe` | `CPI_STRUCTURE_PYTHON`, `CPI_STRUCTURE_HOME` |
| P2Rank 2.5.1 | `%LOCALAPPDATA%\cpi-fold-gpu\p2rank_2.5.1` | `CPI_P2RANK_HOME` |
| Java | on `PATH` | — |

`GET /api/docking/capabilities` reports exactly which of these are present. When they are missing
the application says so on the page rather than failing silently.

## 7. Assist key (optional)

The Assist panel is a conversation about the result on screen. It calls the Gemini API, and is
given three separate things: the values this application computed for the pair, a fixed briefing
on what BindSight is and how accurate it measured itself to be, and the exchange so far, so
follow-up questions work. Numbers about the pair may come only from the first of those; general
science is answered but labelled as background. Without a key the panel says it is unavailable.

The launcher reads the key from `backend/.runtime/assist-key.dpapi`, which stores it encrypted with
Windows DPAPI and is excluded from version control. Write it once:

```powershell
ConvertTo-SecureString '<your-key>' -AsPlainText -Force | ConvertFrom-SecureString |
  Set-Content -Encoding ASCII backend\.runtime\assist-key.dpapi
```

DPAPI ties the encryption to the Windows account that wrote the file, so each machine and user
needs its own copy. Alternatively set `GEMINI_API_KEY` in the environment before starting.

## 8. Run

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1
```

| Service | Port | Purpose |
| --- | --- | --- |
| Web interface | 5175 | The application; proxies `/api` to the affinity API |
| Affinity API | 8000 | Prediction, structure lookup, accounts, job forwarding |
| Docking service | 8010 | Receptor preparation, Vina, contacts |

The launcher reuses services that are already running, and fails loudly if the interface cannot
reach them. `BACKEND_URL` points the interface at a different API origin.

## Production build

```powershell
cd frontend
npm.cmd run build
npm.cmd run preview      # serves the built app on 4175
```

To deploy, serve `frontend/dist` with SPA history fallback, and forward `/api/*` and
`/openapi.json` to the affinity API *before* applying that fallback.


### Sequence verification and CPU docking

Prediction and job submission require a single connected ligand and a reference-matched protein
sequence. The bundled target catalog includes the project datasets, full BindingDB targets in
the structure index and reviewed human UniProtKB entries. For an unknown sequence the server
sends a checksum to UniParc and checks that the returned sequence matches in full. A lookup
outage is reported separately from an unrecognized sequence. A match establishes sequence
identity. Affinity and pose remain computational predictions.

With Java and P2Rank installed, BindSight can use an AlphaFold DB receptor that matches the
complete sequence for a known accession. It tries compatible ligand-bound experimental
structures first. Set `CPI_P2RANK_HOME` to the extracted P2Rank directory or extract release
2.5.1 under `backend/.runtime/p2rank_2.5.1`. Local ESMFold requires its separate CUDA runtime.
Some targets lack a usable receptor or predicted pocket, and some ligands fail pose validation.

The reviewed human catalog derives from [UniProtKB](https://www.uniprot.org/) under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Rebuild the sequence fingerprints
and PDB references with `backend/data/build_target_catalog.py` and a reviewed human TSV export.
