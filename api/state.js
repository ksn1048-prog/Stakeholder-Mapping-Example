// GET  /api/state          -> { rev, data }   (data is null until the first save)
// GET  /api/state?rev=N    -> { rev, unchanged: true } when nothing changed since N
// PUT  /api/state { baseRev, data } -> { rev } or 409 { rev, data } if someone saved first
import { hasRedis, redis } from './_redis.js';

const KEY = 'sandbox:workspace';
const REV = 'sandbox:rev';
const MAX_BYTES = 900_000;

// Atomic compare-and-set: only write if nobody else saved since baseRev.
const CAS = `
local cur = tonumber(redis.call('GET', KEYS[2]) or '0')
if cur ~= tonumber(ARGV[2]) then return {0, cur} end
redis.call('SET', KEYS[1], ARGV[1])
redis.call('SET', KEYS[2], cur + 1)
return {1, cur + 1}`;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!hasRedis()) return res.status(503).json({ error: 'no_database', hint: 'Connect an Upstash Redis database in Vercel → Storage, then redeploy.' });

  try {
    if (req.method === 'GET') {
      const rev = Number(await redis(['GET', REV]) || 0);
      if (req.query && req.query.rev !== undefined && Number(req.query.rev) === rev) return res.status(200).json({ rev, unchanged: true });
      const raw = await redis(['GET', KEY]);
      return res.status(200).json({ rev, data: raw ? JSON.parse(raw) : null });
    }

    if (req.method === 'PUT') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const { baseRev, data } = body;
      if (!data || typeof data !== 'object' || !Array.isArray(data.items)) return res.status(400).json({ error: 'bad_data' });
      const json = JSON.stringify(data);
      if (json.length > MAX_BYTES) return res.status(413).json({ error: 'too_large' });
      const [ok, rev] = await redis(['EVAL', CAS, '2', KEY, REV, json, String(Number(baseRev) || 0)]);
      if (ok === 1) return res.status(200).json({ rev });
      const raw = await redis(['GET', KEY]);
      return res.status(409).json({ rev, data: raw ? JSON.parse(raw) : null });
    }

    res.setHeader('Allow', 'GET, PUT');
    return res.status(405).json({ error: 'method_not_allowed' });
  } catch (e) {
    return res.status(500).json({ error: 'storage_error', detail: String(e.message || e).slice(0, 200) });
  }
}
