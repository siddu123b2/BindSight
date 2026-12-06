# Research

The training and evaluation work behind the served models. Nothing here runs as part of the
application; it is kept so every number in [`../docs/models.md`](../docs/models.md) can be traced
back to the run that produced it.

| Folder | What it holds |
| --- | --- |
| `01-smoke-test/` | First end-to-end run on the upstream toy dataset, confirming the model trains and predicts after the compatibility fixes |
| `02-baseline/` | The baseline: one model per dataset, 150 epochs, novel-pair fold 0, trained on donated GPU time. `results.md` and `metrics.json` carry the measured scores; `evaluate.py` rebuilds the report |
| `03-improvements/` | Everything tried afterwards — longer schedules, two-seed ensembles, a novel-pair validation set, and ESM-2 protein embeddings — with the reports that record what worked |

Training runs, checkpoints, cached embeddings and transfer archives are excluded from version
control; they are reproduced from these scripts with fixed seeds.

## What came out of it

- **Ensembling two seeds was the only reliable gain**, worth 3–7% MSE. Training Metz nearly three
  times longer bought nothing on its own.
- **KIBA stops learning anything transferable almost immediately** — its best epoch was 32 of 200 —
  and it remains worse than predicting the training average.
- **The protein side is the real limitation.** Within one compound, the models rank proteins no
  better than chance. `03-improvements/protein_sensitivity.md` has the measurement, and
  `diagnosis.md` the decomposition showing predictions are driven overwhelmingly by compound
  identity.
- **ESM-2 embeddings moved protein ranking off zero** for the first time, at a cost of about 0.09
  MSE, so they are not what is served. A gated combination of both encoders was driven to zero by
  the optimiser, which an ablation confirmed.

The selection rule applied throughout was fixed before the runs: a pre-registered swap stands
whatever the test score says, and where the planned configuration does not exist, the previous
model stays. [`../docs/model-selection.md`](../docs/model-selection.md) records each decision.
