# Measured results

Everything here was measured on the development laptop (Intel Core Ultra 7, 16 GB, no CUDA) with
the CPU build of PyTorch. Recorded output is under `frontend/tests/evidence/`.

## Scoring arbitrary pairs

Eight pairs the application has no example for, sent straight to the API. Full output in
`frontend/tests/evidence/arbitrary-api.txt`.

| Compound and target | Dataset | Score | Band |
| --- | --- | ---: | --- |
| Staurosporine + CDK2 | KIBA | 13.834 | strong |
| Gefitinib + CDK2 | KIBA | 11.317 | moderate |
| Ibuprofen + carbonic anhydrase | Metz | 6.053 | moderate |
| Caffeine + CDK2 | Metz | 5.545 | weak |
| Ethanol + CDK2 | Davis | 5.142 | weak |
| Aspirin + ABL1 | Davis | 5.103 | weak |
| Imatinib + ABL1 | Davis | 5.075 | weak |
| Dasatinib + kinase fragment | Davis | 5.067 | weak |

Eight distinct scores. The ordering is chemically sensible — staurosporine, a potent pan-kinase
inhibitor, ranks highest, while caffeine, ethanol and aspirin sit at the floor. The first request
takes about 20 seconds while the checkpoint loads; later ones take about one second. Repeating an
input returns an identical number.

Invalid input is refused with a specific reason: an unparseable SMILES, a sequence under 20
residues and an empty compound each return 422 with a message naming the problem. Ibuprofen against
carbonic anhydrase — outside the kinase training family — returns its score together with scope
warnings and the measured similarities (compound 0.235, protein 0.056, against floors of 0.305 and
0.102).

## Structures and docking

| Pair | Route | Receptor | Result |
| --- | --- | --- | --- |
| Erlotinib + EGFR | Experimental lookup | RCSB 1M17, ligand AQ4, chain A | Deposited coordinates, 15 residues within 4 Å |
| Erlotinib + EGFR | Docking | 1M17 as receptor | −7.128 kcal/mol, 29 ligand atoms, 22 pocket residues |
| Imatinib + CDK2 | Docking | RCSB 1AQ1 | −10.333 kcal/mol in 43.5 s, 13 contacts |

Docking a new pair takes roughly 30–60 seconds after receptor preparation. ESMFold and P2Rank are
not installed on this machine, so pairs whose target has no deposited structure report that
clearly instead of producing a pose; `/api/docking/capabilities` lists exactly what is missing.

The Vina energy and the affinity score are different quantities from different methods and are
never combined. Distances shown in the viewer are measured from the coordinates on screen; PLIP
assigns interaction types separately, and the two are labelled apart.

## Browser checks

Run from `frontend/` with the services up. Each writes its results and screenshots to
`tests/evidence/`.

| Command | Covers |
| --- | --- |
| `npm run test:routes` | Signed-out redirects on every route, registration, the cursor-driven Home scene, the account page and its retired `/notebook` aliases, About content and card geometry |
| `npm run test:samples` | Each dataset offers at least five sample pairs against five different proteins, each naming its target |
| `npm run test:example` | The Erlotinib–EGFR example end to end, and that the result reaches the notebook |
| `npm run test:typed` | A hand-typed pair (imatinib against CDK2), the Assist panel, and a second pair giving a different score |
| `npm run test:assist` | Assist as a conversation: three questions in a row, sent with Enter, each answered in the context of the ones before |
| `npm run test:regression` | Menu and Escape handling, every route, the retired `/source` bookmark, logout, draft retention, the viewer and its contacts, PDF export, reduced motion, WebGL refused |

Last recorded run, all passing with no console errors:

- Every route redirects to the login screen while signed out; registration lands on Home.
- A typed pair scored 11.212 on KIBA and produced a docked pose; a second pair scored 5.090 on
  Davis; both appear in the notebook with the right dataset.
- The menu traps focus, closes on Escape and returns focus to its toggle.
- A typed draft survives both in-app navigation and a browser refresh.
- The viewer renders the complex with 15 selectable contacts; PDF export produced a 5.8 MB file.
- With WebGL refused the page still renders and reports the fallback.

The API test suite is `backend/api/test_*.py`: 21 tests covering health, the model list, a real
prediction, determinism, scope warnings, six kinds of bad input, history, accounts and the
structure routes.

```powershell
cd backend
.venv\Scripts\python.exe -m pytest api -q
```

## Earlier end-to-end timings

Measured 19 November 2026 against the same endpoints the browser uses, downloading and validating
every job artefact. Retained because it covers the ESMFold path, which the current machine cannot
run.

| Input | Receptor | Score (pKd) | Vina (kcal/mol) | PLIP contacts | Wall (s) |
| --- | --- | ---: | ---: | ---: | ---: |
| Erlotinib / EGFR | RCSB 1m17 | 6.739 | −7.128 | 7 | 45.6 |
| Benzoic acid / FKBP12 | RCSB 1fkl | 5.166 | −5.626 | 10 | 10.1 |
| Aspirin / FKBP12 | RCSB 1fkl (cached) | 5.172 | −5.800 | 8 | 9.0 |
| Gefitinib / EGFR, 1210 residues | RCSB 4i22 | 8.401 | −9.086 | 7 | 48.7 |
| Ethanol / FKBP12 | RCSB 1fkl (cached) | 5.161 | −2.237 | 3 | 5.2 |
| Adenine / ubiquitin | ESMFold | 5.150 | −3.431 | 4 | 354.4 |
| Erlotinib / 645-residue fragment | ESMFold (cached) | 6.739 | −6.354 | 5 | 150.1 |

Folding dominates when it runs: 334 of the 354 seconds in the ubiquitin row. The Davis scores
differ from the table at the top of this page because those runs used the Phase 5 ensemble
checkpoints; the served single-model checkpoints give 7.319 for Erlotinib–EGFR. Which checkpoint
is in use is always recorded in `backend/weights/registry.json`.
