# Third-party components

This repository contains code we did not write. Listed here so anyone reading it can tell our work
from other people's.

## Model code — `backend/model/`

The official **Perceiver CPI** implementation, from
[github.com/dmis-lab/PerceiverCPI](https://github.com/dmis-lab/PerceiverCPI), which is itself built
on [Chemprop](https://github.com/chemprop/chemprop) (MIT). The original archive is kept at
`backend/reference/PerceiverCPI-main.zip` so our copy can be diffed against it.

We changed it only where it would not otherwise run, plus two optional flags that are off by
default. **Every change is listed in [`backend/model/CHANGES.md`](../backend/model/CHANGES.md)**, each with a
test showing it does not alter results.

Paper: Nguyen, Jang, Kim & Kang (2023), *Perceiver CPI: a nested cross-attention network for
compound–protein interaction prediction*, **Bioinformatics** 39(1), btac731.

## Molecular viewer — `frontend/public/vendor/3Dmol-min.js`

[3Dmol.js](https://3dmol.csb.pitt.edu/) v2.5.5, by David Koes and contributors. BSD licence.
Used unmodified.

## Front-end libraries — `frontend/`

[three.js](https://threejs.org/) 0.128 (MIT) for the WebGL scenes, [GSAP](https://gsap.com/) 3.12
for transitions, and [jsPDF](https://github.com/parallax/jsPDF) (MIT) for the report export, all
installed from npm and listed in `frontend/package.json`. `frontend/src/vendor/Water.js` is the
three.js water example shipped with that library.

The minified bundles that accompanied the original supplied interface are no longer used and are
not part of this repository.

## Data

- **Davis, KIBA and Metz** benchmark datasets — redistributed from DeepPurpose/DeepDTA lineage.
  The raw files are **not** in this repository (see `.gitignore`); only the cleaning and splitting
  code is.
- **`data/structures/bindingdb_structures.json`** is a derived index built from
  [BindingDB](https://www.bindingdb.org/). It contains only PDB identifiers, ligand codes and
  hashed keys — not BindingDB's affinity measurements. BindingDB is released for free public use.
- Structures themselves are fetched at run time from the [RCSB PDB](https://www.rcsb.org/) by the
  viewer, and are not stored here.

## Everything else

The data preparation, splitting, training orchestration, evaluation, diagnostics, model registry,
backend and analysis in this repository are our own work. The experimental findings — including the
protein-sensitivity metric and the negative results — are ours.
