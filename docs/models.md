# Models

## The network

Perceiver CPI (Nguyen, Jang, Kim & Kang, *Bioinformatics* 39(1), btac731, 2023), used as published.
The implementation under `backend/model/` is the authors' own, built on Chemprop; the changes made
to it are limited to compatibility fixes and two optional flags, each listed in
[`backend/model/CHANGES.md`](../backend/model/CHANGES.md) with a test showing results are
unaffected.

1. **The compound is read twice.** Its molecular graph goes through a directed message-passing
   network; its Morgan fingerprint goes through an MLP.
2. **The two views are fused** by cross-attention — the fingerprint queries the graph — followed by
   self-attention. The paper found a single attention head worked best.
3. **The protein** is tokenised with the TAPE (UniRep) vocabulary, padded or truncated to 500
   tokens, and passed through stacked 1-D convolution blocks with gated linear units and residual
   connections.
4. **A nested cross-attention block** lets the compound representation attend to the protein one.
   In the published code the protein is flattened to a single vector first, so this attention runs
   across feature dimensions rather than across individual residues — worth knowing before
   describing the model as attending to specific residues.
5. **An MLP head** returns one number on the dataset's raw scale. There is no label scaling.

Two further details of the original code, preserved as-is: all three attention steps share one set
of weights, and the GRU layers that the model constructs are never used in the forward pass,
though they are still written into checkpoints.

## Training

Settings are the repository's published ones: 150 epochs, batch size 50, dropout 0.1, mean
aggregation, LAMB optimiser, MSE loss, `--seed 0`. The paper's own hyperparameters came from
Bayesian optimisation and were never published, so they could not be reproduced.

The paper re-weights skewed labels: rows outside a crowded label range get a ten-fold larger
update. Davis uses `--tau 0 5 --alpha 0.5 --beta 5`; KIBA shifts the range to its crowded band with
`--tau 11.1 12`; Metz is balanced, so weighting is switched off with `--alpha 0.5 --beta 0.5`.
Note that `alpha` does double duty in this architecture — it is also the convolution residual
scale — so it is held at 0.5 everywhere.

Training ran on donated GPU time, one fold per dataset rather than the paper's five folds and
ensembles of three. Scripts and notebooks are in `research/`.

## What is served

`backend/weights/registry.json` is the single source of truth: which checkpoint each dataset
serves, its unit, its band thresholds, its scope thresholds and its measured accuracy. The API
reads it at `/api/models`, and the interface's accuracy tables are filled from that response, so
the documentation on screen cannot drift from the checkpoints actually loaded.

Regenerate the folder and registry with `weights/build_registry.py`, then recalibrate the
confidence cut-offs with `weights/calibrate_confidence.py`. Per-dataset detail is in
`backend/weights/<dataset>/model_card.md`, and the selection rationale is in
[model-selection.md](model-selection.md).

## Accuracy

Novel-pair test split, fold 0 — a compound and a protein the model has never seen.

| Dataset | Test MSE | RMSE | Concordance index | Paper MSE | Predicting the training average |
| --- | ---: | ---: | ---: | ---: | ---: |
| Davis | 0.716 | 0.846 | 0.622 | 0.463 | 0.751 |
| KIBA | 0.575 | 0.758 | 0.565 | 0.522 | 0.553 |
| Metz | 0.762 | 0.873 | 0.634 | 0.658 | 0.910 |

Read the last column first. It is the score of ignoring both inputs and predicting the training
mean every time. Davis beats it by 5% and Metz by 16%; **KIBA is 4% worse than it**. That is the
project's weakest result and it is reported in the interface rather than hidden.

The comparison with the paper is indicative, not like for like: five folds against one, ensembles
of three against single models, and tuned hyperparameters against published defaults.

### The protein problem

The measurement that matters most for an application that asks the user for both a compound and a
protein: hold the compound fixed, vary the protein, and check whether the model orders those
proteins correctly.

| | Davis | KIBA | Metz |
| --- | ---: | ---: | ---: |
| Within-compound protein rank correlation | ≈ 0.00 | ≈ −0.07 | ≈ +0.10 |
| Reachable ceiling | +0.41 | +0.42 | +0.32 |

Within one compound, the ranking of proteins is no better than shuffling. Decomposing the variance
says the same thing: 69–87% of the variation in these predictions is explained by which compound
was supplied and only 9–13% by which protein, where in the real measurements the protein accounts
for roughly twice that share. The ceiling is well below 1.0 because most of the variation is
genuine compound–protein interaction, which no per-protein average can capture.

Replacing the learned protein encoder with ESM-2 embeddings is the only change tested that moved
this number off zero (+0.047, with the captured spread rising from 20% to 31%), but it cost about
0.09 MSE, so it is not what is served. A combined encoder with a learnable gate was also tried; the
optimiser drove the gate to zero and an ablation confirmed the ESM branch was contributing nothing.

Practical reading: trust the direction of change when you vary the compound; be sceptical when you
vary the protein.

## Bands

Each dataset's registry entry carries two thresholds and the provenance of each.

| Dataset | Strong | Moderate | Source |
| --- | ---: | ---: | --- |
| Davis | 7.0 | 6.0 | pK<sub>d</sub> ≥ 7 is the standard binder cut-off in the literature; the 6.0 line is this project's own |
| KIBA | 12.1 | 11.1 | ≥ 12.1 is the standard cut-off; the 11.1 line is this project's own |
| Metz | 7.0 | 6.0 | No published threshold exists; both lines are this project's assumption |

The API returns the source text alongside the band, and the interface shows the raw score and the
spread next to it, so a borderline value is never hidden behind a word.

## The confidence label

The model is run 30 times with dropout left switched on, and the spread of those runs is reported.

**It is not a confidence interval.** Measured coverage is 33–63%, not 95%. It is therefore shown
as a relative low / medium / high label, whose cut-offs are the tertiles of the spread measured on
each model's own validation set — never the test set.

How much it is worth varies by dataset. Rank agreement between the spread and the actual error is
+0.39 on Davis, where the least-confident quarter of predictions is about twice as wrong as the
most-confident, but only +0.08 on KIBA and +0.03 on Metz. Dropout sees the network's own
instability, not a failure to generalise, so a model can be confidently wrong.

## Scope warnings

Both thresholds below are measured, not guessed. For each dataset the cut-off is the 10th
percentile of each training entry's similarity to its nearest other training entry — compounds by
Tanimoto on Morgan fingerprints, proteins by 3-mer Jaccard overlap.

| Dataset | Compound | Protein |
| --- | ---: | ---: |
| Davis | 0.192 | 0.109 |
| KIBA | 0.333 | 0.103 |
| Metz | 0.305 | 0.102 |

A guessed cut-off of 0.5 would have flagged nearly every real kinase, since Davis kinases sit at a
median 3-mer similarity of only 0.22 to each other, while haemoglobin — genuinely out of scope —
scores 0.046.

## Determinism

A given input always returns the same number. One detail is inherent to the upstream code: a
molecule's graph is padded to the largest bonds-per-atom count *in its batch*, and the padding
row's message is not exactly zero, so an embedding shifts slightly with batch contents. Measured
over 40 Davis test rows, scoring one pair at a time rather than in batches of 50 moves predictions
by 0.0067 on average and 0.0246 at most, and test MSE from 0.3207 to 0.3216. That is far below the
model's own RMSE of 0.80, so the application scores one pair at a time and documents the effect.
