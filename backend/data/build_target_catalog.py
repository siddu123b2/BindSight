"""Build the offline target index from the project datasets and a UniProt TSV export.

Download the reviewed human UniProtKB entries as compressed TSV with fields
accession,sequence,xref_pdb. UniProt data are distributed under CC BY 4.0.
Run: python backend/data/build_target_catalog.py path/to/uniprot.tsv.gz
"""
import csv
import gzip
import hashlib
import json
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parent


def fingerprint(sequence):
    return hashlib.sha256(sequence.encode('ascii')).hexdigest()


def main(export):
    records = {}
    for dataset in ('davis', 'kiba', 'metz'):
        with (DATA / f'{dataset}.csv').open(encoding='utf8', newline='') as handle:
            for seq in {r['sequence'] for r in csv.DictReader(handle)}:
                records[fingerprint(seq)] = ['', []]
    structures = json.loads((DATA / 'structures/bindingdb_structures.json').read_text())
    for seq, ids in structures['sequences'].items():
        records[fingerprint(seq)] = ['', list(ids)]
    with gzip.open(export, 'rt', encoding='utf8') as handle:
        for row in csv.DictReader(handle, delimiter='\t'):
            entry = records.setdefault(fingerprint(row['Sequence']), ['', []])
            entry[0] = entry[0] or row['Entry']
            entry[1] = list(dict.fromkeys(entry[1] + [p for p in row['PDB'].split(';') if p]))
    out = json.dumps(records, separators=(',', ':'), sort_keys=True).encode()
    (DATA / 'target_catalog.json.gz').write_bytes(gzip.compress(out, mtime=0))
    print(f'{len(records)} verified sequence fingerprints')


if __name__ == '__main__':
    main(sys.argv[1])
