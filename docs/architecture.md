# Architecture

Three processes. The browser only ever talks to the web interface, which proxies `/api` to the
affinity API; the affinity API forwards structure jobs to the docking service.

```
browser ──► web interface (5175, Vite)
               │  /api/*  proxied
               ▼
            affinity API (8000, FastAPI)
               │  ├── model/predict_api.py   score, confidence, band, scope warnings
               │  ├── api/structures.py      deposited-complex lookup (BindingDB index)
               │  ├── api/accounts.py        local accounts, sessions, saved predictions
               │  └── api/assistant.py       plain-language explanation (optional)
               │  job endpoints forwarded
               ▼
            docking service (8010, FastAPI)
                  receptor preparation ─► AutoDock Vina ─► contacts ─► PLIP
```

Splitting the docking service out keeps slow, tool-heavy work off the request path that serves
scores, and lets the structural half be unavailable without taking predictions down with it.

## Request path for one prediction

1. The page posts the pair to `/api/predict`. The API validates the SMILES with RDKit and the
   sequence against the tokeniser's alphabet, rejecting bad input with a specific message.
2. `predict_api.predict` loads the dataset's checkpoints once, caches them, and runs the pair
   through the network, then 30 more times with dropout left on to measure the spread.
3. The same call compares the inputs against the training chemistry and attaches scope warnings.
4. In parallel the page asks for a structure, by one of two routes:
   - **Experimental lookup** (`/api/experimental/pose`) matches the compound by InChIKey and the
     target by sequence against the structure index, then verifies the ligand code is in contact
     with a matching chain before returning deposited coordinates.
   - **Docking** (`/api/jobs`) queues a job on the docking service and the page polls it.
5. If the user is signed in, the result is written to their notebook.

A failed structure request never discards a successful score; the two are reported separately.

## Backend layout

| Path | Contents |
| --- | --- |
| `api/app.py` | Application assembly, health, model list, history, lifespan model preload |
| `api/site_api.py` | The `/api/*` routes the interface calls, and the docking proxy |
| `api/accounts.py` | Registration, login, sessions, per-user saved predictions (SQLite) |
| `api/structures.py` | Deposited-complex lookup over the BindingDB-derived index |
| `api/advisor.py` | Which dataset suits a pair, measured rather than generated |
| `api/assistant.py` | Grounded explanation of a result |
| `model/` | The Perceiver CPI implementation, with `predict_api.py` as its only entry point |
| `docking/scripts/` | The docking service and its stages |
| `weights/` | Checkpoints, `registry.json`, per-dataset model cards |
| `data/` | Dataset preparation, split construction, structure index builder |

## Frontend layout

Plain ES modules with Vite; no framework. `src/main.js` is a small router that owns the session
gate, page transitions and the shared WebGL renderer.

| Path | Contents |
| --- | --- |
| `src/main.js` | Routing, session gate, transitions, draft retention |
| `src/workbench.js` | The Project page: inputs, prediction, job polling, results |
| `src/viewer.js` | The 3D complex viewer and residue inspection |
| `src/scenes.js`, `src/molecule-scene.js` | The shared renderer and the Home molecule |
| `src/world-scene.js` | The About page globe: a wireframe sphere carrying the recorded data plates |
| `src/about.js` | The reference pages, filled from `/api/models` at runtime |
| `src/accounts.js` | Login, registration, and the account page with its notebook |
| `src/report.js` | PDF export |

Every page requires a session. `main.js` settles `/api/auth/me` before the first render, so a
signed-out visitor never sees a private page on the way to the login screen. The gate is in the
interface only — the local API is not itself authenticated, apart from the account routes and
`/api/history`.

## Endpoints

| Method and path | Purpose |
| --- | --- |
| `POST /api/predict` | Affinity score, confidence, band, scope warnings, structure availability |
| `GET /api/models` | The loaded checkpoints with their units, bands and measured accuracy |
| `GET /api/examples` | Sample pairs for a dataset |
| `GET /api/pairs`, `/api/pairs/{id}` | Browse the cleaned datasets and their laboratory values |
| `POST /api/experimental/pose` | Deposited coordinates for this exact pair, if any |
| `GET /api/structures/{pdb}.pdb` | Cached RCSB coordinates |
| `POST /api/jobs`, `GET /api/jobs/{id}` | Submit and poll a docking job |
| `GET /api/jobs/{id}/files/{name}` | Job artefacts, served through this origin |
| `GET /api/docking/status`, `/api/docking/capabilities` | Whether the service and its tools are present |
| `GET /api/coverage` | How much of the data has a deposited structure |
| `POST /api/auth/register`, `/auth/login`, `/auth/logout`, `GET /auth/me` | Accounts |
| `GET /api/history` | The signed-in user's saved predictions |
| `POST /api/assist`, `GET /api/assist/status` | Grounded explanation of a result |

## Storage

SQLite, two files beside the API: `accounts.db` for users, sessions and saved predictions, and
`history.db` for the server-wide prediction log. Both are excluded from version control. Sessions
are opaque tokens in a strict same-site, HTTP-only cookie; passwords are stored as scrypt hashes
with a per-user salt, and repeated failures are throttled.
