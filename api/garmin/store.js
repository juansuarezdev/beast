/* Garmin sidecar store: one SQLite file per user (data/garmin-<uid>.sqlite), apart from the
 * JSON state and from anything upstream ships. Holds the raw figures Beast's own state has no
 * room for (heart rate, calories, the untouched export row) so recovery features can read them
 * later. node:sqlite is built in from Node 22.13; it prints an ExperimentalWarning, which is fine.
 */
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const safe = uid => String(uid).replace(/[^a-zA-Z0-9_-]/g, '');
const dir = () => process.env.DATA_DIR || '/data';
const open = new Map(); // path -> DatabaseSync

function db(uid) {
  const id = safe(uid);
  if (!id) throw new Error('bad uid');
  const file = path.join(dir(), `garmin-${id}.sqlite`);
  let d = open.get(file);
  if (!d) {
    fs.mkdirSync(dir(), { recursive: true });
    d = new DatabaseSync(file);
    d.exec(`CREATE TABLE IF NOT EXISTS activities (
      gid TEXT PRIMARY KEY,
      activity_date TEXT NOT NULL,
      started_at TEXT,
      activity_type TEXT,
      name TEXT,
      duration_s INTEGER,
      distance_m INTEGER,
      avg_hr INTEGER,
      max_hr INTEGER,
      calories INTEGER,
      raw TEXT,
      source TEXT NOT NULL DEFAULT 'import',
      imported_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS activities_date ON activities (activity_date);`);
    open.set(file, d);
  }
  return d;
}

const int = v => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.round(Number(v)) : null);
const str = (v, n = 200) => (v == null ? null : String(v).slice(0, n));

/** Idempotent: the same gid overwrites its row. Returns how many rows were valid. */
export function upsertActivities(uid, rows, source = 'import') {
  const d = db(uid);
  const stmt = d.prepare(`INSERT INTO activities
    (gid, activity_date, started_at, activity_type, name, duration_s, distance_m, avg_hr, max_hr, calories, raw, source, imported_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(gid) DO UPDATE SET
      activity_date = excluded.activity_date, started_at = excluded.started_at,
      activity_type = excluded.activity_type, name = excluded.name, duration_s = excluded.duration_s,
      distance_m = excluded.distance_m, avg_hr = excluded.avg_hr, max_hr = excluded.max_hr,
      calories = excluded.calories, raw = excluded.raw, source = excluded.source,
      imported_at = excluded.imported_at`);
  const now = new Date().toISOString();
  let n = 0;
  d.exec('BEGIN');
  try {
    for (const r of rows) {
      if (!r || !r.gid || !/^\d{4}-\d{2}-\d{2}$/.test(r.d || '')) continue;
      stmt.run(str(r.gid), r.d, str(r.started, 40), str(r.type, 60), str(r.name), int(r.duration_s), int(r.distance_m),
        int(r.avg_hr), int(r.max_hr), int(r.calories), r.raw ? JSON.stringify(r.raw).slice(0, 20000) : null, source, now);
      n++;
    }
    d.exec('COMMIT');
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
  return n;
}

/** Activities between two YYYY-MM-DD dates (inclusive, either optional), oldest first. */
export function listActivities(uid, from, to) {
  const rows = db(uid).prepare(`SELECT gid, activity_date AS d, started_at AS started, activity_type AS type, name,
      duration_s, distance_m, avg_hr, max_hr, calories, source, imported_at
    FROM activities WHERE activity_date >= ? AND activity_date <= ? ORDER BY started_at, gid`)
    .all(from || '0000-00-00', to || '9999-99-99');
  return rows.map(r => ({ ...r }));
}

/** Test hook: close handles so a temp dir can be removed. */
export function closeAll() {
  for (const d of open.values()) d.close();
  open.clear();
}
