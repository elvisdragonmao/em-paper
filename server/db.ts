import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "./config.js";

let db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (db) return db;
  const cfg = loadConfig();
  mkdirSync(cfg.dataDir, { recursive: true });
  const path = join(cfg.dataDir, "em-paper.sqlite");
  db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;");
  migrate(db);
  return db;
}

function migrate(d: DatabaseSync) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS ai_usage_samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      ts INTEGER NOT NULL,              -- epoch ms of sample
      window_type TEXT NOT NULL,        -- '5h' | 'weekly'
      remaining_percent REAL NOT NULL,  -- 0..100
      reset_at INTEGER,                 -- epoch ms
      data_status TEXT NOT NULL         -- 'ok' | 'stale' | 'error'
    );
    CREATE INDEX IF NOT EXISTS idx_ai_acct_win_ts ON ai_usage_samples (account_id, window_type, ts);

    CREATE TABLE IF NOT EXISTS currency_daily (
      pair TEXT NOT NULL,
      date_key TEXT NOT NULL,           -- YYYY-MM-DD (Asia/Taipei)
      rate REAL NOT NULL,
      ts INTEGER NOT NULL,
      PRIMARY KEY (pair, date_key)
    );

    CREATE TABLE IF NOT EXISTS kv (
      k TEXT PRIMARY KEY,
      v TEXT NOT NULL,
      ts INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wallpaper_history (
      wallpaper_id TEXT NOT NULL,
      ts INTEGER NOT NULL
    );
  `);
}

// ---- AI usage history ----
export function insertAiSample(s: {
  accountId: string; provider: string; windowType: "5h" | "weekly";
  remainingPercent: number; resetAt: number | null; dataStatus: string; ts?: number;
}) {
  getDb().prepare(
    `INSERT INTO ai_usage_samples (account_id, provider, ts, window_type, remaining_percent, reset_at, data_status)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(s.accountId, s.provider, s.ts ?? Date.now(), s.windowType, s.remainingPercent, s.resetAt, s.dataStatus);
}

/** Return [{ts, remaining}] for a window over the last `sinceMs` ms, only ok samples, ascending. */
export function aiSeries(accountId: string, windowType: "5h" | "weekly", sinceMs: number): { ts: number; v: number }[] {
  const rows = getDb().prepare(
    `SELECT ts, remaining_percent AS v FROM ai_usage_samples
     WHERE account_id = ? AND window_type = ? AND data_status = 'ok' AND ts >= ?
     ORDER BY ts ASC`
  ).all(accountId, windowType, Date.now() - sinceMs) as { ts: number; v: number }[];
  return rows;
}

export function pruneAiSamples(keepMs: number) {
  getDb().prepare(`DELETE FROM ai_usage_samples WHERE ts < ?`).run(Date.now() - keepMs);
}

// ---- currency history ----
export function upsertCurrencyDaily(pair: string, dateKey: string, rate: number) {
  getDb().prepare(
    `INSERT INTO currency_daily (pair, date_key, rate, ts) VALUES (?, ?, ?, ?)
     ON CONFLICT(pair, date_key) DO UPDATE SET rate = excluded.rate, ts = excluded.ts`
  ).run(pair, dateKey, rate, Date.now());
}

export function previousCurrency(pair: string, beforeDateKey: string): { date_key: string; rate: number } | undefined {
  return getDb().prepare(
    `SELECT date_key, rate FROM currency_daily WHERE pair = ? AND date_key < ? ORDER BY date_key DESC LIMIT 1`
  ).get(pair, beforeDateKey) as any;
}

// ---- kv (last-known-good module payloads, wallpaper state) ----
export function kvSet(k: string, v: unknown) {
  getDb().prepare(`INSERT INTO kv (k, v, ts) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, ts = excluded.ts`)
    .run(k, JSON.stringify(v), Date.now());
}
export function kvGet<T = any>(k: string): { v: T; ts: number } | null {
  const row = getDb().prepare(`SELECT v, ts FROM kv WHERE k = ?`).get(k) as { v: string; ts: number } | undefined;
  if (!row) return null;
  try { return { v: JSON.parse(row.v) as T, ts: row.ts }; } catch { return null; }
}

// ---- wallpaper recent history (avoid repeats) ----
export function recordWallpaper(id: string) {
  getDb().prepare(`INSERT INTO wallpaper_history (wallpaper_id, ts) VALUES (?, ?)`).run(id, Date.now());
}
export function recentWallpapers(limit: number): string[] {
  const rows = getDb().prepare(`SELECT wallpaper_id FROM wallpaper_history ORDER BY ts DESC LIMIT ?`).all(limit) as { wallpaper_id: string }[];
  return rows.map((r) => r.wallpaper_id);
}
