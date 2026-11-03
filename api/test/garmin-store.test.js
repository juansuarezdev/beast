/* Garmin sidecar: per-user SQLite file, upsert by gid, date-range read, and the route guards. */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'garmin-'));
process.env.DATA_DIR = tmp;
const { upsertActivities, listActivities, closeAll } = await import('../garmin/store.js');
const { garminRoutes } = await import('../garmin/routes.js');

const row = (o = {}) => ({
  gid: 'gcsv:2026-10-09 18:00:00|swim', d: '2026-10-09', started: '2026-10-09T18:00:00', type: 'swim',
  name: 'Natación en piscina', duration_s: 2156, distance_m: 575, avg_hr: 135, max_hr: 168, calories: 170,
  raw: { 'Brazadas totales': '166' }, ...o
});

after(() => { closeAll(); fs.rmSync(tmp, { recursive: true, force: true }); });

describe('store', () => {
  it('saves rows and reads them back by date range', () => {
    assert.equal(upsertActivities('u1', [row(), row({ gid: 'g:2', d: '2026-10-29', started: '2026-10-29T08:00:00' })]), 2);
    assert.equal(listActivities('u1', '2026-10-01', '2026-10-15').length, 1);
    assert.equal(listActivities('u1').length, 2);
    const a = listActivities('u1', '2026-10-09', '2026-10-09')[0];
    assert.equal(a.distance_m, 575);
    assert.equal(a.avg_hr, 135);
  });

  it('is idempotent: the same gid overwrites', () => {
    upsertActivities('u1', [row({ calories: 999 })]);
    const all = listActivities('u1');
    assert.equal(all.length, 2);
    assert.equal(all.find(r => r.gid.startsWith('gcsv:')).calories, 999);
  });

  it('skips rows without gid or a valid date, nulls non-numbers', () => {
    assert.equal(upsertActivities('u2', [{ d: '2026-01-01' }, row({ d: 'nope' }), null, row({ gid: 'g:9', avg_hr: 'x' })]), 1);
    assert.equal(listActivities('u2')[0].avg_hr, null);
  });

  it('keeps users apart and the file name safe', () => {
    upsertActivities('../evil', [row()]);
    assert.ok(fs.existsSync(path.join(tmp, 'garmin-evil.sqlite')));
    assert.equal(listActivities('u3').length, 0);
  });
});

describe('routes', () => {
  const sent = [];
  const json = (res, code, body) => sent.push([code, body]);
  const make = user => garminRoutes({ json, readBody: async req => req.body, readSession: () => user });

  before(() => { sent.length = 0; });

  it('401 when signed out', async () => {
    await make(null)['POST /api/garmin/activities']({ body: { rows: [] } }, {});
    await make(null)['GET /api/garmin/activities']({ url: '/api/garmin/activities' }, {});
    assert.deepEqual(sent.map(s => s[0]), [401, 401]);
  });

  it('400 on bad body and bad dates, 200 on save and list', async () => {
    sent.length = 0;
    const r = make({ id: 'u4' });
    await r['POST /api/garmin/activities']({ body: {} }, {});
    await r['GET /api/garmin/activities']({ url: '/api/garmin/activities?from=yesterday' }, {});
    await r['POST /api/garmin/activities']({ body: { rows: [row()] } }, {});
    await r['GET /api/garmin/activities']({ url: '/api/garmin/activities?from=2026-10-01' }, {});
    assert.deepEqual(sent.map(s => s[0]), [400, 400, 200, 200]);
    assert.equal(sent[2][1].saved, 1);
    assert.equal(sent[3][1].activities.length, 1);
  });
});
