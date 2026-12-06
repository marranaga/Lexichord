import { DatabaseSync } from 'node:sqlite'

/** Each entry upgrades the database by one `user_version`; never edit one once released. */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE entries (
    id INTEGER PRIMARY KEY,
    word TEXT NOT NULL UNIQUE
  );
  CREATE TABLE outlines (
    entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    outline TEXT NOT NULL,
    PRIMARY KEY (entry_id, position)
  );
  CREATE TABLE lists (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
  );
  CREATE TABLE list_entries (
    list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    PRIMARY KEY (list_id, entry_id)
  );
  CREATE TABLE review_state (
    entry_id INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
    ease REAL NOT NULL,
    interval_days INTEGER NOT NULL,
    reps INTEGER NOT NULL,
    due_at TEXT NOT NULL
  );
  CREATE TABLE attempts (
    id INTEGER PRIMARY KEY,
    entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    at TEXT NOT NULL,
    correct INTEGER NOT NULL,
    revealed INTEGER NOT NULL,
    elapsed_ms INTEGER NOT NULL
  );
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  'ALTER TABLE entries ADD COLUMN is_brief INTEGER NOT NULL DEFAULT 0',
  `
  CREATE TABLE quiz_runs (
    id INTEGER PRIMARY KEY,
    started_at TEXT NOT NULL,
    mode TEXT NOT NULL,
    duration_sec INTEGER,
    list_id INTEGER REFERENCES lists(id) ON DELETE SET NULL,
    kind TEXT NOT NULL,
    words_shown INTEGER NOT NULL,
    correct INTEGER NOT NULL,
    missed INTEGER NOT NULL,
    score REAL NOT NULL,
    per_minute REAL NOT NULL,
    elapsed_ms INTEGER NOT NULL
  );
  CREATE INDEX quiz_runs_by_duration ON quiz_runs (duration_sec, score DESC);
  `
]

export function migrate(db: DatabaseSync): void {
  const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number }
  for (let version = user_version; version < MIGRATIONS.length; version++) {
    db.exec('BEGIN')
    try {
      db.exec(MIGRATIONS[version])
      db.exec(`PRAGMA user_version = ${version + 1}`)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
}

export function openDatabase(path = ':memory:'): DatabaseSync {
  const db = new DatabaseSync(path)
  // foreign_keys cannot be changed inside a transaction, so set it before anything else runs.
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('PRAGMA journal_mode = WAL')
  migrate(db)
  return db
}
