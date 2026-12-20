import json
import os
import sqlite3
from datetime import datetime, timezone


def _database_path():
    configured_path = os.getenv('CODE_REVIEW_DB')
    if configured_path:
        return os.path.abspath(configured_path)
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), 'instance', 'reviews.sqlite3')


def _connect():
    path = _database_path()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    connection = sqlite3.connect(path)
    connection.row_factory = sqlite3.Row
    return connection


def initialize():
    with _connect() as connection:
        connection.execute(
            '''
            CREATE TABLE IF NOT EXISTS reviews (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                created_at TEXT NOT NULL,
                filename TEXT NOT NULL,
                language TEXT NOT NULL,
                code TEXT NOT NULL,
                review_json TEXT NOT NULL
            )
            '''
        )


def save_review(filename, language, code, review):
    initialize()
    with _connect() as connection:
        cursor = connection.execute(
            'INSERT INTO reviews (created_at, filename, language, code, review_json) VALUES (?, ?, ?, ?, ?)',
            (
                datetime.now(timezone.utc).isoformat(),
                filename,
                language,
                code,
                json.dumps(review),
            ),
        )
        return cursor.lastrowid


def list_reviews(limit=50):
    initialize()
    with _connect() as connection:
        rows = connection.execute(
            'SELECT id, created_at, filename, language, review_json FROM reviews ORDER BY id DESC LIMIT ?',
            (limit,),
        ).fetchall()
    return [
        {
            'id': row['id'],
            'created_at': row['created_at'],
            'filename': row['filename'],
            'language': row['language'],
            'overall_score': json.loads(row['review_json']).get('overall_score'),
            'summary': json.loads(row['review_json']).get('summary'),
        }
        for row in rows
    ]


def get_review(review_id):
    initialize()
    with _connect() as connection:
        row = connection.execute('SELECT * FROM reviews WHERE id = ?', (review_id,)).fetchone()
    if row is None:
        return None
    return {
        'id': row['id'],
        'created_at': row['created_at'],
        'filename': row['filename'],
        'language': row['language'],
        'code': row['code'],
        'review': json.loads(row['review_json']),
    }
