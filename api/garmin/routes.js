/* HTTP surface for the Garmin sidecar store. A factory over server.js's helpers, like coach/routes.js. */
import { upsertActivities, listActivities } from './store.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ROWS = 20000;

export function garminRoutes({ json, readBody, readSession }) {
  return {
    'POST /api/garmin/activities': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      const body = await readBody(req);
      if (!body || !Array.isArray(body.rows)) return json(res, 400, { error: 'rows[] required' });
      if (body.rows.length > MAX_ROWS) return json(res, 413, { error: 'too many rows' });
      json(res, 200, { saved: upsertActivities(user.id, body.rows) });
    },

    'GET /api/garmin/activities': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      const q = new URL(req.url, 'http://x').searchParams;
      const from = q.get('from') || '', to = q.get('to') || '';
      if ((from && !DAY.test(from)) || (to && !DAY.test(to))) return json(res, 400, { error: 'from/to must be YYYY-MM-DD' });
      json(res, 200, { activities: listActivities(user.id, from, to) });
    }
  };
}
