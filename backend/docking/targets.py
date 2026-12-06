"""Offline verification against complete reference sequences in the bundled catalog."""
import csv
import gzip
import re
from urllib.request import urlopen
from urllib.error import URLError
import io
import hashlib
import json
from functools import lru_cache
from pathlib import Path


@lru_cache(maxsize=1)
def catalog():
    path = Path(__file__).resolve().parents[1] / 'data' / 'target_catalog.json.gz'
    with gzip.open(path, 'rt', encoding='utf8') as handle:
        return json.load(handle)


class VerificationUnavailable(ValueError):
    pass


@lru_cache(maxsize=512)
def archived_target(sequence):
    checksum = hashlib.md5(sequence.encode('ascii')).hexdigest().upper()
    url = ('https://rest.uniprot.org/uniparc/search?format=tsv&size=1'
           '&fields=sequence,accession&query=checksum:' + checksum)
    try:
        with urlopen(url, timeout=8) as response:
            rows = csv.reader(io.StringIO(response.read().decode('utf8')), delimiter='\t')
            next(rows)
            for full, accessions in rows:
                if full == sequence:
                    ids = re.findall(r'[A-Z0-9]+(?:-[0-9]+)?', accessions)
                    return [ids[0] if ids else '', []]
    except (OSError, URLError, StopIteration, ValueError) as exc:
        raise VerificationUnavailable('Protein is absent from the local catalog and the UniParc verification service is unavailable. Retry when online.') from exc
    return None


def local_record(sequence):
    key = hashlib.sha256(sequence.encode('utf8')).hexdigest()
    return catalog().get(key)


def target_record(sequence):
    return local_record(sequence) or archived_target(sequence)


def verify_target(sequence):
    if target_record(sequence) is None:
        raise ValueError('Unverified protein sequence. Provide an exact sequence from Davis, KIBA, Metz, '
                         'the indexed BindingDB targets, reviewed human UniProt proteins or UniParc. '
                         'A genuine protein outside this catalog can also give this message.')


def validate_ligand(smiles):
    from rdkit import Chem
    molecule = Chem.MolFromSmiles(smiles.strip())
    if molecule is None or not molecule.GetNumHeavyAtoms() or any(a.GetAtomicNum()==0 for a in molecule.GetAtoms()):
        raise ValueError('The compound is not a valid SMILES for a molecule with defined atoms.')
    if len(Chem.GetMolFrags(molecule)) != 1:
        raise ValueError('Enter one connected compound without separate salts or mixtures.')
