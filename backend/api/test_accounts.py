"""Account tests run without model weights: pytest backend/test_accounts.py."""
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from api import accounts


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(accounts, 'DB_PATH', tmp_path / 'accounts.db')
    app = FastAPI()
    app.include_router(accounts.router)
    with TestClient(app) as client:
        yield client


def test_accounts_and_private_history(client):
    assert client.get('/api/history').status_code == 401
    credentials = {'email': 'one@example.com', 'password': 'long test password'}
    response = client.post('/api/auth/register', json=credentials)
    assert response.status_code == 201
    assert 'HttpOnly' in response.headers['set-cookie']
    assert 'SameSite=strict' in response.headers['set-cookie']
    user_id = response.json()['user']['id']
    with accounts.database() as conn:
        row = conn.execute('SELECT * FROM users').fetchone()
        assert row['password_hash'] != credentials['password']
    query = SimpleNamespace(dataset='davis', smiles='CC', sequence='AAA', method='dock')
    accounts.save_prediction(user_id, query, {'score': 7, 'score_label': 'pKd'})
    assert client.get('/api/history').json()['total'] == 1
    old_cookie = client.cookies.get(accounts.COOKIE)
    assert client.post('/api/auth/logout', json={}).status_code == 204
    client.cookies.set(accounts.COOKIE, old_cookie)
    assert client.get('/api/history').status_code == 401
    client.cookies.clear()
    assert client.post('/api/auth/login', json={**credentials, 'password': 'wrong'}).status_code == 401
    assert client.post('/api/auth/login', json=credentials).status_code == 200
    assert client.get('/api/history').json()['history'][0]['smiles'] == 'CC'
    client.post('/api/auth/logout', json={})
    assert client.post('/api/auth/register', json={**credentials, 'email': 'two@example.com'}).status_code == 201
    assert client.get('/api/history').json()['total'] == 0


def test_validation_and_cross_site(client):
    assert client.post('/api/auth/register', json={'email': 'bad', 'password': 'long test password'}).status_code == 422
    assert client.post('/api/auth/register', json={'email': 'a@example.com', 'password': 'short'}).status_code == 422
    assert client.post('/api/auth/login', json={'email': 'a@example.com', 'password': 'test'},
                       headers={'Sec-Fetch-Site': 'cross-site'}).status_code == 403
    for _ in range(10):
        assert client.post('/api/auth/login', json={'email': 'none@example.com', 'password': 'test'}).status_code == 401
    assert client.post('/api/auth/login', json={'email': 'none@example.com', 'password': 'test'}).status_code == 429
