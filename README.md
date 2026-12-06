# BindSight

Predicts how strongly a small molecule binds a protein, and shows where on the protein it binds.

You give it a compound as a SMILES string and a protein as an amino-acid sequence. It returns a
binding-affinity score on the chosen dataset's scale, a relative confidence label, a plain-language
band, and — where coordinates exist — a three-dimensional pose with its contacts.

The affinity model is [Perceiver CPI](https://doi.org/10.1093/bioinformatics/btac731) (Nguyen,
Jang, Kim & Kang, *Bioinformatics* 2023), trained here on the Davis, KIBA and Metz datasets. The
structural half is not machine learning: it looks for a deposited complex first, and docks with
AutoDock Vina when no complex exists.

![The workspace](frontend/tests/evidence/typed-pair.png)

## What it does

- **Scores any compound–protein pair** against a Davis, KIBA or Metz model, with the spread of 30
  dropout samples reported as a relative confidence label.
- **Says when it is guessing.** Inputs unlike the training chemistry raise explicit scope warnings,
  and the accuracy of each model is published in the interface, including the one case where
  predicting the training average would do better.
- **Finds a real structure when one exists.** The pair is matched against a BindingDB-derived index
  by InChIKey and sequence, and the deposited coordinates are shown.
- **Docks when it does not.** AutoDock Vina searches a pocket taken from a compatible experimental
  receptor, or from an ESMFold prediction with P2Rank where those tools are installed.
- **Keeps your work.** Accounts are local to the server; every prediction is saved to a private
  notebook and can be exported as a PDF with inputs, score and structural evidence together.

## Requirements

- Windows with PowerShell, Python 3.12 and Node.js 20 or newer
- About 2 GB of disk for the Python environment and the trained weights
- Network access on first use, to fetch structures from RCSB

## Install

```powershell
cd backend
py -3.12 -m venv .venv
.venv\Scripts\python.exe -m pip install torch==2.15.0+cpu --index-url https://download.pytorch.org/whl/cpu
.venv\Scripts\python.exe -m pip install -r requirements-runtime-lock.txt
.venv\Scripts\python.exe -m pip install meeko==0.8.0 gemmi==0.7.5 openbabel-wheel==3.1.1.23 lxml==6.1.3
.venv\Scripts\python.exe -m pip install --no-deps plip==3.0.1
cd ..\frontend
npm.cmd ci
```

## Run

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1
```

The launcher starts the affinity API (port 8000), the docking service (8010) and the web interface
(5175), reusing anything already running, and verifies the interface can reach both services before
it reports success. Open <http://127.0.0.1:5175/> and create an account; every page requires one.

## Layout

```
.
├── start.ps1            Starts all three services
├── backend/
│   ├── api/             FastAPI application: prediction, structures, jobs, accounts
│   ├── model/           Perceiver CPI implementation and the prediction interface
│   ├── docking/         Structure pipeline: receptor preparation, Vina, contacts
│   ├── weights/         Trained checkpoints, the registry and the model cards
│   ├── data/            Dataset preparation, splits and the structure index
│   ├── reference/       Upstream model archive and the raw datasets
│   └── scripts/         Service launcher and manual check scripts
├── frontend/
│   ├── src/             Application source
│   ├── tests/           Browser checks and their recorded results
│   └── public/          Static assets
├── research/            Training runs, notebooks and experiment reports
└── docs/                Setup, architecture, datasets, models and results
```

## Documentation

| Document | Contents |
| --- | --- |
| [docs/setup.md](docs/setup.md) | Installing the environment, optional structure tools, the Assist key |
| [docs/architecture.md](docs/architecture.md) | How the pieces fit together and what each endpoint does |
| [docs/datasets.md](docs/datasets.md) | The three datasets, how they are cleaned, and how the splits are built |
| [docs/models.md](docs/models.md) | Training settings, model selection, accuracy and the confidence label |
| [docs/results.md](docs/results.md) | Measured end-to-end results and the browser checks |
| [docs/structure-pipeline.md](docs/structure-pipeline.md) | The docking service contract |
| [docs/third-party.md](docs/third-party.md) | Code and data this project did not write |

## Accuracy, stated plainly

These models are less accurate than the published paper, and the interface says so. On the
novel-pair test split — a compound and a protein the model has never seen — the served checkpoints
score:

| Dataset | Test MSE | Paper | Predicting the training average |
| --- | ---: | ---: | ---: |
| Davis | 0.716 | 0.463 | 0.751 |
| KIBA | 0.575 | 0.522 | 0.553 |
| Metz | 0.762 | 0.658 | 0.910 |

KIBA does not beat its baseline. The paper trained five folds and ensembles of three with
hyperparameters found by Bayesian optimisation and never published; this project trained a single
fold per dataset. A score is a way to prioritise which pairs deserve laboratory time, not a
measurement. See [docs/models.md](docs/models.md) for the full picture, including the finding that
these models rank compounds far better than they rank proteins.

## Licence

The Perceiver CPI implementation under `backend/model/` and the other third-party components keep
their original licences; see [docs/third-party.md](docs/third-party.md).
