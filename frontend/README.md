# Frontend

The BindSight web interface: plain ES modules with Vite, no framework. It proxies `/api` and
`/openapi.json` to the affinity API, so it must be served alongside the backend.

## Running

From the repository root, `start.ps1` starts the interface together with the services it needs.
With the services already running, for frontend work alone:

```powershell
npm.cmd ci          # once
npm.cmd run dev     # http://127.0.0.1:5175
```

`BACKEND_URL` points the proxy at a different API origin; it defaults to `http://127.0.0.1:8000`
and applies to both `dev` and `preview`.

## Pages

| Route | Purpose |
| --- | --- |
| `/` | Home. The example compound rendered from real coordinates, turning with the cursor |
| `/project` | The workspace: inputs, prediction, structure route, viewer, report, Assist |
| `/about` | What the datasets are, what each number means, where the models fail |
| `/account` | Who is signed in, the way out, and every prediction saved to the account |
| `/login` | Registration and sign-in |

Every page requires a session. `src/main.js` settles `/api/auth/me` before the first render, so a
signed-out visitor is sent to the login screen without a private page appearing first. The
reverse holds too: `/login` has no session controls, so a visitor who already has one is handed
to `/account`. `/notebook`, `/notepad` and `/history` redirect to `/account`, and `/source` to
`/about#sources`.

## Source

| File | Purpose |
| --- | --- |
| `main.js` | Routing, session gate, page transitions, draft retention |
| `workbench.js` | The Project page end to end |
| `viewer.js` | 3D complex viewer and residue inspection |
| `scenes.js` | Shared WebGL renderer and per-route scenes |
| `molecule-scene.js` | The Home molecule, from `molecule-erlotinib.json` |
| `about.js` | Reference content; accuracy tables filled from `/api/models` |
| `accounts.js` | Login, registration, the account page and its notebook |
| `report.js` | PDF export |
| `pointer.js`, `world-hand.js` | Custom cursor behaviour |

`molecule-erlotinib.json` holds the example compound's coordinates, embedded and MMFF-optimised
with RDKit and rotated onto its principal axes so its widest face meets the camera.

## Tests

Browser checks driven by Playwright. The services must be running; each run creates its own
account on the local server and writes results and screenshots to `tests/evidence/`.

```powershell
npm.cmd run test              # all four, in order
npm.cmd run test:routes       # private routes, registration, Home scene, About
npm.cmd run test:example      # the bundled example pair, end to end
npm.cmd run test:typed        # a hand-typed pair, Assist, a second pair
npm.cmd run test:regression   # menu, routing, logout, viewer, PDF, reduced motion, no WebGL
```

`tests/api-inputs.py` sends unrelated pairs straight to the API and reports scores, rejections,
determinism and scope warnings:

```powershell
..\backend\.venv\Scripts\python.exe tests\api-inputs.py
```

## Build

```powershell
npm.cmd run build
npm.cmd run preview     # serves the built app on 4175
```

Deploy `dist` with SPA history fallback, forwarding `/api/*` and `/openapi.json` to the API before
that fallback applies.
