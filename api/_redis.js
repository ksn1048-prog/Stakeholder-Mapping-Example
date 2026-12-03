// Tiny client for Upstash Redis over its REST API (what Vercel's Storage → Upstash integration provides).
// No npm packages needed. Files starting with "_" in /api are not exposed as routes.
// Vercel may add a custom prefix when a database is connected (e.g. CURIOSITY_KV_REST_API_URL), so match on the ending.
const env = suffix => process.env[suffix] || Object.entries(process.env).find(([k, v]) => k.endsWith('_' + suffix) && v)?.[1];
const URL_ = env('KV_REST_API_URL') || env('UPSTASH_REDIS_REST_URL');
const TOKEN = env('KV_REST_API_TOKEN') || env('UPSTASH_REDIS_REST_TOKEN');

export const hasRedis = () => Boolean(URL_ && TOKEN);

export async function redis(command) {
  const r = await fetch(URL_, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command)
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

// Several commands in one round trip (Upstash's /pipeline endpoint). Returns each command's result.
export async function pipeline(commands) {
  const r = await fetch(URL_.replace(/\/$/, '') + '/pipeline', {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands)
  });
  const j = await r.json();
  if (!Array.isArray(j)) throw new Error(j.error || 'pipeline failed');
  return j.map(x => { if (x.error) throw new Error(x.error); return x.result; });
}
