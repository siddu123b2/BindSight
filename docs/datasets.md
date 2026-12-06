# Datasets

Three public compound–protein affinity datasets. They are never merged, and a score from one
**cannot** be compared with a score from another: they measure different quantities on different
scales.

| | Davis | KIBA | Metz |
| --- | --- | --- | --- |
| Measures | K<sub>d</sub> | K<sub>i</sub>, K<sub>d</sub> and IC<sub>50</sub>, blended | K<sub>i</sub> |
| Unit | pK<sub>d</sub> = −log₁₀(K<sub>d</sub>/10⁹ nM) | KIBA score (dimensionless) | pK<sub>i</sub> |
| Observed range | 5.0 – 10.8 | 0.0 – 17.2 | 4.0 – 11.1 |
| Rows after cleaning | 30,056 | 117,657 | 35,259 |
| Distinct compounds | 68 | 2,068 | 1,423 |
| Distinct sequences | 379 | 229 | 170 |
| Binder cut-off used | pK<sub>d</sub> ≥ 7 | ≥ 12.1 | pK<sub>i</sub> ≥ 7 |

Higher always means stronger binding. The three are all kinase inhibitors against kinases, which
bounds what any model trained on them can be trusted to say.

## What is awkward about each

**Davis.** About 70% of all labels are exactly 5.0. That is not a measurement — it is the panel's
way of recording "nothing detected at the highest concentration tested". A model can therefore look
accurate while having learned only where the floor sits. Measured on the project's own test split,
rows at the floor score 0.115 MSE while genuine binders score 1.870, so roughly 89% of the total
error falls on the cases that matter. Davis also disagrees with itself: 1,224 compound–protein
pairs appear more than once and 546 of those carry conflicting labels, which puts a floor of
**0.032 MSE** under any model.

**KIBA.** The score is constructed, not measured: K<sub>i</sub>, K<sub>d</sub> and IC<sub>50</sub>
values for a pair are adjusted against each other and combined, so it cannot be converted back to a
concentration. About 72% of labels sit between 11.1 and 12, so predicting one constant already
scores well — which is why KIBA's baseline is the hardest of the three to beat.

**Metz.** The clean one: no exact duplicates, no conflicting labels, no missing values, and labels
spread fairly evenly across the range. Because it is balanced, the label re-weighting used for
Davis and KIBA is switched off for it. No published binarisation threshold exists for Metz; the
7.0 and 6.0 lines are this project's own pharmacology convention and are labelled as such wherever
they appear.

## Obtaining and preparing them

The raw files are not in version control — together they are about 140 MB. Place them in
`backend/reference/data/` with columns `compound_iso_smiles,target_sequence,affinity` and run:

```powershell
cd backend
.venv\Scripts\python.exe data\prepare_datasets.py
```

`prepare_datasets.py` writes `backend/data/<name>.csv` with columns `smiles,sequence,label` — the
names the model reads — plus `data/prep_report.md` and a log of any dropped row. The rules:

- **Davis**: keep every row, which matches the published row count.
- **KIBA**: drop exact duplicates, then replace repeated compound–protein pairs with their mean
  label. The result is 117,657 rows, matching the paper.
- **Metz**: no changes.
- **All**: drop and log any row whose SMILES RDKit cannot parse or whose sequence contains a letter
  the tokeniser cannot encode. On these files, none.

Verify with `data\check_datasets.py`, which runs 35 structural checks and can optionally train the
real model for one epoch on a sample to prove the format is readable.

### Two details worth knowing

`X` is in the tokeniser's vocabulary, so the 68 Davis rows containing it are kept unchanged. And
only the **first 499 residues** of each protein reach the model: the tokeniser adds start and stop
tokens within a 500-token window. That truncates 267 of 379 Davis sequences, 148 of 229 KIBA and
116 of 170 Metz. This follows the original paper and was deliberately not changed; testing showed
truncation is not what limits the protein side of these models.

## Splits

Built by `data/make_splits.py` and checked by `data/check_splits.py`, which verifies every rule and
has been tested against deliberately planted violations.

| Setting | Definition |
| --- | --- |
| **Novel pair** | Neither the compound nor the protein appears in training. The hardest setting, and the one every accuracy figure in this project reports. |
| Novel compound | No compound is shared between train and test. |
| Novel protein | No protein is shared between train and test. |
| Novel-hard pair | Novel pair, plus every test compound below 0.3 Tanimoto to all training compounds and every test protein below 0.3 sequence identity. |

Proteins are grouped **by sequence**, not by name, so identical sequences listed under different
target names can never straddle the split. Folds are deterministic: the unique compounds and
sequences are sorted, cut into five consecutive blocks, and fold *k* tests block *k*. Each fold's
validation set is a random 20% of its own training pairs, seeded by the fold number, with identical
rows kept together.

Davis has all four settings; KIBA and Metz have novel pair only, as in the paper. The test set is
used for final reporting and never for tuning.

**Validation is not test.** The validation split contains compounds and proteins that were in
training, so it reads roughly 0.3 MSE better than the novel-pair test set. Quoting a validation
number as an accuracy claim would overstate the model by about that much.

## Structure index

`data/build_structure_index.py` reads a BindingDB export and writes
`data/structures/bindingdb_structures.json`, which the lookup route uses. Compounds are keyed by
InChIKey so the same molecule written two ways still matches; proteins by exact sequence and by a
180-residue prefix. The index holds 6,482 exact compound-in-protein pairs over 1,474 compounds and
1,734 proteins.

Measured against real Davis test pairs, 74% get some deposited structure: 57% the same target with
a different ligand, 14% the same compound against a different protein, 3% the exact complex. The
interface always states which of those it found, so a same-target hit is never presented as the
user's own complex.

### A correctness problem in the exact-complex level

BindingDB's complex column lists the PDB entries for the **ligand**, not for that ligand bound
to the target on that row. The builder attached them to every target the compound was ever
measured against, so dasatinib alone is claimed as an exact complex against 82 different
proteins, each pointing at the same six ABL1 and SRC entries. Checked against UniProt's own
cross-references, 4,323 of the 4,976 checkable claims - 87% - name a PDB entry that does not
contain that protein at all.

`build_structure_index.py` now intersects the ligand's entries with the target's own, so a
rebuild produces only claims where both halves are really in the structure. **The index
committed here predates that fix**, because rebuilding needs the multi-gigabyte BindingDB
export, which is not kept in the repository. Until it is rebuilt, treat `exact_complex` from
the live index as unverified; `same_target` and `none` are unaffected, and they are the path
97% of pairs take anyway. `data/build_examples.py` corroborates every claim it relies on.

## Sample pairs on the Project page

`data/build_examples.py` chooses the five samples each dataset offers and writes
`data/dataset_examples.json`. They were previously nine hand-picked rows measured against one
protein, EGFR, two of them sitting on Davis's 5.0 floor - which does not mean weak binding, it
means none was detected. The rules now are:

1. The protein must resolve to a UniProt accession listed in `data/target_names.json`, so every
   sample is labelled with a real gene name. Add accessions there to widen the pool.
2. The measurement must be a real binding event: rows on or near each dataset's floor
   (Davis 5.0, Metz 4.0, KIBA 0.0) are excluded.
3. The compound must be a single molecule. A salt such as ruxolitinib phosphate scores fine but
   docks a counter-ion alongside the drug, which makes a confusing first pose.
4. Structural evidence is preferred, and every exact-complex claim is corroborated against the
   target's UniProt cross-references before it is believed or shown.
5. One row per protein, then five proteins per dataset spread evenly across the affinity range,
   so the list runs from a strong binder down to a weak one.

The result is five distinct proteins per dataset. The three surviving exact complexes were
checked by hand at RCSB: 9OS6 is canertinib with wild-type EGFR, 3LFA p38-alpha with dasatinib,
and 1W0X CDK2 with olomoucine - each matching its sample's SMILES.

Rebuild with `.venv\Scripts\python.exe data\build_examples.py`; it is deterministic.
