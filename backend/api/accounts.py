"""Local email/password accounts and private prediction history for BightSite."""
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field

router = APIRouter(prefix='/api', tags=['accounts'])
DB_PATH = Path(os.environ.get('BIGHTSITE_ACCOUNTS_DB', Path(__file__).with_name('accounts.db')))
COOKIE = 'bightsite_session'
TTL = 7 * 24 * 3600


@contextmanager
def database():
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    try:
        conn.executescript('''
            CREATE TABLE IF NOT EXISTS users (
              id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL,
              password_hash TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS sessions (
              token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires REAL NOT NULL);
            CREATE TABLE IF NOT EXISTS predictions (
              id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, created_at REAL NOT NULL,
              dataset TEXT NOT NULL, smiles TEXT NOT NULL, sequence TEXT NOT NULL,
              method TEXT NOT NULL, result TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS predictions_user ON predictions(user_id, id);
            CREATE TABLE IF NOT EXISTS auth_attempts (key TEXT PRIMARY KEY, started REAL, count INTEGER);
        ''')
        yield conn
        conn.commit()
    finally:
        conn.close()


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def password_hash(password, salt):
    return hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1).hex()


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)


def validate_origin(request):
    # JSON-only auth requests and strict cookies; reject cross-site browser requests.
    if request.headers.get('sec-fetch-site') == 'cross-site':
        raise HTTPException(403, 'Cross-site account requests are not allowed.')


def throttle(request, email):
    key = digest((request.client.host if request.client else 'local') + '|' + email)
    now = time.time()
    with database() as conn:
        conn.execute('DELETE FROM auth_attempts WHERE started < ?', (now - 900,))
        row = conn.execute('SELECT count FROM auth_attempts WHERE key=?', (key,)).fetchone()
        if row and row['count'] >= 10:
            raise HTTPException(429, 'Too many attempts. Try again in 15 minutes.')
        conn.execute('INSERT INTO auth_attempts VALUES (?,?,1) ON CONFLICT(key) DO UPDATE SET count=count+1', (key, now))


def session_user(request, required=True):
    token = request.cookies.get(COOKIE)
    with database() as conn:
        row = conn.execute('SELECT users.id,email FROM sessions JOIN users ON users.id=sessions.user_id '
                           'WHERE token_hash=? AND expires>?', (digest(token or ''), time.time())).fetchone()
    if not row and required:
        raise HTTPException(401, 'Please log in to view your history.')
    return dict(row) if row else None


def issue_session(request, response, user):
    token = secrets.token_urlsafe(32)
    with database() as conn:
        conn.execute('DELETE FROM sessions WHERE expires<? OR token_hash=?',
                     (time.time(), digest(request.cookies.get(COOKIE, ''))))
        conn.execute('INSERT INTO sessions VALUES (?,?,?)', (digest(token), user['id'], time.time() + TTL))
    response.set_cookie(COOKIE, token, max_age=TTL, httponly=True, samesite='strict',
                        secure=request.url.scheme == 'https' or os.environ.get('BIGHTSITE_SECURE_COOKIES') == '1', path='/')
    response.headers['Cache-Control'] = 'no-store'
    return {'user': {'id': user['id'], 'email': user['email']}}


@router.post('/auth/register', status_code=201)
def register(credentials: Credentials, request: Request, response: Response):
    validate_origin(request)
    email = credentials.email.strip().lower()
    if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email):
        raise HTTPException(422, 'Enter a valid email address.')
    if len(credentials.password) < 12:
        raise HTTPException(422, 'Use a password of at least 12 characters.')
    throttle(request, email)
    salt = secrets.token_hex(16)
    hashed = password_hash(credentials.password, salt)
    try:
        with database() as conn:
            cursor = conn.execute('INSERT INTO users(email,salt,password_hash) VALUES (?,?,?)', (email, salt, hashed))
            user = {'id': cursor.lastrowid, 'email': email}
    except sqlite3.IntegrityError:
        raise HTTPException(409, 'An account already uses this email. Log in instead.')
    return issue_session(request, response, user)


@router.post('/auth/login')
def login(credentials: Credentials, request: Request, response: Response):
    validate_origin(request)
    email = credentials.email.strip().lower()
    throttle(request, email)
    with database() as conn:
        user = conn.execute('SELECT * FROM users WHERE email=?', (email,)).fetchone()
    salt = user['salt'] if user else '0' * 32
    hashed = password_hash(credentials.password, salt)
    if not user or not hmac.compare_digest(hashed, user['password_hash']):
        raise HTTPException(401, 'Email or password is incorrect.')
    return issue_session(request, response, dict(user))


@router.get('/auth/me')
def me(request: Request, response: Response):
    response.headers['Cache-Control'] = 'no-store'
    return {'user': session_user(request, required=False)}


@router.post('/auth/logout', status_code=204)
def logout(request: Request, response: Response):
    validate_origin(request)
    with database() as conn:
        conn.execute('DELETE FROM sessions WHERE token_hash=?', (digest(request.cookies.get(COOKIE, '')),))
    response.delete_cookie(COOKIE, path='/')


def save_prediction(user_id, query, result):
    with database() as conn:
        conn.execute('INSERT INTO predictions(user_id,created_at,dataset,smiles,sequence,method,result) VALUES (?,?,?,?,?,?,?)',
                     (user_id, time.time(), query.dataset, query.smiles, query.sequence, query.method, json.dumps(result)))


@router.delete('/history/{entry_id}', status_code=204)
def forget_prediction(entry_id: int, request: Request, response: Response):
    """Remove one saved prediction. Scoped to the signed-in user: an id belonging to somebody
    else deletes nothing and is reported as missing rather than as a permission error."""
    validate_origin(request)
    user = session_user(request)
    response.headers['Cache-Control'] = 'no-store'
    with database() as conn:
        removed = conn.execute('DELETE FROM predictions WHERE id=? AND user_id=?',
                               (entry_id, user['id'])).rowcount
    if not removed:
        raise HTTPException(404, 'That prediction is not in your notebook.')


@router.delete('/history')
def clear_history(request: Request, response: Response):
    """Empty the signed-in user's notebook. Nothing else is touched: the account itself and
    every other user's history are left as they are."""
    validate_origin(request)
    user = session_user(request)
    response.headers['Cache-Control'] = 'no-store'
    with database() as conn:
        removed = conn.execute('DELETE FROM predictions WHERE user_id=?', (user['id'],)).rowcount
    return {'removed': removed}


@router.get('/history')
def history(request: Request, response: Response, limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)):
    user = session_user(request)
    response.headers['Cache-Control'] = 'no-store'
    with database() as conn:
        rows = conn.execute('SELECT id,created_at,dataset,smiles,sequence,method,result FROM predictions '
                            'WHERE user_id=? ORDER BY id DESC LIMIT ? OFFSET ?', (user['id'], limit, offset)).fetchall()
        total = conn.execute('SELECT COUNT(*) FROM predictions WHERE user_id=?', (user['id'],)).fetchone()[0]
    return {'history': [{**dict(row), 'result': json.loads(row['result'])} for row in rows], 'total': total}
