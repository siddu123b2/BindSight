"""Regression checks for the frontend's pose contract; no external docking calls."""
from api import site_api


def test_job_artifacts_use_the_frontend_proxy(monkeypatch):
    job_id = 'a' * 64
    monkeypatch.setattr(site_api, '_forward', lambda *args: {
        'status': 'completed', 'result': {'artifact_base': f'http://127.0.0.1:8010/api/jobs/{job_id}/files'}})
    assert site_api.job_status(job_id)['result']['artifact_base'] == f'/api/jobs/{job_id}/files'


def test_running_stage_is_preserved(monkeypatch):
    data = {'status': 'running', 'result': {'stage': 'folding', 'timings': []}}
    monkeypatch.setattr(site_api, '_forward', lambda *args: data)
    assert site_api.job_status('b' * 64) == data


def test_error_endpoint_preserves_the_actual_failure(monkeypatch):
    calls = []
    def forward(method, path):
        calls.append((method, path))
        return {'stage': 'folding', 'detail': 'Missing folding environment', 'traceback': 'original traceback'}
    monkeypatch.setattr(site_api, '_forward', forward)
    assert site_api.job_error('c' * 64)['traceback'] == 'original traceback'
    assert calls == [('GET', '/api/jobs/' + 'c' * 64 + '/error')]
