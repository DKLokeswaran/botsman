import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";

export type Database = DatabaseSync;
export type Row = Record<string, unknown>;

// Whether SQLite failed because another process has the database locked. The low byte of its code holds the kind of error,
// and the rest says more about it.
const lockedOut = (error: unknown) => (Number((error as { errcode?: number }).errcode) & 0xff) === 5;

// Each entry upgrades server.db by one version, in order.
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE owner (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    refresh_hash TEXT NOT NULL,
    device_name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    revoked_at INTEGER
  );
  CREATE TABLE bots (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    is_main INTEGER NOT NULL DEFAULT 0,
    avatar TEXT,
    model_provider TEXT,
    model_id TEXT,
    thinking_level TEXT NOT NULL DEFAULT 'medium',
    folder TEXT NOT NULL,
    permission_mode TEXT NOT NULL DEFAULT 'manual',
    approval_wait_ms INTEGER NOT NULL DEFAULT 3600000,
    network INTEGER NOT NULL DEFAULT 1,
    connections TEXT NOT NULL DEFAULT '{}',
    skills TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE UNIQUE INDEX bots_live_name ON bots (lower(name)) WHERE deleted_at IS NULL;
  CREATE TABLE chat_settings (
    bot_id TEXT PRIMARY KEY,
    model_provider TEXT,
    model_id TEXT,
    thinking_level TEXT
  );
  CREATE TABLE credentials (
    provider_id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    sealed TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE approvals (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL,
    conversation TEXT NOT NULL,
    call_id TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    args TEXT NOT NULL,
    reason TEXT NOT NULL,
    description TEXT NOT NULL,
    command TEXT NOT NULL,
    memory_edit TEXT,
    status TEXT NOT NULL,
    decision TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    answered_at INTEGER
  );
  CREATE INDEX approvals_status ON approvals (status, created_at);
  CREATE TABLE approval_grants (
    bot_id TEXT NOT NULL,
    conversation TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (bot_id, conversation, tool_name)
  );
  CREATE TABLE note_files (
    bot_id TEXT NOT NULL,
    name TEXT NOT NULL,
    mtime_ms INTEGER NOT NULL,
    size INTEGER NOT NULL,
    PRIMARY KEY (bot_id, name)
  );
  CREATE VIRTUAL TABLE note_index USING fts5 (bot_id UNINDEXED, name UNINDEXED, content, tokenize = 'porter unicode61');
  `,
  // Read markers for the bot list's unread counts. Chats that exist already start as read.
  `
  CREATE TABLE read_markers (bot_id TEXT PRIMARY KEY, read_at INTEGER NOT NULL);
  INSERT INTO read_markers (bot_id, read_at) SELECT id, CAST(unixepoch('subsec') * 1000 AS INTEGER) FROM bots;
  `,
  // Usage per reply, for spending by day and by bot. It starts empty: earlier replies kept no record here.
  `
  CREATE TABLE usage_log (
    bot_id TEXT NOT NULL,
    at INTEGER NOT NULL,
    input_tokens INTEGER NOT NULL,
    output_tokens INTEGER NOT NULL,
    cache_read_tokens INTEGER NOT NULL,
    cache_write_tokens INTEGER NOT NULL,
    total_tokens INTEGER NOT NULL,
    cost REAL NOT NULL
  );
  CREATE INDEX usage_log_at ON usage_log (at);
  `,
  // Routines and their run history. `timer_id` is the Pi Durable task that waits for the routine's next time.
  `
  CREATE TABLE routines (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL,
    name TEXT NOT NULL,
    prompt TEXT NOT NULL,
    schedule TEXT NOT NULL,
    time_zone TEXT NOT NULL,
    memory INTEGER NOT NULL DEFAULT 0,
    alert INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL,
    created_by TEXT,
    next_run_at INTEGER,
    timer_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX routines_bot ON routines (bot_id);
  CREATE TABLE routine_runs (
    id TEXT PRIMARY KEY,
    routine_id TEXT NOT NULL,
    bot_id TEXT NOT NULL,
    outcome TEXT NOT NULL,
    scheduled_for INTEGER,
    started_at INTEGER NOT NULL,
    finished_at INTEGER,
    error TEXT,
    missed_count INTEGER NOT NULL DEFAULT 0,
    missed_until INTEGER,
    conversation_id TEXT,
    message_id TEXT
  );
  CREATE INDEX routine_runs_routine ON routine_runs (routine_id, started_at);
  `,
  // The tokens each routine run used and what they cost, as JSON.
  `ALTER TABLE routine_runs ADD COLUMN usage TEXT;`,
  // Whether an approval raises an alert, decided when it is created: not while the owner has approval alerts off.
  // Approvals from before this count as alerted.
  `ALTER TABLE approvals ADD COLUMN alerted INTEGER NOT NULL DEFAULT 1;`,
  // The models the owner chose for the pickers. A provider's choices stay when it is disconnected. Models that bots or
  // their chats use already start as chosen.
  `
  CREATE TABLE selected_models (provider_id TEXT NOT NULL, model_id TEXT NOT NULL, PRIMARY KEY (provider_id, model_id));
  INSERT INTO selected_models (provider_id, model_id)
    SELECT model_provider, model_id FROM bots WHERE model_provider IS NOT NULL AND deleted_at IS NULL
    UNION
    SELECT chat_settings.model_provider, chat_settings.model_id FROM chat_settings JOIN bots ON bots.id = chat_settings.bot_id
      WHERE chat_settings.model_provider IS NOT NULL AND bots.deleted_at IS NULL;
  `,
  // Each provider's model list as pi.dev published it for one Pi version, and whether the owner wants the provider's new
  // models selected as they arrive.
  `
  CREATE TABLE model_lists (
    provider_id TEXT PRIMARY KEY,
    pi_version TEXT NOT NULL,
    models TEXT NOT NULL,
    etag TEXT,
    synced_at INTEGER NOT NULL
  );
  CREATE TABLE provider_model_settings (provider_id TEXT PRIMARY KEY, select_new_models INTEGER NOT NULL);
  `,
];

// Opens server.db and brings its schema up to date.
export function openDatabase(file: string): Database {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  migrate(db);
  return db;
}

// Opens server.db as it is, without bringing its schema up to date.
export function openDatabaseReadOnly(file: string): Database {
  return new DatabaseSync(file, { readOnly: true, timeout: 5000 });
}

// Opens server.db for changes without bringing its schema up to date, so a server already running on it is not disturbed.
// It never waits for a lock by itself; use it with `whenUnlocked`.
export function openDatabaseAsIs(file: string): Database {
  return new DatabaseSync(file, { timeout: 0 });
}

function migrate(db: Database): void {
  const current = Number((db.prepare("PRAGMA user_version").get() as Row).user_version);
  for (let version = current; version < MIGRATIONS.length; version++) {
    db.exec("BEGIN");
    db.exec(MIGRATIONS[version]!);
    db.exec(`PRAGMA user_version = ${version + 1}`);
    db.exec("COMMIT");
  }
}

// Runs `work` in one transaction.
export function transaction<T>(db: Database, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

// Runs `work`, trying again for up to 5 seconds while another process has the database locked. Between tries this process
// can still react, for example to Ctrl-C.
export async function whenUnlocked<T>(work: () => T): Promise<T> {
  const giveUpAt = Date.now() + 5000;
  for (;;) {
    try {
      return work();
    } catch (error) {
      if (!lockedOut(error) || Date.now() > giveUpAt) throw error;
    }
    await sleep(50);
  }
}

export function readSetting(db: Database, key: string): string | undefined {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as Row | undefined;
  return row === undefined ? undefined : String(row.value);
}

export function writeSetting(db: Database, key: string, value: string): void {
  db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(key, value);
}
