// Live workshop board.
// GET  /api/board?ping=1                       -> { ok, db }
// GET  /api/board?s=CODE&p=PID[&k=KEY][&rev=N]  -> board state, or { rev, unchanged: true }
// POST /api/board { action, ... }               -> create | post | edit | delete | vote | admin | move | clear
// Boards expire 30 days after their last change.
import crypto from 'node:crypto';
import { hasRedis, redis, pipeline } from './_redis.js';

const TTL = String(60 * 60 * 24 * 30);
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PHASES = ['post', 'sort', 'vote', 'results'];
const COLORS = ['#fff2a5', '#a9daff', '#97edaa', '#ffc5cd', '#c2b5ff', '#ffd6a5'];
const MAX_NOTES = 400, MAX_PER_PERSON = 40, MAX_THEMES = 16;
const ACTIVITIES = ['free', 'hopes', 'hmw', 'crazy8'];
const KIND_COLORS = { hope: '#97edaa', fear: '#ffc5cd' };

const key = (s, part) => `board:${s}:${part}`;
const rid = n => Array.from(crypto.randomBytes(n), b => ALPH[b % ALPH.length]).join('');
const clean = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const hash = v => crypto.createHash('sha256').update(String(v)).digest('hex');
const pairs = flat => { const o = {}; for (let i = 0; i < (flat || []).length; i += 2) o[flat[i]] = flat[i + 1]; return o; };
const bodyOf = req => typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});

async function bump(s) {
  const res = await pipeline([['INCR', key(s, 'rev')], ...['meta', 'notes', 'votes', 'rev'].map(p => ['EXPIRE', key(s, p), TTL])]);
  return res[0];
}
async function loadMeta(s) { const raw = await redis(['GET', key(s, 'meta')]); return raw ? JSON.parse(raw) : null; }
const isAdmin = (meta, k) => Boolean(k) && meta.keyHash === hash(k);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET' && req.query && req.query.ping !== undefined) return res.status(200).json({ ok: true, db: hasRedis() });
  if (!hasRedis()) return res.status(503).json({ error: 'no_database' });
  try {
    if (req.method === 'GET') return await read(req, res);
    if (req.method === 'POST') return await write(req, res);
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'method_not_allowed' });
  } catch (e) {
    return res.status(500).json({ error: 'board_error', detail: String(e.message || e).slice(0, 200) });
  }
}

async function read(req, res) {
  const s = clean(req.query.s, 8).toUpperCase(), pid = clean(req.query.p, 40);
  const rev = Number(await redis(['GET', key(s, 'rev')]) || 0);
  if (!rev) return res.status(404).json({ error: 'no_board' });
  if (req.query.rev !== undefined && Number(req.query.rev) === rev) return res.status(200).json({ rev, unchanged: true });
  const [metaRaw, notesFlat, votesFlat] = await pipeline([['GET', key(s, 'meta')], ['HGETALL', key(s, 'notes')], ['HGETALL', key(s, 'votes')]]);
  if (!metaRaw) return res.status(404).json({ error: 'no_board' });
  const meta = JSON.parse(metaRaw);
  const admin = isAdmin(meta, req.query.k);
  const votes = Object.entries(pairs(votesFlat)).map(([p, v]) => [p, JSON.parse(v)]);
  const tally = {};
  votes.forEach(([, ids]) => ids.forEach(id => { tally[id] = (tally[id] || 0) + 1; }));
  const notes = Object.values(pairs(notesFlat)).map(v => JSON.parse(v)).sort((a, b) => a.at - b.at)
    .map(({ pid: author, ...n }) => ({ ...n, mine: Boolean(pid) && author === pid, author: admin ? hash(author).slice(0, 8) : undefined }));
  const authors = new Set(Object.values(pairs(notesFlat)).map(v => JSON.parse(v).pid)).size;
  const { keyHash, ...pub } = meta;
  return res.status(200).json({
    rev, admin, meta: pub, notes, now: Date.now(),
    tally: meta.phase === 'vote' && !meta.reveal && !admin ? {} : tally,
    myVotes: (votes.find(([p]) => p === pid) || [, []])[1],
    voters: votes.filter(([, ids]) => ids.length).length, authors
  });
}

async function write(req, res) {
  const b = bodyOf(req), action = b.action;

  if (action === 'create') {
    const prompt = clean(b.prompt, 160) || 'What should we talk about today?';
    const votesPer = Math.min(10, Math.max(1, Number(b.votesPer) || 3));
    const k = rid(16);
    for (let tries = 0; tries < 6; tries++) {
      const s = rid(4);
      const activity = ACTIVITIES.includes(b.activity) ? b.activity : 'free';
      const meta = { prompt, activity, phase: 'post', themes: [], votesPer, reveal: false, names: true, timer: null, created: Date.now(), keyHash: hash(k) };
      const ok = await redis(['SET', key(s, 'meta'), JSON.stringify(meta), 'NX', 'EX', TTL]);
      if (ok) { await bump(s); return res.status(200).json({ code: s, key: k }); }
    }
    return res.status(500).json({ error: 'no_code' });
  }

  const s = clean(b.s, 8).toUpperCase(), pid = clean(b.pid, 40);
  const meta = await loadMeta(s);
  if (!meta) return res.status(404).json({ error: 'no_board' });
  const admin = isAdmin(meta, b.key);

  if (action === 'post') {
    if (meta.phase !== 'post' && !admin) return res.status(409).json({ error: 'posting_closed' });
    const text = clean(b.text, 200);
    if (!text || !pid) return res.status(400).json({ error: 'empty' });
    const all = Object.values(pairs(await redis(['HGETALL', key(s, 'notes')]))).map(v => JSON.parse(v));
    if (all.length >= MAX_NOTES) return res.status(409).json({ error: 'board_full' });
    if (all.filter(n => n.pid === pid).length >= (meta.activity === 'crazy8' ? 8 : MAX_PER_PERSON)) return res.status(409).json({ error: 'too_many' });
    const kind = meta.activity === 'hopes' ? (b.kind === 'fear' ? 'fear' : 'hope') : '';
    const note = { id: rid(8), text, name: clean(b.name, 30), color: kind ? KIND_COLORS[kind] : (COLORS.includes(b.color) ? b.color : COLORS[0]), kind, done: false, theme: '', at: Date.now(), pid };
    await redis(['HSET', key(s, 'notes'), note.id, JSON.stringify(note)]);
    return res.status(200).json({ rev: await bump(s), id: note.id });
  }

  if (action === 'edit' || action === 'delete' || action === 'move' || action === 'done') {
    const raw = await redis(['HGET', key(s, 'notes'), clean(b.id, 12)]);
    if (!raw) return res.status(404).json({ error: 'no_note' });
    const note = JSON.parse(raw);
    const own = pid && note.pid === pid;
    if ((action === 'move' || action === 'done') && !admin) return res.status(403).json({ error: 'facilitator_only' });
    if (action !== 'move' && action !== 'done' && !own && !admin) return res.status(403).json({ error: 'not_yours' });
    if (action === 'delete') {
      await redis(['HDEL', key(s, 'notes'), note.id]);
    } else {
      if (action === 'edit') { const t = clean(b.text, 200); if (!t) return res.status(400).json({ error: 'empty' }); note.text = t; }
      if (action === 'move') note.theme = meta.themes.some(t => t.id === b.theme) ? b.theme : '';
      if (action === 'done') note.done = !note.done;
      await redis(['HSET', key(s, 'notes'), note.id, JSON.stringify(note)]);
    }
    return res.status(200).json({ rev: await bump(s) });
  }

  if (action === 'vote') {
    if (meta.phase !== 'vote') return res.status(409).json({ error: 'voting_closed' });
    if (!pid) return res.status(400).json({ error: 'no_pid' });
    const ids = (Array.isArray(b.votes) ? b.votes : []).map(v => clean(v, 12)).slice(0, meta.votesPer);
    const existing = new Set(ids.length ? (await redis(['HKEYS', key(s, 'notes')])) : []);
    const valid = ids.filter(id => existing.has(id));
    await redis(['HSET', key(s, 'votes'), pid, JSON.stringify(valid)]);
    return res.status(200).json({ rev: await bump(s), votes: valid });
  }

  if (action === 'admin') {
    if (!admin) return res.status(403).json({ error: 'facilitator_only' });
    const p = b.patch || {};
    if (p.prompt !== undefined) meta.prompt = clean(p.prompt, 160) || meta.prompt;
    if (PHASES.includes(p.phase)) meta.phase = p.phase;
    if (p.votesPer !== undefined) meta.votesPer = Math.min(10, Math.max(1, Number(p.votesPer) || 3));
    if (p.reveal !== undefined) meta.reveal = Boolean(p.reveal);
    if (p.names !== undefined) meta.names = Boolean(p.names);
    if (ACTIVITIES.includes(p.activity)) meta.activity = p.activity;
    if (p.timer !== undefined) { const secs = Math.min(3600, Math.max(10, Number(p.timer && p.timer.secs) || 0)); meta.timer = p.timer && secs ? { secs, endsAt: Date.now() + secs * 1000 } : null; }
    if (Array.isArray(p.themes)) meta.themes = p.themes.slice(0, MAX_THEMES).map(t => ({ id: clean(t.id, 12) || rid(6), name: clean(t.name, 40) || 'Theme' }));
    await redis(['SET', key(s, 'meta'), JSON.stringify(meta), 'EX', TTL]);
    if (Array.isArray(p.themes)) {
      const ids = new Set(meta.themes.map(t => t.id));
      const notes = Object.values(pairs(await redis(['HGETALL', key(s, 'notes')]))).map(v => JSON.parse(v)).filter(n => n.theme && !ids.has(n.theme));
      for (const n of notes) { n.theme = ''; await redis(['HSET', key(s, 'notes'), n.id, JSON.stringify(n)]); }
    }
    return res.status(200).json({ rev: await bump(s) });
  }

  if (action === 'clear') {
    if (!admin) return res.status(403).json({ error: 'facilitator_only' });
    await pipeline([['DEL', key(s, 'notes')], ['DEL', key(s, 'votes')]]);
    meta.phase = 'post'; meta.themes = [];
    await redis(['SET', key(s, 'meta'), JSON.stringify(meta), 'EX', TTL]);
    return res.status(200).json({ rev: await bump(s) });
  }

  return res.status(400).json({ error: 'unknown_action' });
}
