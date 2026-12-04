import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

let database: DatabaseSync | undefined;

export function accountDb() {
  if (database) return database;
  const path = resolve(process.env.FORMA_DB_PATH || '.forma-data/forma.sqlite');
  mkdirSync(dirname(path), {recursive: true, mode: 0o700});
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE,
      salt TEXT NOT NULL, password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id),
      expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
    CREATE TABLE IF NOT EXISTS projects (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id),
      revision INTEGER NOT NULL, mutation TEXT NOT NULL, data TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS auth_limits (
      key TEXT PRIMARY KEY, expires INTEGER NOT NULL, attempts INTEGER NOT NULL
    );
  `);
  database = db;
  return db;
}

export function allowAttempt(key: string, limit: number) {
  const db = accountDb();
  const now = Date.now();
  db.prepare('DELETE FROM auth_limits WHERE expires <= ?').run(now);
  return Boolean(db.prepare(`
    INSERT INTO auth_limits (key, expires, attempts) VALUES (?, ?, 1)
    ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1 WHERE attempts < ?
    RETURNING attempts
  `).get(key, now + 15 * 60_000, limit));
}
