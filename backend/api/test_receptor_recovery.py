import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'docking' / 'scripts'))
import cpi_experimental
import cpi_sequence_docking


def test_first_unreachable_pdb_does_not_hide_next_receptor(monkeypatch, tmp_path):
    monkeypatch.setattr(cpi_experimental, 'ROOT', tmp_path)
    monkeypatch.setattr(cpi_experimental, 'lookup', lambda *args: {
        'level': 'same_target', 'pdb_ids': ['1ivo', '1m17']})
    def fetch(pdb):
        if pdb == '1ivo':
            raise OSError('download unavailable')
        return tmp_path / '1m17.pdb'
    monkeypatch.setattr(cpi_experimental, 'pdb_file', fetch)
    result = cpi_experimental.find('CC', 'A' * 20, with_candidates=True)
    assert result['pdb_id'] == '1m17'
    assert result['pdb_ids'] == ['1ivo', '1m17']


def test_private_cached_receptor_is_rebuilt(monkeypatch, tmp_path):
    pointer = tmp_path / 'cache.json'
    pointer.write_text(json.dumps({'directory': 'private-build'}))
    original = Path.open
    def open_path(path, *args, **kwargs):
        if path.name == 'protein.pdb':
            raise PermissionError('owned by a different Windows account')
        return original(path, *args, **kwargs)
    monkeypatch.setattr(Path, 'open', open_path)
    assert cpi_sequence_docking._cached_record(pointer) is None
