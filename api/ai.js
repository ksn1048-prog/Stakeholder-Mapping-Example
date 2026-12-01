// GET  /api/ai  -> { enabled }  (true when ANTHROPIC_API_KEY is set)
// POST /api/ai { task, context, input, image? } -> task-specific JSON
// The page only sends a task name and data; the prompts live here, so the key can't be used for anything else.
import { hasRedis, redis } from './_redis.js';

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const DAILY_LIMIT = Number(process.env.AI_DAILY_LIMIT || 150);

const SYSTEM = `You help a policy engagement team map their stakeholders.
You suggest; people decide. Prefer a few well-supported suggestions over many weak ones.
Say plainly when you are unsure, and never present a guess as fact.
Suggest organisations or roles, never named private individuals.
Use UK English. Reply with one JSON object only, no prose around it, matching the schema you are given.`;

const scoresHint = c => `Score fields are 0-100: ${(c.dims || []).map(d => `${d.key} (${d.label})`).join(', ')}. Category fields: ${(c.cats || []).map(x => `${x.key} (${x.label})`).join(', ')}; reuse existing category values where they fit.`;
const mapText = c => `Project: ${c.project}\n${scoresHint(c)}\nCurrent map (JSON):\n${JSON.stringify(c.items)}`;

const TASKS = {
  scout: (c, input) => `${mapText(c)}\n\nSuggest up to 6 stakeholder organisations or roles that are missing from this map and matter for the project.${input ? ` Focus on: ${input}` : ''}
Schema: {"suggestions":[{"name":string,"cats":{categoryKey:value},"dims":{scoreKey:number},"why":string (one sentence),"confidence":"low"|"med"|"high"}]}`,

  selector: (c, input) => `${mapText(c)}\n\nThe team is planning this engagement: ${input}
Pick who from the current map to invite (usually 3-8) and say why in one sentence each. Note anyone notable you left out.
Schema: {"invite":[{"code":string,"why":string}],"note":string}`,

  enhancer: (c, input) => `${mapText(c)}\n\nFocus on these stakeholder codes: ${JSON.stringify((input && input.focus) || [])}.
Suggest improvements to their entries: missing notes on remit or relevance, scores that look off, confidence that should change. Only suggest what you can justify.
Fields you may change: notes, confidence (low|med|high), or any score or category key.
Schema: {"updates":[{"code":string,"field":string,"value":string|number,"why":string}]}`,

  scraper: (c, input) => `${mapText(c)}\n\nText pasted by the team:\n"""${String(input).slice(0, 15000)}"""
List the organisations or roles in this text that are relevant stakeholders for the project. If one is already on the map, give its code as existing_code. Summarise each mention in your own words, in one short sentence.
Schema: {"found":[{"name":string,"existing_code":string|null,"cats":{categoryKey:value},"dims":{scoreKey:number},"mention":string}]}`,

  updater: (c, input) => `${mapText(c)}\n\nNew information from the team:\n"""${String(input).slice(0, 8000)}"""
Propose changes to existing stakeholders that follow from this information. Only propose what the information supports.
Schema: {"moves":[{"code":string,"changes":{fieldKey:value},"why":string}]}`,

  redteam: c => `${mapText(c)}\n\nAct as a critical friend. Challenge this map: blind spots (missing sectors, levels of government, affected groups), wishful stances, placements that rest on thin evidence, groups treated as a bloc. Up to 6 flags, most important first.
Schema: {"flags":[{"severity":"high"|"medium"|"low","title":string,"detail":string,"codes":[string]}]}`,

  photo: (c, input) => `This is a photo of a workshop wall: a printed poster with four black corner markers (TL, TR, BL, BR) and stakeholder cards stuck on it. Each card has a short code in a coloured circle, from this list: ${JSON.stringify((input && input.codes) || [])}.
The horizontal axis is "${input && input.x}" (left = 0, right = 100) and the vertical axis is "${input && input.y}" (bottom = 0, top = 100), measured inside the corner markers.
For every card whose code you can read, give the position of the card's centre. List codes you can see but can't read confidently under unreadable.
Schema: {"placements":[{"code":string,"x":number,"y":number}],"unreadable":[string],"note":string}`,

  narrative: (c, input) => `Project: ${c.project}\nHere is an analysis of how the team's stakeholder map changed between two versions:\n${JSON.stringify(input)}
Write one plain paragraph (under 170 words) for the team: what changed, and what it suggests about how to improve their stakeholder mapping process next time. Don't invent facts beyond the analysis.
Schema: {"text":string}`
};

function firstJSON(text) {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inStr = false, escp = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) { if (escp) escp = false; else if (ch === '\\') escp = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) { try { return JSON.parse(text.slice(start, i + 1)); } catch { return null; } }
  }
  return null;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.ANTHROPIC_API_KEY;
  if (req.method === 'GET') return res.status(200).json({ enabled: Boolean(key) });
  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'method_not_allowed' }); }
  if (!key) return res.status(501).json({ error: 'no_api_key' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const { task, context, input, image } = body;
  const build = TASKS[task];
  if (!build) return res.status(400).json({ error: 'unknown_task' });
  if (!context || !Array.isArray(context.items) || JSON.stringify(context).length > 80_000) return res.status(400).json({ error: 'bad_context' });
  if (image && (task !== 'photo' || typeof image.data !== 'string' || image.data.length > 3_500_000)) return res.status(400).json({ error: 'bad_image' });

  if (hasRedis()) {
    const day = new Date().toISOString().slice(0, 10);
    const n = await redis(['INCR', `sandbox:ai:${day}`]);
    if (n === 1) await redis(['EXPIRE', `sandbox:ai:${day}`, '172800']);
    if (n > DAILY_LIMIT) return res.status(429).json({ error: 'daily_limit' });
  }

  const content = [];
  if (image && task === 'photo') content.push({ type: 'image', source: { type: 'base64', media_type: image.type || 'image/jpeg', data: image.data } });
  content.push({ type: 'text', text: build(context, input) });

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 2000, system: SYSTEM, messages: [{ role: 'user', content }] })
    });
    if (!r.ok) return res.status(502).json({ error: 'upstream', status: r.status, detail: (await r.text()).slice(0, 300) });
    const j = await r.json();
    const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    const parsed = firstJSON(text);
    if (!parsed) return res.status(502).json({ error: 'unparseable' });
    return res.status(200).json(parsed);
  } catch (e) {
    return res.status(502).json({ error: 'upstream', detail: String(e.message || e).slice(0, 200) });
  }
}
