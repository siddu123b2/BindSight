"""Choose the sample pairs the Project page offers, five per dataset, one protein each.

Why this exists. The samples used to be nine rows measured against the same protein, EGFR, with
two of them sitting on Davis's 5.0 floor - which does not mean "binds weakly", it means no
binding was detected. A visitor clicking through them learned nothing about the range of
either the data or the model. These rules replace hand-picking, so the list can be rebuilt and
argued with:

  1. The protein must be identifiable. Only sequences that resolve to a UniProt accession listed
     in data/target_names.json are eligible, so every sample carries a real gene name rather
     than "sample 3". Add accessions to that file to widen the pool.
  2. The measurement must be a real binding event. Davis records "not detected" as exactly 5.0
     and Metz as 4.0; KIBA's floor is 0.0. Rows on the floor are dropped, and so are rows within
     MARGIN of it, which are indistinguishable from it.
  3. Prefer pairs the viewer can show in 3D, but only on evidence that survives checking.
     api/structures.py can report an 'exact complex' whose PDB entry does not contain this
     protein at all: BindingDB's complex column lists the structures of the COMPOUND, and the
     index attaches them to every protein that compound was ever measured against - dasatinib
     alone is claimed against 82 different proteins that way. Every such claim is corroborated
     here against the target's own UniProt cross-references in target_catalog.json.gz, and
     demoted when it fails.
  4. One row per protein, then five proteins per dataset spread evenly across that dataset's
     affinity range, so the list runs from a strong binder down to a weak one.

Everything is decided from the project's own files, so the result is deterministic: running this
twice gives the same JSON.

Run from backend/:  .venv\\Scripts\\python.exe data\\build_examples.py
"""
import csv
import gzip
import hashlib
import json
import sys
from collections import defaultdict
from functools import lru_cache
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))

from api import structures  # noqa: E402  (needs the path above)

DATASETS = ('davis', 'kiba', 'metz')
UNITS = {'davis': 'pKd', 'kiba': 'KIBA', 'metz': 'pKi'}

# The value each dataset uses for "no binding was detected", and how far above it a row must sit
# before it counts as a measurement rather than a floor reading.
FLOOR = {'davis': 5.0, 'kiba': 0.0, 'metz': 4.0}
MARGIN = {'davis': 0.5, 'kiba': 1.0, 'metz': 0.5}

PER_DATASET = 5
LEVELS = {'exact_complex': 2, 'same_target': 1, 'none': 0}


def fingerprint(sequence):
    """How target_catalog.json.gz keys a sequence (data/build_target_catalog.py)."""
    return hashlib.sha256(sequence.encode('ascii')).hexdigest()


@lru_cache(maxsize=1)
def catalog():
    with gzip.open(HERE / 'target_catalog.json.gz', 'rt', encoding='utf-8') as handle:
        return json.load(handle)


@lru_cache(maxsize=1)
def target_names():
    return json.loads((HERE / 'target_names.json').read_text(encoding='utf-8'))


def rows_by_sequence(dataset):
    with (HERE / f'{dataset}.csv').open(encoding='utf-8', newline='') as handle:
        grouped = defaultdict(list)
        for row in csv.DictReader(handle):
            grouped[row['sequence']].append(row)
    return grouped


def solved_structures(sequence):
    """Every PDB entry UniProt records for this protein. Untrimmed, and independent of BindingDB,
    which is what makes it usable as a check on BindingDB."""
    return {p.lower() for p in catalog().get(fingerprint(sequence), ['', []])[1]}


def evidence(smiles, sequence):
    """What can honestly be said about showing this pair in 3D: (level, pdb_ids).

    An exact complex is believed only when at least one PDB entry named for it really contains
    this protein. Otherwise the pair drops to the protein's own solved structures, which is what
    the app would dock into anyway.
    """
    own = solved_structures(sequence)
    found = structures.find(smiles, sequence)
    if found['level'] == 'exact_complex':
        corroborated = [p for p in found['pdb_ids'] if p in own]
        if corroborated:
            return 'exact_complex', corroborated
    if own:
        return 'same_target', sorted(own)[:3]
    return 'none', []


def structure_note(level, pdb_ids):
    """What the dropdown says. It separates the real complex from merely the right protein with
    some other ligand in it, because those are very different kinds of evidence.

    Only the exact complex is named by PDB id. For the rest, naming one would imply the app will
    dock into that entry, and it picks its own: EGFR's alphabetically first structure is 1ivo,
    the extracellular domain, which is not where a kinase inhibitor binds at all.
    """
    if level == 'exact_complex':
        return f'solved complex {pdb_ids[0]}'
    if level == 'same_target':
        return 'experimental structure on record'
    return 'pose predicted by docking'


def best_row_per_target(dataset):
    """The single most presentable row for each identifiable protein in this dataset.

    Most presentable means: the best structural evidence available, and among equals the
    strongest measured binding. Returned strongest first.
    """
    known, cat = target_names(), catalog()
    cutoff = FLOOR[dataset] + MARGIN[dataset]
    picks = []
    for sequence, members in rows_by_sequence(dataset).items():
        accession = cat.get(fingerprint(sequence), ['', []])[0]
        if accession not in known:
            continue
        if not solved_structures(sequence):
            continue        # nothing real to show in 3D, so it would be a poor demonstration
        best = None
        for row in members:
            label = float(row['label'])
            if label <= cutoff:
                continue
            # A dot in SMILES means more than one molecule - a salt such as ruxolitinib
            # phosphate. The affinity model handles it, but docking a counter-ion alongside
            # the drug makes a confusing first pose, so samples stay single molecules.
            if '.' in row['smiles']:
                continue
            level, pdb_ids = evidence(row['smiles'], sequence)
            rank = (LEVELS[level], label)
            if best is None or rank > best[0]:
                best = (rank, row, level, pdb_ids)
        if best is None:
            continue
        (_, label), row, level, pdb_ids = best
        picks.append({'accession': accession, 'sequence': sequence, 'smiles': row['smiles'],
                      'label': label, 'level': level, 'pdb_ids': pdb_ids})
    # Sorting on the accession as well keeps the order fixed when two targets tie exactly.
    picks.sort(key=lambda p: (-p['label'], p['accession']))
    return picks


def spread(picks, count):
    """`count` entries taken evenly from a list sorted strongest first.

    Taking the top five would show five strong binders and hide what the model does with a weak
    one; this keeps both ends and the middle.
    """
    if len(picks) <= count:
        return picks
    step = (len(picks) - 1) / (count - 1)
    return [picks[round(i * step)] for i in range(count)]


def build():
    examples = {}
    for dataset in DATASETS:
        chosen = spread(best_row_per_target(dataset), PER_DATASET)
        rows = []
        for pick in chosen:
            target = target_names()[pick['accession']]
            label = round(pick['label'], 4)
            rows.append({
                'id': hashlib.sha256(
                    f"{dataset}|{pick['smiles']}|{pick['sequence']}".encode()).hexdigest()[:12],
                'dataset': dataset,
                'smiles': pick['smiles'],
                'sequence': pick['sequence'],
                'label': label,
                'unit': UNITS[dataset],
                'name': f"{target['gene']} · {label:.2f} {UNITS[dataset]} · "
                        f"{structure_note(pick['level'], pick['pdb_ids'])}",
                'gene': target['gene'],
                'protein': target['name'],
                'accession': pick['accession'],
                'residues': len(pick['sequence']),
                'structure_level': pick['level'],
                'pdb_ids': pick['pdb_ids'],
            })
        examples[dataset] = rows
    return examples


def main():
    # api/structures.py caps its InChIKey cache at 512, which is sized for serving one request at
    # a time. Here we walk every row of all three datasets, so let it keep the lot.
    structures._inchikey = lru_cache(maxsize=None)(structures._inchikey.__wrapped__)

    examples = build()
    out = HERE / 'dataset_examples.json'
    out.write_text(json.dumps(examples, indent=1) + '\n', encoding='utf-8')
    for dataset, rows in examples.items():
        print(f'{dataset}: {len(rows)} samples, '
              f'{len({r["accession"] for r in rows})} distinct proteins')
        for row in rows:
            print(f'   {row["name"]}  ({row["residues"]} residues)')
    print(f'\nWritten to {out}')


if __name__ == '__main__':
    main()
