import io

from docking import targets


def test_archive_verification_requires_exact_sequence(monkeypatch):
    submitted = 'ACDEFGHIKLMNPQRSTVWY' * 3
    def reply(sequence):
        def open_reply(url, timeout):
            assert submitted not in url
            return io.BytesIO(f'Sequence\tUniProtKB\n{sequence}\tP12345\n'.encode())
        return open_reply
    monkeypatch.setattr(targets, 'urlopen', reply(submitted[:-1] + 'A'))
    assert targets.archived_target.__wrapped__(submitted) is None
    monkeypatch.setattr(targets, 'urlopen', reply(submitted))
    assert targets.archived_target.__wrapped__(submitted) == ['P12345', []]
