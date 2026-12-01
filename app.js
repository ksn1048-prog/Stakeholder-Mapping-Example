/* Stakeholder sandbox: shared map, versions, workshop labels and AI assistants.
   Shared data lives behind /api/state (Vercel + Redis). Without it, the page saves in this browser only. */
(() => {
'use strict';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const uid = () => Math.random().toString(36).slice(2, 10);
const nowISO = () => new Date().toISOString();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fmtDate = iso => { try { return new Date(iso).toLocaleDateString('en-GB', {day:'numeric', month:'short', year:'numeric'}); } catch (e) { return ''; } };
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'field';
const num = v => Math.round(clamp(Number(v) || 0, 0, 100));
const plural = (n, a, b) => `${n} ${n === 1 ? a : (b || a + 's')}`;

const PALETTE = ['#c2b5ff','#a9daff','#97edaa','#ffc5cd','#fff2a5','#d2d5ff','#ffd6a5','#b8f0e0','#e4e1d8','#f3c4ff'];
const STANCE_ORDER = ['Supportive','Neutral','Opposed','Unknown'];
const STANCE_COL = {Supportive:'#97edaa', Neutral:'#fff2a5', Opposed:'#ffc5cd', Unknown:'#d2d5ff'};
const tilt = id => { let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) | 0; return ((Math.abs(h) % 9) - 4) * 1.1; };
const CONF = {low:'Low', med:'Medium', high:'High'};
const textOn = hex => { const h = hex.replace('#',''); const [r,g,b] = [0,2,4].map(i => parseInt(h.substr(i,2),16)/255).map(c => c <= .03928 ? c/12.92 : ((c+.055)/1.055)**2.4); return (0.2126*r + 0.7152*g + 0.0722*b) > 0.4 ? '#0b0b1f' : '#ffffff'; };

/* ---------- sample project (fictional) ---------- */
const SEED_VERSION = 2;
const SEED_ITEMS = [
  ['A1','Industrial strategy team','Government','Supportive',88,90,75,'high','Policy owner for the clean energy industries plan. Wants evidence on UK recycling capacity and jobs.',0],
  ['A2','Treasury spending team','Government','Neutral',92,22,30,'med','Engages when public money or tax reliefs are on the table.',0],
  ['A3','Environment regulator','Regulator','Neutral',74,48,60,'low','',0],
  ['A4','Offshore energy regulator','Regulator','Unknown',70,18,40,'low','',1],
  ['A5','Business and trade select committee','Parliament','Supportive',64,70,85,'med','Inquiry on critical industries; clerks welcome written evidence.',0],
  ['A6','Parliamentary research service','Parliament','Neutral',30,36,95,'high','Briefing on end-of-life wind assets planned for spring.',0],
  ['A7','Wind industry trade association','Industry','Opposed',56,88,35,'med','Opposes mandatory recycling quotas; prefers voluntary commitments.',0],
  ['A8','Turbine manufacturer','Industry','Neutral',84,64,45,'low','',0],
  ['A9','Composite recycling start-ups','Industry','Supportive',20,90,70,'high','Could host site visits. Need certainty that someone will buy recycled material.',1],
  ['A10','Cement and construction sector body','Industry','Neutral',40,58,40,'med','Potential buyer of recycled blade material for cement kilns.',0],
  ['A11','Environmental NGO coalition','Civil society','Supportive',40,93,65,'high','',0],
  ['A12','Coastal community groups','Civil society','Unknown',16,42,55,'low','Raised local jobs and landfill worries at the policy workshop.',2],
  ['A13','Regional growth partnership (North East)','Local and devolved','Supportive',30,76,75,'high','Wants recycling plants built in the region.',0],
  ['A14','Devolved government energy leads','Local and devolved','Neutral',50,55,60,'med','',2],
  ['A15','Composites research centre','Research','Supportive',14,66,92,'high','Partner lab: data on pyrolysis and solvolysis yields.',0],
  ['A16','Ports and decommissioning operators','Industry','Opposed',44,75,30,'low','Blades come ashore at ports; worried about storage space and handling costs.',2]
];
const PAST = {
  A2:{0:{interest:10},1:{interest:10}}, A3:{0:{interest:30}}, A5:{0:{power:50},1:{power:50}},
  A7:{0:{power:42}}, A8:{0:{stance:'Supportive',power:62}}, A9:{1:{power:10}},
  A10:{0:{stance:'Supportive'},1:{stance:'Supportive'}}, A13:{0:{power:20}}
};
const VERS = [['Kick-off','2026-03-10T10:00:00Z'],['After scoping interviews','2026-06-02T10:00:00Z'],['After policy workshop','2026-09-15T10:00:00Z']];
function seed() {
  const items = SEED_ITEMS.map(r => ({id:'i'+r[0], code:r[0], name:r[1], sector:r[2], stance:r[3], power:r[4], interest:r[5], appetite:r[6], confidence:r[7], notes:r[8], addedAt:VERS[r[9]][1]}));
  const versions = VERS.map(([label, at], k) => ({id:'v'+k, label, at,
    items: items.filter((it, i) => SEED_ITEMS[i][9] <= k).map(it => Object.assign(clone(it), (PAST[it.code] || {})[k] || {}))}));
  return {schema:1, sample:true, seedVersion:SEED_VERSION, project:'Wind turbine blade recycling evidence project',
    dims:[{key:'power',label:'Power'},{key:'interest',label:'Interest'},{key:'appetite',label:'Evidence appetite'}],
    cats:[{key:'sector',label:'Sector'},{key:'stance',label:'Stance'}],
    items, versions, nextCode:17,
    log:[{at:'2026-06-02T09:00:00Z',kind:'accepted',who:'Scout',detail:'Composite recycling start-ups'},{at:'2026-06-02T09:00:00Z',kind:'dismissed',who:'Scout',detail:'Blade transport firms'},{at:'2026-09-15T09:00:00Z',kind:'accepted',who:'Red team',detail:'Ports missing'}]};
}

/* ---------- state ---------- */
let W = null, rev = 0, mode = 'loading', dirty = false, saving = false, dragging = false, aiLive = false;
let saveTimer = null, undoStack = [], aTab = 'scout', aBusy = null, aRes = {}, aInput = {}, photo = null, narrative = null, confirmKey = null;
const LOCALKEY = 'stakeholder-sandbox-workspace-v1', UIKEY = 'stakeholder-sandbox-ui-v1';
let UI = {tab:'map', sel:null, x:'interest', y:'power', color:'sector', group:'sector', size:'appetite', compare:'', sort:'code', dir:1, vA:'v0', vB:'now',
  label:{size:'large', sector:true, stance:true, blanks:4, poster:true}, highlight:null, hlNote:''};
try { Object.assign(UI, JSON.parse(localStorage.getItem(UIKEY) || '{}')); } catch (e) {}
UI.highlight = null;
const saveUI = () => { try { const {highlight, hlNote, ...rest} = UI; localStorage.setItem(UIKEY, JSON.stringify(rest)); } catch (e) {} };

const dimLabel = k => (W.dims.find(d => d.key === k) || {label:k}).label;
const catLabel = k => (W.cats.find(c => c.key === k) || {label:k}).label;
const byId = id => W.items.find(i => i.id === id);
const byCode = c => W.items.find(i => i.code === c);
const rank = (arr, v) => { const i = arr.indexOf(v); return i < 0 ? 99 : i; };
function catValues(key, items = W.items) {
  const arr = [...new Set(items.map(i => i[key] || 'Unassigned'))];
  return key === 'stance' ? arr.sort((a, b) => rank(STANCE_ORDER, a) - rank(STANCE_ORDER, b)) : arr.sort((a, b) => a.localeCompare(b));
}
function colorOf(key, val) {
  if (key === 'stance' && STANCE_COL[val]) return STANCE_COL[val];
  const vals = catValues(key); const i = vals.indexOf(val || 'Unassigned');
  return PALETTE[(i < 0 ? 0 : i) % PALETTE.length];
}
const nextCode = () => { W.nextCode = W.nextCode || (W.items.length + 1); let c; do { c = 'A' + (W.nextCode++); } while (byCode(c)); return c; };
function fixView() {
  W.dims = W.dims || []; W.cats = W.cats || []; W.items = W.items || []; W.versions = W.versions || []; W.log = W.log || [];
  const dk = W.dims.map(d => d.key), ck = W.cats.map(c => c.key);
  if (!dk.includes(UI.x)) UI.x = dk.includes('interest') ? 'interest' : dk[0];
  if (!dk.includes(UI.y) || UI.y === UI.x) UI.y = dk.find(k => k === 'power' && k !== UI.x) || dk.find(k => k !== UI.x) || dk[0];
  if (UI.size === undefined) UI.size = dk.includes('appetite') ? 'appetite' : '';
  if (UI.size && !dk.includes(UI.size)) UI.size = '';
  if (!ck.includes(UI.color)) UI.color = ck[0];
  if (!ck.includes(UI.group)) UI.group = ck[0];
  if (UI.sel && !byId(UI.sel)) UI.sel = null;
  if (UI.compare && !W.versions.find(v => v.id === UI.compare)) UI.compare = '';
  if (UI.vA !== 'now' && !W.versions.find(v => v.id === UI.vA)) UI.vA = W.versions[0] ? W.versions[0].id : 'now';
  if (UI.vB !== 'now' && !W.versions.find(v => v.id === UI.vB)) UI.vB = 'now';
}

/* ---------- sync ---------- */
function setSync() {
  const el = $('#sync'); if (!el) return;
  el.className = 'sync';
  if (mode === 'loading') { el.textContent = 'Connecting…'; return; }
  if (mode === 'local') { el.textContent = 'Saved in this browser only'; el.title = 'No shared database is connected, so changes stay on this device.'; return; }
  if (saving || dirty) { el.classList.add('busy'); el.textContent = 'Saving…'; return; }
  el.classList.add('live'); el.textContent = 'Live: everyone with the link sees changes'; el.title = '';
}
const isJSON = r => (r.headers.get('content-type') || '').includes('json');
async function boot() {
  try {
    const r = await fetch('/api/state', {cache:'no-store'});
    if (!r.ok || !isJSON(r)) throw new Error('no shared state');
    const j = await r.json(); rev = j.rev || 0; mode = 'shared';
    if (j.data) W = j.data; else { W = seed(); fixView(); await saveNow(); }
  } catch (e) {
    mode = 'local';
    try { W = JSON.parse(localStorage.getItem(LOCALKEY) || 'null'); } catch (err) { W = null; }
    if (!W) W = seed();
  }
  if (W.sample && (W.seedVersion || 1) < SEED_VERSION) { W = seed(); fixView(); await saveNow(); }
  fixView();
  const td = $('#today'); if (td) td.textContent = new Date().toLocaleDateString('en-GB', {day:'numeric', month:'long', year:'numeric'});
  try { const r = await fetch('/api/ai', {cache:'no-store'}); if (r.ok && isJSON(r)) aiLive = !!(await r.json()).enabled; } catch (e) {}
  render();
  setInterval(poll, 5000);
}
function scheduleSave(delay = 600) { dirty = true; setSync(); clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, delay); }
async function saveNow() {
  if (mode === 'local') { try { localStorage.setItem(LOCALKEY, JSON.stringify(W)); } catch (e) { toast('This browser would not save the map.'); } dirty = false; setSync(); return; }
  if (saving) { dirty = true; return; }
  saving = true; dirty = false; setSync();
  let retry = false;
  try {
    const r = await fetch('/api/state', {method:'PUT', headers:{'content-type':'application/json'}, body:JSON.stringify({baseRev:rev, data:W})});
    const j = isJSON(r) ? await r.json() : {};
    if (r.status === 409) { rev = j.rev; if (j.data) { W = j.data; fixView(); render(); } toast('Someone else changed the map at the same moment. You now see the latest version, so redo your last change.'); }
    else if (!r.ok) throw new Error(j.error || r.status);
    else rev = j.rev;
  } catch (e) { dirty = true; retry = true; toast("Couldn't reach the shared map. Retrying in a few seconds."); }
  finally { saving = false; setSync(); if (dirty) scheduleSave(retry ? 5000 : 300); }
}
async function poll() {
  if (mode !== 'shared' || dirty || saving || dragging || document.hidden) return;
  const a = document.activeElement; if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.closest('#panel,#modal,#drawer')) return;
  try {
    const r = await fetch('/api/state?rev=' + rev, {cache:'no-store'});
    if (!r.ok || !isJSON(r)) return;
    const j = await r.json();
    if (j.unchanged || j.rev === rev || dirty || saving || dragging) return;
    rev = j.rev; if (j.data) { W = j.data; fixView(); render(); toast('Map updated by someone else.'); }
  } catch (e) {}
}
function commit(fn, msg) {
  undoStack.push(JSON.stringify(W)); if (undoStack.length > 40) undoStack.shift();
  fn(W); fixView(); scheduleSave(); render(); if (msg) toast(msg);
}
function logAI(kind, who, detail) { W.log.push({at:nowISO(), kind, who, detail:String(detail).slice(0, 120)}); if (W.log.length > 400) W.log.splice(0, W.log.length - 400); }
let toastT = null;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 3800); }

/* ---------- render ---------- */
function render() {
  if (!W) return;
  $('#proj').textContent = W.project || 'Stakeholder map';
  $('#samplenote').hidden = !W.sample;
  setSync();
  $$('#tabs [data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === UI.tab)));
  $('#main').classList.toggle('wide', ['versions','workshop'].includes(UI.tab));
  if (UI.tab !== 'map') $('#view').dataset.kind = UI.tab;
  ({map:renderMap, groups:renderGroups, list:renderList, versions:renderVersions, workshop:renderWorkshop}[UI.tab] || renderMap)();
  renderPanel();
  if (!$('#drawer').hidden) renderDrawer();
  saveUI();
}
const opt = (v, l, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`;
const dimOpts = cur => W.dims.map(d => opt(d.key, d.label, cur)).join('');
const catOpts = cur => W.cats.map(c => opt(c.key, c.label, cur)).join('');

/* map */
const boardRO = new ResizeObserver(() => layoutPills());
function quadNames() {
  if (UI.x === 'interest' && UI.y === 'power') return {tl:'Keep satisfied', tr:'Manage closely', bl:'Monitor', br:'Keep informed'};
  const xl = dimLabel(UI.x).toLowerCase(), yl = dimLabel(UI.y).toLowerCase();
  return {tl:`High ${yl}, low ${xl}`, tr:`High ${yl} and ${xl}`, bl:'Low on both', br:`High ${xl}, low ${yl}`};
}
const quadOf = it => (it[UI.y] >= 50 ? (it[UI.x] >= 50 ? 'tr' : 'tl') : (it[UI.x] >= 50 ? 'br' : 'bl'));
function renderMap() {
  const v = $('#view');
  if (v.dataset.kind !== 'map' || !$('#board', v)) {
    v.dataset.kind = 'map';
    v.innerHTML = `<div class="mapbar">
      <div class="ctl" data-tip="Choose what the horizontal axis measures."><label for="m-x">Across</label><select id="m-x"></select></div>
      <div class="ctl" data-tip="Choose what the vertical axis measures."><label for="m-y">Up</label><select id="m-y"></select></div>
      <div class="ctl" data-tip="Colour the sticky notes by sector, stance or any other category."><label for="m-c">Colour by</label><select id="m-c"></select></div>
      <div class="ctl" data-tip="Show where each stakeholder sat in an earlier version, with a line to where they are now."><label for="m-v">Compare with</label><select id="m-v"></select></div>
      <div class="ctl" data-tip="Make sticky notes bigger or smaller by a third dimension, or keep them all the same."><label for="m-s">Size</label><select id="m-s"></select></div>
      <button type="button" class="tb" id="m-dim" data-tip="Create a new score (e.g. support, urgency) or category (e.g. region) to map and colour by.">Add a dimension</button></div>
      <div class="hlbar" id="hlbar" hidden></div>
      <div class="qrow"><span id="q-tl"></span><span id="q-tr"></span></div>
      <div class="mapbox"><div class="yl" id="m-yl"></div><div class="board" id="board"><svg id="lines" aria-hidden="true"></svg><div id="ghosts" aria-hidden="true"></div><div id="pills" role="list"></div></div></div>
      <div class="qrow bot"><span id="q-bl"></span><span id="m-xl"></span><span id="q-br"></span></div>
      <div class="legend" id="legend"></div>`;
    boardRO.observe($('#board'));
  }
  $('#m-x').innerHTML = dimOpts(UI.x); $('#m-y').innerHTML = dimOpts(UI.y); $('#m-c').innerHTML = catOpts(UI.color); $('#m-s').innerHTML = opt('', 'Same for all', UI.size) + dimOpts(UI.size);
  $('#m-v').innerHTML = opt('', 'Nothing', UI.compare) + W.versions.map(x => opt(x.id, `${x.label} (${fmtDate(x.at)})`, UI.compare)).join('');
  $('#m-yl').textContent = dimLabel(UI.y) + ' →'; $('#m-xl').textContent = dimLabel(UI.x) + ' →';
  const qn = quadNames(), cnt = {tl:0, tr:0, bl:0, br:0}; W.items.forEach(i => cnt[quadOf(i)]++);
  for (const k in qn) $('#q-' + k).innerHTML = `${esc(qn[k])}<b>${cnt[k]}</b>`;
  const hb = $('#hlbar');
  if (UI.highlight) { hb.hidden = false; hb.innerHTML = `<span>${esc(UI.hlNote)}</span><button type="button" class="btn small" id="hl-clear" data-tip="Stop highlighting and show every stakeholder again.">Show everyone</button>`; } else hb.hidden = true;
  const pills = $('#pills'), have = new Map([...pills.children].map(el => [el.dataset.id, el]));
  const base = UI.compare ? W.versions.find(x => x.id === UI.compare) : null;
  W.items.forEach(it => {
    let el = have.get(it.id);
    if (!el) { el = document.createElement('div'); el.className = 'pill'; el.dataset.id = it.id; el.tabIndex = 0; el.setAttribute('role', 'listitem'); el.innerHTML = '<span class="b"></span><span class="t"></span>'; pills.appendChild(el); }
    have.delete(it.id);
    const c = colorOf(UI.color, it[UI.color]);
    el.lastChild.textContent = it.name; el.firstChild.style.setProperty('--c', c); el.firstChild.style.setProperty('--r', tilt(it.id) + 'deg');
    el.classList.toggle('low', it.confidence === 'low');
    el.classList.toggle('sel', it.id === UI.sel);
    el.classList.toggle('dim', !!UI.highlight && !UI.highlight.includes(it.code));
    el.classList.toggle('new', !!base && !base.items.find(b => b.id === it.id));
    el.setAttribute('aria-label', `${it.name}, ${catLabel(UI.color)} ${it[UI.color] || 'unassigned'}, ${dimLabel(UI.x)} ${it[UI.x]}, ${dimLabel(UI.y)} ${it[UI.y]}. Arrow keys move it.`);
  });
  have.forEach(el => el.remove());
  $('#ghosts').innerHTML = base ? base.items.filter(b => byId(b.id)).map(b => `<span class="ghost${b.id === UI.sel ? ' on' : ''}" data-g="${esc(b.id)}"></span>`).join('') : '';
  const vals = catValues(UI.color);
  $('#legend').innerHTML = vals.map(val => `<span class="lg"><i style="background:${colorOf(UI.color, val)}"></i>${esc(val)}</span>`).join('') +
    `<span class="lg"><i class="dash"></i>Low confidence</span>` + (base ? `<span class="lg"><i class="hollow"></i>Position at “${esc(base.label)}”</span>` : '') + (UI.size ? `<span class="lg">Note size: ${esc(dimLabel(UI.size).toLowerCase())}</span>` : '') + `<span class="lg" id="hidnote" hidden>Some labels are hidden so they don't overlap: tap a sticky note to see who it is</span>`;
  layoutPills();
}
const diam = it => UI.size ? Math.round(12 + (Number(it[UI.size]) || 0) / 100 * 26) : 18;
function layoutPills() {
  const board = $('#board'); if (!board || UI.tab !== 'map') return;
  const Wd = board.clientWidth, H = board.clientHeight; if (!Wd) return;
  const pad = 22;
  const anchor = (x, y) => ({x:pad + (x ?? 50) / 100 * (Wd - 2 * pad), y:pad + (1 - (y ?? 50) / 100) * (H - 2 * pad)});
  const els = [...$('#pills').children].map(el => ({el, it:byId(el.dataset.id)})).filter(o => o.it);
  const boxes = [];
  els.forEach(o => {
    o.p = anchor(o.it[UI.x], o.it[UI.y]); o.r = diam(o.it) / 2;
    o.el.style.left = o.p.x + 'px'; o.el.style.top = o.p.y + 'px';
    o.el.firstChild.style.width = o.el.firstChild.style.height = (o.r * 2) + 'px';
    boxes.push({x1:o.p.x - o.r - 3, y1:o.p.y - o.r - 3, x2:o.p.x + o.r + 3, y2:o.p.y + o.r + 3});
  });
  const ov = (a, b) => Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)) * Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  let hidden = 0;
  const order = [...els].sort((a, b) => (b.it.id === UI.sel) - (a.it.id === UI.sel) || a.p.y - b.p.y || a.p.x - b.p.x);
  for (const o of order) {
    const t = o.el.lastChild, w = t.offsetWidth, h = t.offsetHeight, r = o.r, g = 6;
    const cands = [[r + g, -h / 2, 'left'], [-r - g - w, -h / 2, 'right'], [r + 2, -r - h + 2, 'left'], [r + 2, r - 2, 'left'], [-r - 2 - w, -r - h + 2, 'right'], [-r - 2 - w, r - 2, 'right'], [-w / 2, -r - 3 - h, 'center'], [-w / 2, r + 3, 'center']];
    let best = null, bestS = Infinity;
    for (const [dx, dy, al] of cands) {
      const bx = {x1:o.p.x + dx - 2, y1:o.p.y + dy - 1, x2:o.p.x + dx + w + 2, y2:o.p.y + dy + h + 1};
      let sc = (bx.x1 < 2 || bx.y1 < 2 || bx.x2 > Wd - 2 || bx.y2 > H - 2) ? 1e7 : 0;
      for (const q of boxes) sc += ov(bx, q);
      if (sc < bestS) { bestS = sc; best = [dx, dy, bx, al]; if (sc === 0) break; }
    }
    t.style.transform = `translate(${best[0]}px,${best[1]}px)`; t.style.textAlign = best[3];
    const hide = bestS > (Wd < 560 ? 0.02 : 0.12) * w * h && o.it.id !== UI.sel;
    t.style.visibility = hide ? 'hidden' : ''; if (hide) hidden++; else boxes.push(best[2]);
  }
  const hn = $('#hidnote'); if (hn) hn.hidden = !hidden;
  const base = UI.compare ? W.versions.find(x => x.id === UI.compare) : null;
  let svg = '';
  if (base) els.forEach(o => {
    const b = base.items.find(v => v.id === o.it.id); if (!b) return;
    const gp = anchor(b[UI.x], b[UI.y]), ge = $(`#ghosts [data-g="${CSS.escape(o.it.id)}"]`);
    if (ge) { ge.style.left = gp.x + 'px'; ge.style.top = gp.y + 'px'; }
    if (Math.hypot(gp.x - o.p.x, gp.y - o.p.y) > o.r + 8) svg += `<line x1="${gp.x}" y1="${gp.y}" x2="${o.p.x}" y2="${o.p.y}" class="${o.it.id === UI.sel ? 'on' : ''}"/>`;
  });
  const s = $('#lines'); s.setAttribute('viewBox', `0 0 ${Wd} ${H}`); s.innerHTML = svg;
}

/* groups */
function renderGroups() {
  const v = $('#view'); v.dataset.kind = 'groups';
  const g = UI.group, vals = catValues(g), sk = UI.y;
  v.innerHTML = `<div class="mapbar">
    <div class="ctl" data-tip="Which category makes the columns."><label for="g-by">Group by</label><select id="g-by">${catOpts(g)}</select></div>
    <div class="ctl" data-tip="Order each column by this score, highest first."><label for="g-sort">Sort by</label><select id="g-sort">${dimOpts(sk)}</select></div>
    <div class="ctl" data-tip="Colour the dots by any category."><label for="g-c">Colour by</label><select id="g-c">${catOpts(UI.color)}</select></div></div>
    <div class="cols" id="cols">${vals.map(val => {
      const items = W.items.filter(i => (i[g] || 'Unassigned') === val).sort((a, b) => b[sk] - a[sk]);
      return `<section class="col" data-val="${esc(val)}"><h3><span class="dot" style="background:${colorOf(g, val)}"></span>${esc(val)}<b>${items.length}</b></h3>
        <div class="colbody">${items.map(i => { const c = colorOf(UI.color, i[UI.color]); return `<div class="gpill${i.confidence === 'low' ? ' low' : ''}${i.id === UI.sel ? ' sel' : ''}" tabindex="0" data-id="${esc(i.id)}" style="--c:${c};--r:${tilt(i.id)}deg"><span class="gn">${esc(i.name)}</span><span class="gv">${i[sk]}</span></div>`; }).join('')}</div></section>`;
    }).join('')}</div>
    <p class="hint">Drag a stakeholder into another column to reclassify it. The number is its ${esc(dimLabel(sk).toLowerCase())} score.</p>`;
}

/* list */
function renderList() {
  const v = $('#view'); v.dataset.kind = 'list';
  const cols = [['code','Code'],['name','Name'],...W.cats.map(c => [c.key, c.label]),...W.dims.map(d => [d.key, d.label]),['confidence','Confidence'],['notes','Notes']];
  const isNum = k => W.dims.some(d => d.key === k);
  const rows = [...W.items].sort((a, b) => {
    const k = UI.sort; const av = a[k] ?? '', bv = b[k] ?? '';
    if (k === 'code') return (parseInt(String(av).slice(1)) - parseInt(String(bv).slice(1))) * UI.dir;
    return (isNum(k) ? av - bv : String(av).localeCompare(String(bv))) * UI.dir;
  });
  v.innerHTML = `<div class="tablewrap"><table class="stack"><thead><tr>${cols.map(([k, l]) => `<th${isNum(k) ? ' style="text-align:right"' : ''}><button type="button" data-sort="${esc(k)}">${esc(l)}${UI.sort === k ? (UI.dir > 0 ? ' ↑' : ' ↓') : ''}</button></th>`).join('')}</tr></thead>
    <tbody>${rows.map(i => `<tr data-id="${esc(i.id)}" class="${i.id === UI.sel ? 'sel' : ''}" tabindex="0">${cols.map(([k, l]) => {
      if (isNum(k)) return `<td class="num" data-l="${esc(l)}">${i[k]}</td>`;
      if (k === 'confidence') return `<td data-l="${esc(l)}">${CONF[i.confidence] || ''}</td>`;
      if (k === 'notes') return `<td class="notes" data-l="${esc(l)}">${esc((i.notes || '').slice(0, 90))}${(i.notes || '').length > 90 ? '…' : ''}</td>`;
      if (W.cats.some(c => c.key === k)) return `<td data-l="${esc(l)}"><span class="chip"><span class="dot" style="background:${colorOf(k, i[k])}"></span>${esc(i[k] || 'Unassigned')}</span></td>`;
      return `<td data-l="${esc(l)}">${esc(i[k])}</td>`;
    }).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="hint">${plural(W.items.length, 'stakeholder')}. Click a row to edit it; click a heading to sort.</p>`;
}

/* panel */
function renderPanel() {
  const p = $('#panel'); if (['versions','workshop'].includes(UI.tab)) { p.innerHTML = ''; return; }
  const it = UI.sel && byId(UI.sel);
  if (!it) {
    const last = W.versions[W.versions.length - 1];
    const cnt = {tl:0, tr:0, bl:0, br:0}; W.items.forEach(i => cnt[quadOf(i)]++); const qn = quadNames();
    p.innerHTML = `<h2>${plural(W.items.length, 'stakeholder')}</h2>
      <p class="mute" style="margin:0">Click one on the map to edit it, or drag it to move it.</p>
      <div class="stats">${['tr','tl','br','bl'].map(k => `<div class="stat"><b>${cnt[k]}</b><span>${esc(qn[k])}</span></div>`).join('')}</div>
      <p style="margin:0">${last ? `Last saved version: <b>${esc(last.label)}</b>, ${fmtDate(last.at)}.` : 'No versions saved yet.'}</p>
      <button type="button" class="btn pri" data-act="add" data-tip="Add someone new in the middle of the map, then name them and drag them into place.">Add stakeholder</button>`;
    return;
  }
  const q = quadOf(it), qn = quadNames();
  const advice = (UI.x === 'interest' && UI.y === 'power') ? {tr:'1:1 briefings, a role in co-designing the engagement plan, early sight of findings.', tl:'Short evidence summaries timed to their decision points. Don\'t overload them.', br:'Newsletters and roundtable invitations. Likely allies to help amplify the work.', bl:'Light-touch updates; watch for a change in remit or interest.'}[q] : `Sits at ${dimLabel(UI.x).toLowerCase()} ${it[UI.x]}, ${dimLabel(UI.y).toLowerCase()} ${it[UI.y]}.`;
  p.innerHTML = `<p class="meta">${esc(it.code)} · on the map since ${fmtDate(it.addedAt)}</p>
    <label for="ed-name" class="sr" hidden>Name</label><input id="ed-name" class="namein" value="${esc(it.name)}" aria-label="Name">
    ${W.cats.map(c => `<div class="field"><label for="ed-c-${esc(c.key)}">${esc(c.label)}</label><input id="ed-c-${esc(c.key)}" data-cat="${esc(c.key)}" list="dl-${esc(c.key)}" value="${esc(it[c.key] || '')}"><datalist id="dl-${esc(c.key)}">${catValues(c.key).map(v => `<option value="${esc(v)}">`).join('')}</datalist></div>`).join('')}
    ${W.dims.map(d => `<div class="field"><div class="rangehead"><label for="ed-d-${esc(d.key)}">${esc(d.label)}</label><output id="o-${esc(d.key)}">${it[d.key]}</output></div><input type="range" min="0" max="100" id="ed-d-${esc(d.key)}" data-dim="${esc(d.key)}" value="${it[d.key]}"></div>`).join('')}
    <div class="field" data-tip="How sure is the team about this placement? Low-confidence sticky notes get a dashed outline, and the Versions tab checks whether those were the ones that moved."><span style="font-size:14px;font-weight:600">How sure are we?</span><div class="seg" role="group" aria-label="Confidence">${Object.entries(CONF).map(([k, l]) => `<button type="button" data-conf="${k}" aria-pressed="${it.confidence === k}">${l}</button>`).join('')}</div></div>
    <div class="quad"><b>${esc(qn[q])}</b>${esc(advice)}</div>
    <div class="field"><label for="ed-notes">Notes and evidence</label><textarea id="ed-notes" rows="4" placeholder="What is this placement based on?">${esc(it.notes || '')}</textarea></div>
    <button type="button" class="btn del" data-act="delete" data-tip="Take this stakeholder off the map. Undo brings them back.">${confirmKey === 'del:' + it.id ? 'Click again to remove' : 'Remove from map'}</button>
    <button type="button" class="btn quiet" data-act="deselect" data-tip="Close the editor and go back to the overview.">Done</button>`;
}

/* versions */
function resolveV(id) { if (id === 'now') return {id:'now', label:'Now', at:nowISO(), items:W.items}; return W.versions.find(v => v.id === id) || {id:'now', label:'Now', at:nowISO(), items:W.items}; }
function analyse(A, B) {
  const mA = new Map(A.items.map(i => [i.id, i])), mB = new Map(B.items.map(i => [i.id, i]));
  const added = B.items.filter(i => !mA.has(i.id)), removed = A.items.filter(i => !mB.has(i.id));
  const common = B.items.filter(i => mA.has(i.id));
  const moves = common.map(i => { const a = mA.get(i.id); const dx = (i[UI.x] ?? 0) - (a[UI.x] ?? 0), dy = (i[UI.y] ?? 0) - (a[UI.y] ?? 0); return {i, a, dx, dy, d:Math.hypot(dx, dy)}; }).sort((p, q) => q.d - p.d);
  const stance = W.cats.some(c => c.key === 'stance') ? common.filter(i => (mA.get(i.id).stance || '') !== (i.stance || '')).map(i => ({i, from:mA.get(i.id).stance, to:i.stance, conf:mA.get(i.id).confidence})) : [];
  const avg = arr => arr.length ? arr.reduce((s, m) => s + m.d, 0) / arr.length : 0;
  const lowMv = avg(moves.filter(m => m.a.confidence === 'low')), highMv = avg(moves.filter(m => m.a.confidence === 'high'));
  const firstSeen = i => { const v = W.versions.find(v => v.items.some(x => x.id === i.id)); return v ? v.label : 'after the last saved version'; };
  const secKey = W.cats.some(c => c.key === 'sector') ? 'sector' : W.cats[0] && W.cats[0].key;
  const newSectors = secKey ? catValues(secKey, B.items).filter(s => !catValues(secKey, A.items).includes(s)) : [];
  const pKey = W.dims.some(d => d.key === 'power') ? 'power' : UI.y;
  const thin = B.items.filter(i => i[pKey] >= 65 && !(i.notes || '').trim());
  const acc = W.log.filter(l => l.kind === 'accepted').length, dis = W.log.filter(l => l.kind === 'dismissed').length;
  const ins = [];
  if (added.length) ins.push([`${added.length} of ${B.items.length} stakeholders weren't on the map at “${A.label}”`, `${added.slice(0, 3).map(i => `${i.name} (${firstSeen(i)})`).join(', ')}${added.length > 3 ? ' and others' : ''}. A wider scouting pass before the first map, such as running Scout and checking every sector, would surface these earlier.`]);
  if (newSectors.length) ins.push([`Whole ${catLabel(secKey).toLowerCase()} groups were missing at the start`, `${newSectors.join(', ')}. A simple checklist of groups at kick-off would catch this.`]);
  if (stance.length) { const lowShare = stance.filter(s => s.conf === 'low').length / stance.length; ins.push([`${plural(stance.length, 'stance assumption')} changed`, lowShare >= .5 ? 'Most were flagged low confidence at the time, so the flags worked. Following those up early would have saved a surprise.' : 'These were marked medium or high confidence. Worth asking what evidence those placements rested on.']); }
  if (moves.length && (lowMv || highMv)) ins.push(['How well confidence predicted change', `Low-confidence placements moved ${Math.round(lowMv)} points on average, high-confidence ones ${Math.round(highMv)}.`]);
  if (thin.length) ins.push([`${plural(thin.length, 'high-power stakeholder')} with no notes or evidence`, `${thin.slice(0, 4).map(i => i.name).join(', ')}. Placements nobody can explain are the ones most likely to be wrong.`]);
  if (acc + dis) ins.push(['Assistant suggestions', `${acc} accepted, ${dis} dismissed over the project so far.`]);
  return {added, removed, moves, stance, avgMove:avg(moves), ins, firstSeen};
}
function renderVersions() {
  const v = $('#view'); v.dataset.kind = 'versions';
  const A = resolveV(UI.vA), B = resolveV(UI.vB), an = analyse(A, B);
  const all = [...W.versions, {id:'now', label:'Now', at:nowISO(), items:W.items}];
  const maxN = Math.max(...all.map(x => x.items.length), 1);
  const head = an.added.length || an.stance.length || an.moves.some(m => m.d >= 8)
    ? `Since “${esc(A.label)}”, ${plural(an.added.length, 'stakeholder')} joined the map and ${plural(an.stance.length, 'stance')} changed`
    : `No real change between “${esc(A.label)}” and “${esc(B.label)}”`;
  v.innerHTML = `<div class="vtop"><h2 class="sw">${head}</h2><button type="button" class="btn pri" data-act="version" data-tip="Take a dated snapshot of the map as it is now.">Save the map as a new version</button></div>
    <div class="timeline" role="group" aria-label="Versions">${all.map((x, k) => { const d = 34 + 38 * (x.items.length / maxN); const c = PALETTE[k % PALETTE.length];
      return `<button type="button" class="tv${x.id === UI.vA ? ' a' : ''}${x.id === UI.vB ? ' b' : ''}" data-va="${esc(x.id)}" aria-label="Compare from ${esc(x.label)}" data-tip="Compare from this version to the one in the To box."><span class="bw"><span class="bub" style="width:${d}px;height:${d}px;background:${c};--c:${c}"><i>${x.items.length}</i></span></span><b>${esc(x.label)}</b><small>${x.id === 'now' ? 'current map' : fmtDate(x.at)}</small></button>`; }).join('')}</div>
    <div class="vsel"><div class="ctl"><label for="v-a">From</label><select id="v-a">${all.map(x => opt(x.id, x.label, UI.vA)).join('')}</select></div>
      <div class="ctl"><label for="v-b">To</label><select id="v-b">${all.map(x => opt(x.id, x.label, UI.vB)).join('')}</select></div>
      <span class="mute" style="font-size:14px">Note size shows how many stakeholders were mapped. Click one to compare from it.</span></div>
    <div class="figs"><div class="fig"><b>${A.items.length} → ${B.items.length}</b><span>stakeholders mapped</span></div>
      <div class="fig"><b>${an.added.length}</b><span>added</span></div><div class="fig"><b>${an.stance.length}</b><span>stance changes</span></div>
      <div class="fig"><b>${Math.round(an.avgMove)}</b><span>average move (points)</span></div></div>
    <div class="vgrid">
      <section class="card"><h3>What this says about the mapping process</h3>${an.ins.length ? `<ul class="ins">${an.ins.map(([t, d]) => `<li class="insight"><b>${esc(t)}</b><p>${esc(d)}</p></li>`).join('')}</ul>` : '<p class="mute">Nothing stands out between these two versions.</p>'}
        <button type="button" class="btn" data-act="narrative" style="margin-top:12px" data-tip="Turn this analysis into a short paragraph for a report or a team update.">${aBusy === 'narrative' ? '<span class="spin"></span>Writing…' : 'Write it up as a paragraph'}</button>
        ${narrative ? `<p class="narr">${narrative.example ? '<span class="tag ex">Written from the figures, not by Claude</span> ' : '<span class="tag">Claude</span> '}${esc(narrative.text)}</p>` : ''}</section>
      <section class="card"><h3>Biggest moves on ${esc(dimLabel(UI.y).toLowerCase())} and ${esc(dimLabel(UI.x).toLowerCase())}</h3>${an.moves.filter(m => m.d >= 3).length ? `<ul>${an.moves.filter(m => m.d >= 3).slice(0, 6).map(m => `<li class="mv"><span>${esc(m.i.name)}</span><span class="arrow">${dimLabel(UI.y)} ${m.a[UI.y]}→${m.i[UI.y]} · ${dimLabel(UI.x)} ${m.a[UI.x]}→${m.i[UI.x]}</span></li>`).join('')}</ul>` : '<p class="mute">No stakeholder moved.</p>'}</section>
      <section class="card"><h3>Added</h3>${an.added.length ? `<ul>${an.added.map(i => `<li class="mv"><span>${esc(i.name)}</span><small>first appears: ${esc(an.firstSeen(i))}</small></li>`).join('')}</ul>` : '<p class="mute">Nobody new.</p>'}${an.removed.length ? `<p class="mute" style="margin-top:10px">Removed: ${an.removed.map(i => esc(i.name)).join(', ')}</p>` : ''}</section>
      <section class="card"><h3>Stance changes</h3>${an.stance.length ? `<ul>${an.stance.map(s => `<li class="mv"><span>${esc(s.i.name)}</span><span class="arrow">${esc(s.from || '?')} → ${esc(s.to || '?')}</span><small>confidence at the time: ${CONF[s.conf] || 'not set'}</small></li>`).join('')}</ul>` : '<p class="mute">No stance changed.</p>'}</section>
    </div>
    <div class="vacts">${UI.vA !== 'now' ? `<button type="button" class="btn" data-act="showcompare" data-tip="Open the map with lines from where each stakeholder was to where they are now.">Show these moves on the map</button><button type="button" class="btn quiet" data-act="restore" data-tip="Put the map back the way it was in this version. The current map is saved as a version first, so nothing is lost.">${confirmKey === 'restore' ? 'Click again to restore' : `Restore “${esc(A.label)}”`}</button>` : ''}</div>`;
}

/* workshop */
function labelHTML(it) {
  const c = colorOf(UI.color, it[UI.color]); const sub = [UI.label.sector && W.cats[0] ? it[W.cats[0].key] : '', UI.label.stance && it.stance ? it.stance : ''].filter(Boolean).join(' · ');
  return `<div class="lbl"><div class="li"><div class="cd" style="background:${c};color:${textOn(c)}">${esc(it.code)}</div><div><div class="nm">${esc(it.name)}</div>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div></div></div>`;
}
const blankHTML = () => `<div class="lbl"><div class="li"><div class="cd" style="background:#eef0ff;color:#0000ff">+</div><div><div class="sub">New stakeholder</div><div class="blank"></div><div class="blank"></div></div></div></div>`;
function sheetHTML() { return `<div class="sheet ${UI.label.size}">${W.items.map(labelHTML).join('')}${Array.from({length:UI.label.blanks}, blankHTML).join('')}</div>`; }
function posterHTML() {
  const qn = quadNames();
  return `<div class="poster"><div class="pq" style="left:0;top:0">${esc(qn.tl)}</div><div class="pq tr" style="left:50%;top:0">${esc(qn.tr)}</div><div class="pq" style="left:0;top:50%">${esc(qn.bl)}</div><div class="pq" style="left:50%;top:50%">${esc(qn.br)}</div>
    <div class="cl" style="left:50%;top:0;width:1px;height:100%"></div><div class="cl" style="left:0;top:50%;height:1px;width:100%"></div>
    <div class="ax" style="left:20mm;bottom:4mm">${esc(dimLabel(UI.x))} →</div><div class="ax" style="left:11mm;bottom:20mm;transform:rotate(-90deg);transform-origin:left bottom">${esc(dimLabel(UI.y))} →</div><div class="ax" style="right:14mm;top:5mm;font-size:10pt;color:#55586b;font-weight:600">Photograph straight on with all four corner markers in view</div>
    ${['TL','TR','BL','BR'].map((m, k) => `<div class="mk" style="${k % 2 ? 'right' : 'left'}:-7mm;${k < 2 ? 'top' : 'bottom'}:-7mm">${m}</div>`).join('')}</div>`;
}
function renderWorkshop() {
  const v = $('#view'); v.dataset.kind = 'workshop';
  const L = UI.label;
  const props = photo && photo.res ? photo.res : null;
  v.innerHTML = `<div class="wgrid">
    <section><h2 class="sw">Print labels for the wall</h2><p class="mute" style="margin:0">Each stakeholder becomes a card people can move around a printed ${esc(dimLabel(UI.y).toLowerCase())}–${esc(dimLabel(UI.x).toLowerCase())} poster. Codes on the cards let the photo step read them back in.</p>
      <div class="opts">
        <div class="ctl" style="max-width:none" data-tip="Large cards are easier to read across a room; small ones fit more on a page."><label for="w-size">Card size</label><select id="w-size">${opt('large', 'Large: 8 per A4 page', L.size)}${opt('small', 'Small: 21 per A4 page', L.size)}</select></div>
        <div class="ctl" style="max-width:none" data-tip="Empty cards people can fill in when they think of someone missing."><label for="w-blank">Blank cards for new names</label><select id="w-blank">${[0,2,4,6,8].map(n => opt(String(n), String(n), String(L.blanks))).join('')}</select></div>
        <label class="check"><input type="checkbox" id="w-sector"${L.sector ? ' checked' : ''}>Show ${esc((W.cats[0] || {label:'group'}).label.toLowerCase())}</label>
        <label class="check"><input type="checkbox" id="w-stance"${L.stance ? ' checked' : ''}>Show stance</label>
        <label class="check"><input type="checkbox" id="w-poster"${L.poster ? ' checked' : ''}>Add an A4 wall poster with photo markers</label>
      </div>
      <button type="button" class="btn pri" data-act="print" data-tip="Print the cards (and the poster) to cut out and move around in the room.">Print ${plural(W.items.length + L.blanks, 'card')}${L.poster ? ' and the poster' : ''}</button>
      <p class="hint">Cards are coloured by ${esc(catLabel(UI.color).toLowerCase())}, the same as the map. Preview of the first page:</p>
      <div class="prev">${sheetHTML()}</div></section>
    <section><h2 class="sw">Bring the wall back in</h2><p class="mute" style="margin:0">After the session, photograph the poster straight on with all four corner markers in view. Claude reads where each card ended up and proposes the moves; you choose which to keep.</p>
      <div class="drop" data-tip="Upload a photo of the wall poster after the session. Claude reads where each card ended up and proposes the moves."><label for="w-photo">Photo of the wall</label><input type="file" id="w-photo" accept="image/*">${photo && photo.busy ? '<p><span class="spin"></span>Reading the photo…</p>' : ''}</div>
      ${props ? `<p>${photo.example ? '<span class="tag ex">Example output</span> ' : ''}${plural(props.length, 'card')} read${photo.note ? `. ${esc(photo.note)}` : ''}</p>
        <div>${props.map((p, k) => `<label class="prop"><input type="checkbox" data-prop="${k}"${p.on ? ' checked' : ''}><span><b>${esc(p.name)}</b><br><span class="mute" style="font-size:14px">${esc(dimLabel(UI.y))} ${p.fy}→${p.ty} · ${esc(dimLabel(UI.x))} ${p.fx}→${p.tx}</span></span><span class="arrow">${p.d} pts</span></label>`).join('')}</div>
        <button type="button" class="btn pri" data-act="applyphoto" data-tip="Move the ticked stakeholders and save the result as a new version.">Apply ticked moves and save as a version</button>` : ''}
      ${aiLive ? '' : '<p class="hint">Claude isn\'t connected on this copy, so the photo step shows an example of what comes back.</p>'}</section></div>`;
}

/* ---------- assistants ---------- */
const AS = {
  scout:{name:'Scout', blurb:'Finds organisations and roles missing from the map.', input:'text', label:'Anything to focus on? (optional)', ph:'e.g. offshore wind, skills and jobs'},
  selector:{name:'Selector', blurb:'Picks who to invite to a specific engagement, and says why.', input:'text', label:'What is the engagement?', ph:'e.g. a roundtable on building UK blade recycling capacity', req:true},
  enhancer:{name:'Enhancer', blurb:'Fills gaps on thin or low-confidence entries. Changes come back as suggestions.', input:'none'},
  scraper:{name:'Scraper', blurb:'Pulls stakeholders out of a newsletter, article or consultation list you paste in.', input:'area', label:'Paste text', ph:'Paste a newsletter, article or list of consultation respondents', req:true},
  updater:{name:'Updater', blurb:'Proposes moves on the map from new information, like a reshuffle or a meeting note.', input:'area', label:"What's changed?", ph:'e.g. A landfill ban on composite blades is announced; the trade association has a new chief executive keen on recycling pilots', req:true},
  redteam:{name:'Red team', blurb:'Challenges the map: blind spots, wishful stances, placements with no evidence.', input:'none'}
};
const EXAMPLES = {
  scout:{suggestions:[
    {name:'Wind farm owners and operators', cats:{sector:'Industry', stance:'Neutral'}, dims:{power:72, interest:55, appetite:45}, why:'They decide when blades come down and who handles them, and none are on the map.', confidence:'med'},
    {name:'Waste and resources trade body', cats:{sector:'Industry', stance:'Unknown'}, dims:{power:45, interest:65, appetite:50}, why:'Its members handle most composite waste in the UK today.', confidence:'low'},
    {name:'Skills and apprenticeship bodies', cats:{sector:'Government', stance:'Unknown'}, dims:{power:40, interest:35, appetite:55}, why:'Jobs in new recycling plants depend on a training pipeline.', confidence:'low'}]},
  selector:{invite:[
    {code:'A1', why:'Owns the industrial strategy and needs the evidence first-hand.'},{code:'A9', why:'Can show what the technology does today and what it needs to scale.'},
    {code:'A10', why:'A likely buyer of recycled material. Without buyers the plants don\'t stack up.'},{code:'A16', why:'Ports\' space and handling concerns need to be heard directly.'},
    {code:'A12', why:'Local jobs and landfill worries came up late; bring them in early this time.'}], note:'Left out Treasury: low interest in technical detail, better reached with a short cost note.'},
  enhancer:{updates:[
    {code:'A4', field:'notes', value:'Licenses offshore decommissioning, so it shapes when and how blades come ashore.', why:'The entry has no notes despite a high power score.'},
    {code:'A8', field:'appetite', value:55, why:'Large manufacturers usually publish lifecycle studies that cite research.'},
    {code:'A3', field:'confidence', value:'med', why:'Its placement has held steady across two versions.'}]},
  scraper:{found:[
    {name:'Blade recycling working group', cats:{sector:'Industry', stance:'Unknown'}, dims:{power:40, interest:85, appetite:60}, mention:'Set up by industry to agree standards for recycled composite material.'},
    {name:'Wind industry trade association', existing_code:'A7', mention:'Quoted opposing mandatory recycling quotas.'},
    {name:'Innovation funding agency', cats:{sector:'Government', stance:'Neutral'}, dims:{power:60, interest:60, appetite:85}, mention:'Running a funding competition for composite recycling pilots.'}]},
  updater:{moves:[
    {code:'A2', changes:{interest:45}, why:'A landfill ban creates costs that need funding decisions.'},
    {code:'A7', changes:{stance:'Neutral'}, why:'A new chief executive keen on recycling pilots softens the opposition, though it is early.'}]},
  redteam:{flags:[
    {severity:'high', title:'Nobody who owns the turbines', detail:'Wind farm owners decide when blades come down and who handles them. They are missing from the map.', codes:[]},
    {severity:'medium', title:'Industry is mapped as one bloc', detail:'Manufacturers, start-ups, buyers of recycled material and ports want different things. Worth splitting the engagement plan.', codes:['A7','A8','A9','A10','A16']},
    {severity:'medium', title:'High-power placements with thin evidence', detail:'Treasury and the offshore regulator sit high on power with low or medium confidence and no recent contact noted.', codes:['A2','A4']},
    {severity:'low', title:'Research is all supportive', detail:'Only one research group is mapped, and it is a partner. Sceptical voices on the economics of recycling are missing.', codes:['A15']}]},
  photo:{placements:[{code:'A3', x:62, y:80},{code:'A12', x:56, y:30},{code:'A14', x:60, y:62},{code:'A16', x:70, y:56}], note:'All four corner markers found'}
};
const inMapCodes = arr => (arr || []).filter(x => x && x.code && byCode(x.code));
function sanitize(t, r) {
  r = r || {};
  if (t === 'scout') return {suggestions:(r.suggestions || []).slice(0, 8)};
  if (t === 'scraper') return {found:(r.found || []).slice(0, 10)};
  if (t === 'selector') return {invite:inMapCodes(r.invite).slice(0, 12), note:r.note || ''};
  if (t === 'enhancer') return {updates:inMapCodes(r.updates).slice(0, 12)};
  if (t === 'updater') return {moves:inMapCodes(r.moves).slice(0, 12)};
  if (t === 'redteam') return {flags:(r.flags || []).slice(0, 8).map(f => ({...f, codes:(f.codes || []).filter(c => byCode(c))}))};
  return r;
}
function ctx() {
  return {project:W.project, dims:W.dims, cats:W.cats, items:W.items.slice(0, 150).map(i => {
    const o = {code:i.code, name:i.name, confidence:i.confidence, notes:(i.notes || '').slice(0, 200)};
    W.cats.forEach(c => o[c.key] = i[c.key]); W.dims.forEach(d => o[d.key] = i[d.key]); return o; })};
}
async function callAI(task, input, image) {
  const r = await fetch('/api/ai', {method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({task, context:ctx(), input, image})});
  if (r.status === 429) throw new Error('limit');
  if (!r.ok || !isJSON(r)) throw new Error('ai ' + r.status);
  return r.json();
}
async function runAssistant(t) {
  const def = AS[t]; const el = $('#a-in'); const inp = el ? el.value.trim() : '';
  if (def.req && !inp) { toast('Add some text for the assistant to work with first.'); el && el.focus(); return; }
  const input = t === 'enhancer' ? {focus: UI.sel && byId(UI.sel) ? [byId(UI.sel).code] : W.items.filter(i => i.confidence === 'low' || !(i.notes || '').trim()).map(i => i.code)} : inp;
  aBusy = t; renderDrawer();
  let res, example = false;
  try { if (!aiLive) throw new Error('offline'); res = await callAI(t, input); }
  catch (e) { await sleep(600); res = clone(EXAMPLES[t]); example = true; if (e.message === 'limit') toast('Daily assistant limit reached, so this is an example.'); else if (aiLive) toast("The assistant didn't answer, so this is an example."); }
  aBusy = null; aRes[t] = {res:sanitize(t, res), example, done:{}, input:inp}; renderDrawer();
}
function addSuggested(s, who) {
  const it = {id:'i' + uid(), code:nextCode(), name:String(s.name || 'New stakeholder').slice(0, 80), confidence:['low','med','high'].includes(s.confidence) ? s.confidence : 'low',
    notes:`${who}: ${s.why || s.mention || ''}`.slice(0, 400), addedAt:nowISO()};
  W.cats.forEach(c => it[c.key] = (s.cats && s.cats[c.key]) ? String(s.cats[c.key]).slice(0, 40) : 'Unassigned');
  W.dims.forEach(d => it[d.key] = num(s.dims && s.dims[d.key] != null ? s.dims[d.key] : 50));
  W.items.push(it); return it;
}
function applyChange(it, field, value) {
  if (W.dims.some(d => d.key === field)) it[field] = num(value);
  else if (W.cats.some(c => c.key === field)) it[field] = String(value).slice(0, 40);
  else if (field === 'confidence') { const v = String(value).toLowerCase(); it.confidence = v.startsWith('h') ? 'high' : v.startsWith('m') ? 'med' : 'low'; }
  else if (field === 'notes') it.notes = ((it.notes || '').trim() ? it.notes.trim() + '\n' : '') + String(value).slice(0, 400);
  else if (field === 'name') it.name = String(value).slice(0, 80);
}
const fieldLabel = f => W.dims.some(d => d.key === f) ? dimLabel(f) : W.cats.some(c => c.key === f) ? catLabel(f) : f === 'confidence' ? 'Confidence' : f === 'notes' ? 'Notes' : f;
function renderDrawer() {
  const d = $('#drawer-in'), def = AS[aTab], st = aRes[aTab];
  let body = '';
  if (st) {
    const r = st.res, done = st.done, mark = k => done[k] ? ` done` : '';
    const btns = (k, label = 'Accept') => done[k] ? `<p class="mute" style="margin:8px 0 0">${done[k] === 'accepted' ? 'Accepted' : 'Dismissed'}</p>` : `<div class="row"><button type="button" class="btn small pri" data-acc="${k}" data-tip="Apply this suggestion to the map.">${label}</button><button type="button" class="btn small" data-dis="${k}" data-tip="Ignore it. Dismissals are counted in the Versions analysis.">Dismiss</button></div>`;
    if (aTab === 'scout' || aTab === 'scraper') {
      const list = r.suggestions || r.found || [];
      body = list.length ? list.map((s, k) => `<div class="sug${mark(k)}"><b>${esc(s.name)}</b>${s.existing_code && byCode(s.existing_code) ? ` <span class="tag">already on the map as ${esc(s.existing_code)}</span>` : ''}
        <p>${esc(s.why || s.mention || '')}</p>${s.cats ? `<p class="mute">${esc(Object.values(s.cats).join(' · '))}</p>` : ''}
        ${s.existing_code && byCode(s.existing_code) ? `<div class="row"><button type="button" class="codechip" data-pick="${esc(s.existing_code)}">Show ${esc(s.existing_code)}</button></div>` : btns(k, 'Add to map')}</div>`).join('') : '<p class="mute">Nothing new found.</p>';
      if (list.some((s, k) => !done[k] && !(s.existing_code && byCode(s.existing_code)))) body = `<button type="button" class="btn small" data-accall data-tip="Add every suggestion below to the map in one go.">Add all to the map</button>` + body;
    } else if (aTab === 'selector') {
      body = `<div class="sug"><b>${plural(r.invite.length, 'invitee')}</b>${r.note ? `<p class="mute">${esc(r.note)}</p>` : ''}<div class="row"><button type="button" class="btn small pri" data-hl data-tip="Fade everyone else on the map so the invite list stands out.">Highlight them on the map</button></div></div>` +
        r.invite.map(x => `<div class="sug"><button type="button" class="codechip" data-pick="${esc(x.code)}">${esc(x.code)}</button> <b>${esc(byCode(x.code).name)}</b><p>${esc(x.why)}</p></div>`).join('');
    } else if (aTab === 'enhancer' || aTab === 'updater') {
      const list = (r.updates || r.moves || []).map(u => ({code:u.code, ch:u.changes || {[u.field]:u.value}, why:u.why}));
      body = list.length ? list.map((u, k) => { const it = byCode(u.code); return `<div class="sug${mark(k)}"><button type="button" class="codechip" data-pick="${esc(u.code)}">${esc(u.code)}</button> <b>${esc(it.name)}</b>
        <p>${Object.entries(u.ch).map(([f, v]) => `${esc(fieldLabel(f))}: ${esc(f === 'notes' ? '' : (f === 'confidence' ? CONF[it.confidence] : it[f]) ?? '–')}${f === 'notes' ? '' : ' → '}<b>${esc(f === 'confidence' ? (CONF[v] || v) : v)}</b>`).join('<br>')}</p><p class="mute">${esc(u.why || '')}</p>${btns(k)}</div>`; }).join('') : '<p class="mute">No changes suggested.</p>';
    } else if (aTab === 'redteam') {
      body = r.flags.length ? r.flags.map((f, k) => `<div class="sug${mark(k)}"><span class="sev ${esc(f.severity)}">${esc(f.severity)}</span><b>${esc(f.title)}</b><p>${esc(f.detail)}</p>
        <div class="row">${f.codes.map(c => `<button type="button" class="codechip" data-pick="${esc(c)}">${esc(byCode(c).name)}</button>`).join('')}${done[k] ? '' : `<button type="button" class="btn small" data-acc="${k}">Noted</button>`}</div></div>`).join('') : '<p class="mute">No flags raised.</p>';
    }
    body = `<p style="margin:0">${st.example ? '<span class="tag ex">Example output</span> ' : '<span class="tag">Claude</span> '}<span class="mute" style="font-size:14px">${st.example ? (aiLive ? 'Claude didn\'t answer this time.' : 'Claude isn\'t connected on this copy, so this shows what comes back.') : 'Nothing changes until you accept it.'}</span></p>` + body;
  }
  const inp = def.input === 'none' ? `<p class="mute" style="font-size:14px">${aTab === 'enhancer' ? (UI.sel && byId(UI.sel) ? `Works on the selected stakeholder: ${esc(byId(UI.sel).name)}.` : 'Works on low-confidence entries and entries with no notes.') : 'Works on the whole map.'}</p>`
    : `<div class="field"><label for="a-in">${esc(def.label)}</label>${def.input === 'area' ? `<textarea id="a-in" rows="5" placeholder="${esc(def.ph)}">${esc(aInput[aTab] || '')}</textarea>` : `<input id="a-in" placeholder="${esc(def.ph)}" value="${esc(aInput[aTab] || '')}">`}</div>`;
  d.innerHTML = `<div class="dhead"><h2 class="sw">Assistants</h2><button type="button" class="btn small" data-close>Close</button></div>
    <p class="mute" style="margin:6px 0 0">The six functions from the agent library, built into the map. They suggest; you decide.</p>
    <div class="atabs" role="group" aria-label="Assistant">${Object.entries(AS).map(([k, a]) => `<button type="button" data-at="${k}" aria-pressed="${k === aTab}" data-tip="${esc(a.blurb)}">${a.name}</button>`).join('')}</div>
    <h3 style="font-size:20px">${esc(def.name)}</h3><p style="margin:4px 0 0">${esc(def.blurb)}</p>${inp}
    <button type="button" class="btn pri" data-run style="margin-top:12px" data-tip="Run this assistant on the current map. You'll get suggestions to accept or dismiss."${aBusy ? ' disabled' : ''}>${aBusy === aTab ? '<span class="spin"></span>Thinking…' : `Run ${esc(def.name)}`}</button>
    <div class="ares">${body}</div>`;
}
function acceptAt(k) {
  const st = aRes[aTab]; if (!st || st.done[k]) return; const r = st.res, who = AS[aTab].name;
  if (aTab === 'scout' || aTab === 'scraper') { const s = (r.suggestions || r.found)[k]; commit(() => { const it = addSuggested(s, who); UI.sel = it.id; logAI('accepted', who, s.name); }, `Added ${s.name} to the map.`); }
  else if (aTab === 'enhancer' || aTab === 'updater') { const u = (r.updates || r.moves)[k]; const it = byCode(u.code); if (!it) return; const ch = u.changes || {[u.field]:u.value};
    commit(() => { Object.entries(ch).forEach(([f, v]) => applyChange(it, f, v)); UI.sel = it.id; logAI('accepted', who, it.name); }, `Updated ${it.name}.`); }
  else if (aTab === 'redteam') { commit(() => logAI('accepted', who, r.flags[k].title)); }
  st.done[k] = 'accepted'; renderDrawer();
}
function dismissAt(k) { const st = aRes[aTab]; if (!st || st.done[k]) return; st.done[k] = 'dismissed'; const r = st.res; const x = (r.suggestions || r.found || r.updates || r.moves || r.flags || [])[k] || {}; logAI('dismissed', AS[aTab].name, x.name || x.code || x.title || ''); scheduleSave(); renderDrawer(); }

/* ---------- modals ---------- */
function openModal(html) { $('#modal-in').innerHTML = html; $('#modal').hidden = false; const f = $('#modal-in input,#modal-in select,#modal-in button'); f && f.focus(); }
function closeModal() { $('#modal').hidden = true; $('#modal-in').innerHTML = ''; }
function versionModal() {
  openModal(`<h2 id="modal-title">Save this map as a version</h2><p class="mute" style="margin:0">Versions are dated snapshots. Compare any two on the Versions tab to see how the map and your process changed.</p>
    <form id="f-version"><div class="field"><label for="vname">Name</label><input id="vname" required value="${esc(`Version ${W.versions.length + 1}`)}"></div>
    <div class="mrow"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn pri">Save version</button></div></form>`);
}
function dimModal() {
  openModal(`<h2 id="modal-title">Add a dimension</h2><p class="mute" style="margin:0">Numbers become axes you can map on (e.g. support, urgency, familiarity). Categories become groups and colours (e.g. region, portfolio).</p>
    <form id="f-dim"><div class="field"><label for="dname">Name</label><input id="dname" required placeholder="e.g. Familiarity"></div>
    <div class="field"><label for="dtype">Type</label><select id="dtype"><option value="num">Number from 0 to 100</option><option value="cat">Category</option></select></div>
    <div class="mrow"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn pri">Add</button></div></form>`);
}
let importRows = null, importCols = null;
function guessType(h, vals) {
  const hl = h.toLowerCase(), filled = vals.filter(v => String(v).trim() !== '');
  if (/^(name|stakeholder|organi[sz]ation|org)\b/.test(hl)) return 'name';
  if (/note|comment|description|evidence/.test(hl)) return 'notes';
  if (/confiden|certain/.test(hl)) return 'confidence';
  if (/^code$|^id$/.test(hl)) return 'ignore';
  if (filled.length && filled.filter(v => !isNaN(parseFloat(v))).length / filled.length >= .8) return 'num';
  if (new Set(filled).size <= Math.max(12, filled.length * .5)) return 'cat';
  return 'notes';
}
async function importFile(file) {
  if (!window.XLSX) { toast('The spreadsheet reader is still loading. Try again in a moment.'); return; }
  try {
    const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), {type:'array'});
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {defval:''});
    if (!rows.length) { toast('That sheet looks empty.'); return; }
    const heads = Object.keys(rows[0]);
    importRows = rows.slice(0, 500); importCols = heads.map(h => ({h, t:guessType(h, rows.map(r => r[h]))}));
    if (!importCols.some(c => c.t === 'name')) { const f = importCols.find(c => c.t === 'cat' || c.t === 'notes'); if (f) f.t = 'name'; }
    importModal(file.name);
  } catch (e) { toast("Couldn't read that file. Try .xlsx or .csv."); }
}
function importModal(fname) {
  const types = [['name','Name'],['num','Number (axis)'],['cat','Category (group / colour)'],['confidence','Confidence'],['notes','Notes'],['ignore','Ignore']];
  openModal(`<h2 id="modal-title">Map “${esc(fname)}”</h2><p class="mute" style="margin:0">${plural(importRows.length, 'row')} found. Check what each column is, then choose whether to replace the map or add to it. Scores on 1–5 or 1–10 scales are converted to 0–100.</p>
    <div class="tablewrap" style="margin-top:12px"><table class="maptable"><thead><tr><th>Column</th><th>Example</th><th>Use as</th></tr></thead><tbody>
    ${importCols.map((c, k) => `<tr><td><b>${esc(c.h)}</b></td><td class="mute">${esc(String(importRows[0][c.h]).slice(0, 40))}</td><td><select data-col="${k}" aria-label="Use ${esc(c.h)} as">${types.map(([v, l]) => opt(v, l, c.t)).join('')}</select></td></tr>`).join('')}
    </tbody></table></div>
    <div class="mrow"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn" data-import="add">Add to this map</button><button type="button" class="btn pri" data-import="replace">Replace the map</button></div>`);
}
function doImport(how) {
  const cols = importCols, nameCol = cols.find(c => c.t === 'name');
  if (!nameCol) { toast('Pick one column as the name.'); return; }
  const scale = h => { const vs = importRows.map(r => parseFloat(r[h])).filter(v => !isNaN(v)); const mx = Math.max(...vs, 0), mn = Math.min(...vs, 0);
    if (mx <= 1) return v => v * 100; if (mx <= 5) return v => mn >= 1 ? (v - 1) / 4 * 100 : v / 5 * 100; if (mx <= 10) return v => mn >= 1 ? (v - 1) / 9 * 100 : v * 10; if (mx <= 100) return v => v; return v => (v - mn) / ((mx - mn) || 1) * 100; };
  commit(w => {
    if (how === 'replace') { w.items = []; w.dims = []; w.cats = []; w.versions = []; w.log = []; w.nextCode = 1; w.sample = false; w.project = 'Imported stakeholder map'; }
    cols.forEach(c => { const key = slug(c.h);
      if (c.t === 'num' && !w.dims.some(d => d.key === key)) w.dims.push({key, label:c.h});
      if (c.t === 'cat' && !w.cats.some(d => d.key === key)) w.cats.push({key, label:c.h}); c.key = key; c.f = c.t === 'num' ? scale(c.h) : null; });
    if (w.dims.length < 2) [['power','Power'],['interest','Interest']].forEach(([k, l]) => { if (w.dims.length < 2 && !w.dims.some(d => d.key === k)) w.dims.push({key:k, label:l}); });
    if (!w.cats.length) w.cats.push({key:'sector', label:'Sector'});
    importRows.forEach(r => { const name = String(r[nameCol.h]).trim(); if (!name) return;
      const it = {id:'i' + uid(), code:nextCode(), name:name.slice(0, 80), confidence:'med', notes:'', addedAt:nowISO()};
      w.dims.forEach(d => it[d.key] = 50); w.cats.forEach(c => it[c.key] = 'Unassigned');
      cols.forEach(c => { const v = r[c.h];
        if (c.t === 'num' && !isNaN(parseFloat(v))) it[c.key] = num(c.f(parseFloat(v)));
        if (c.t === 'cat' && String(v).trim()) it[c.key] = String(v).trim().slice(0, 40);
        if (c.t === 'notes' && String(v).trim()) it.notes = ((it.notes ? it.notes + '\n' : '') + String(v).trim()).slice(0, 600);
        if (c.t === 'confidence' && String(v).trim()) applyChange(it, 'confidence', v); });
      w.items.push(it); });
    UI.x = ''; UI.y = ''; UI.color = ''; UI.group = ''; UI.compare = ''; UI.sel = null; UI.tab = 'map';
  }, how === 'replace' ? 'Map replaced from your spreadsheet.' : 'Stakeholders added from your spreadsheet.');
  closeModal();
}
function exportXLSX() {
  if (!window.XLSX) { toast('The spreadsheet writer is still loading. Try again in a moment.'); return; }
  const rows = W.items.map(i => { const o = {Code:i.code, Name:i.name}; W.cats.forEach(c => o[c.label] = i[c.key]); W.dims.forEach(d => o[d.label] = i[d.key]); o.Confidence = CONF[i.confidence] || ''; o.Notes = i.notes || ''; o['On map since'] = (i.addedAt || '').slice(0, 10); return o; });
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Stakeholders');
  W.versions.forEach((v, k) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(v.items.map(i => { const o = {Code:i.code, Name:i.name}; W.cats.forEach(c => o[c.label] = i[c.key]); W.dims.forEach(d => o[d.label] = i[d.key]); return o; })), `V${k + 1} ${v.label}`.replace(/[\\/?*[\]:]/g, '').slice(0, 31)));
  try { XLSX.writeFile(wb, 'stakeholder-map.xlsx'); toast('Downloaded stakeholder-map.xlsx, with one sheet per version.'); } catch (e) { toast("This view doesn't allow downloads."); }
}

/* ---------- photo ---------- */
async function readPhoto(file) {
  photo = {busy:true}; renderWorkshop();
  let res, example = false;
  try {
    if (!aiLive) throw new Error('offline');
    const img = await downscale(file, 1600);
    res = await callAI('photo', {codes:W.items.map(i => i.code), x:dimLabel(UI.x), y:dimLabel(UI.y)}, img);
  } catch (e) { await sleep(900); res = clone(EXAMPLES.photo); example = true; if (aiLive) toast("Claude couldn't read that photo, so this is an example."); }
  const props = (res.placements || []).filter(p => byCode(p.code)).map(p => { const it = byCode(p.code); const tx = num(p.x), ty = num(p.y);
    return {code:p.code, name:it.name, fx:it[UI.x], fy:it[UI.y], tx, ty, d:Math.round(Math.hypot(tx - it[UI.x], ty - it[UI.y])), on:true}; }).sort((a, b) => b.d - a.d);
  photo = {res:props, example, note:res.note || ''}; renderWorkshop();
}
function downscale(file, max) {
  return new Promise((ok, bad) => { const url = URL.createObjectURL(file); const im = new Image();
    im.onload = () => { const s = Math.min(1, max / Math.max(im.width, im.height)); const c = document.createElement('canvas'); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok({type:'image/jpeg', data:c.toDataURL('image/jpeg', .85).split(',')[1]}); };
    im.onerror = () => bad(new Error('image')); im.src = url; });
}

/* ---------- events ---------- */
function select(id) { UI.sel = id; confirmKey = null; render(); }
document.addEventListener('click', e => {
  const t = e.target.closest('button, [data-id], [data-va]'); if (!t) return;
  if (t.dataset.tab) { UI.tab = t.dataset.tab; confirmKey = null; render(); window.scrollTo({top:0}); return; }
  if (t.closest('#drawer')) return drawerClick(t);
  if (t.hasAttribute('data-close')) return closeModal();
  if (t.dataset.import) return doImport(t.dataset.import);
  if (t.dataset.va) { UI.vA = t.dataset.va; if (UI.vA === UI.vB) UI.vB = 'now'; narrative = null; confirmKey = null; render(); return; }
  if (t.dataset.sort) { UI.dir = UI.sort === t.dataset.sort ? -UI.dir : 1; UI.sort = t.dataset.sort; render(); return; }
  if (t.dataset.conf) { const it = byId(UI.sel); if (it) commit(() => it.confidence = t.dataset.conf); return; }
  if (t.tagName === 'TR' && t.dataset.id) return select(t.dataset.id);
  const act = t.id ? t.id.replace(/^act-/, '') : t.dataset.act;
  switch (act) {
    case 'add': { commit(w => { const it = {id:'i' + uid(), code:nextCode(), name:'New stakeholder', confidence:'low', notes:'', addedAt:nowISO()}; w.dims.forEach(d => it[d.key] = 50); w.cats.forEach(c => it[c.key] = 'Unassigned'); w.items.push(it); UI.sel = it.id; if (!['map','groups','list'].includes(UI.tab)) UI.tab = 'map'; }, 'Added in the middle of the map. Name it and drag it into place.'); setTimeout(() => { const n = $('#ed-name'); n && n.select(); }, 50); break; }
    case 'import': { const f = document.createElement('input'); f.type = 'file'; f.accept = '.xlsx,.xls,.csv'; f.onchange = () => f.files[0] && importFile(f.files[0]); f.click(); break; }
    case 'export': exportXLSX(); break;
    case 'version': versionModal(); break;
    case 'undo': { const s = undoStack.pop(); if (!s) { toast('Nothing to undo.'); break; } W = JSON.parse(s); fixView(); scheduleSave(); render(); toast('Undone.'); break; }
    case 'ai': $('#drawer').hidden = false; renderDrawer(); break;
    case 'reset': if (confirmKey !== 'reset') { confirmKey = 'reset'; toast('Click “Reset to the sample project” again to confirm. Undo still works afterwards.'); break; } confirmKey = null; commit(w => { const s = seed(); Object.keys(w).forEach(k => delete w[k]); Object.assign(w, s); UI.sel = null; }, 'Back to the sample project.'); break;
    case 'delete': { const it = byId(UI.sel); if (!it) break; if (confirmKey !== 'del:' + it.id) { confirmKey = 'del:' + it.id; renderPanel(); break; } confirmKey = null; commit(w => { w.items = w.items.filter(i => i.id !== it.id); UI.sel = null; }, `Removed ${it.name}. Undo brings it back.`); break; }
    case 'deselect': select(null); break;
    case 'hl-clear': UI.highlight = null; render(); break;
    case 'm-dim': dimModal(); break;
    case 'showcompare': UI.compare = UI.vA; UI.tab = 'map'; render(); break;
    case 'restore': { if (confirmKey !== 'restore') { confirmKey = 'restore'; renderVersions(); break; } confirmKey = null; const A = resolveV(UI.vA);
      commit(w => { w.versions.push({id:'v' + uid(), label:`Before restoring “${A.label}”`, at:nowISO(), items:clone(w.items)}); w.items = clone(A.items); UI.vB = 'now'; }, `Restored “${A.label}”. The map as it was is saved as a version.`); break; }
    case 'narrative': writeNarrative(); break;
    case 'print': doPrint(); break;
    case 'applyphoto': { const picks = photo && photo.res ? photo.res.filter(p => p.on) : []; if (!picks.length) { toast('Tick at least one move.'); break; }
      commit(w => { picks.forEach(p => { const it = byCode(p.code); if (it) { it[UI.x] = p.tx; it[UI.y] = p.ty; } }); w.versions.push({id:'v' + uid(), label:`Workshop wall, ${fmtDate(nowISO())}`, at:nowISO(), items:clone(w.items)}); logAI('accepted', 'Photo', `${picks.length} moves`); }, `Applied ${plural(picks.length, 'move')} and saved a version.`);
      photo = null; renderWorkshop(); break; }
  }
});
function drawerClick(t) {
  if (t.hasAttribute('data-close')) { $('#drawer').hidden = true; return; }
  if (t.dataset.at) { aTab = t.dataset.at; renderDrawer(); return; }
  if (t.hasAttribute('data-run')) return runAssistant(aTab);
  if (t.dataset.acc) return acceptAt(+t.dataset.acc);
  if (t.dataset.dis) return dismissAt(+t.dataset.dis);
  if (t.hasAttribute('data-accall')) { const st = aRes[aTab]; const list = st.res.suggestions || st.res.found || []; const ks = list.map((s, k) => k).filter(k => !st.done[k] && !(list[k].existing_code && byCode(list[k].existing_code)));
    commit(() => ks.forEach(k => { addSuggested(list[k], AS[aTab].name); logAI('accepted', AS[aTab].name, list[k].name); st.done[k] = 'accepted'; }), `Added ${plural(ks.length, 'stakeholder')}.`); renderDrawer(); return; }
  if (t.dataset.pick) { const it = byCode(t.dataset.pick); if (it) { UI.sel = it.id; if (!['map','groups','list'].includes(UI.tab)) UI.tab = 'map'; render(); } return; }
  if (t.hasAttribute('data-hl')) { const st = aRes.selector; UI.highlight = st.res.invite.map(x => x.code); UI.hlNote = `Selector's invite list for: ${st.input || 'this engagement'}`; UI.tab = 'map'; logAI('accepted', 'Selector', UI.hlNote); scheduleSave(); render(); return; }
}
document.addEventListener('change', e => {
  const t = e.target, it = UI.sel && byId(UI.sel);
  if (t.id === 'm-x' || t.id === 'm-y') { const other = t.id === 'm-x' ? 'y' : 'x'; const k = t.id === 'm-x' ? 'x' : 'y'; if (t.value === UI[other]) UI[other] = UI[k]; UI[k] = t.value; render(); return; }
  if (t.id === 'm-c' || t.id === 'g-c') { UI.color = t.value; render(); return; }
  if (t.id === 'm-v') { UI.compare = t.value; render(); return; }
  if (t.id === 'm-s') { UI.size = t.value; render(); return; }
  if (t.id === 'g-by') { UI.group = t.value; render(); return; }
  if (t.id === 'g-sort') { UI.y = t.value === UI.x ? UI.y : t.value; render(); return; }
  if (t.id === 'v-a' || t.id === 'v-b') { UI[t.id === 'v-a' ? 'vA' : 'vB'] = t.value; narrative = null; render(); return; }
  if (t.id === 'w-size') { UI.label.size = t.value; renderWorkshop(); saveUI(); return; }
  if (t.id === 'w-blank') { UI.label.blanks = +t.value; renderWorkshop(); saveUI(); return; }
  if (['w-sector','w-stance','w-poster'].includes(t.id)) { UI.label[t.id.slice(2)] = t.checked; renderWorkshop(); saveUI(); return; }
  if (t.id === 'w-photo' && t.files[0]) return readPhoto(t.files[0]);
  if (t.dataset.prop) { photo.res[+t.dataset.prop].on = t.checked; return; }
  if (t.dataset.col) { importCols[+t.dataset.col].t = t.value; return; }
  if (!it) return;
  if (t.id === 'ed-name') { const v = t.value.trim(); if (v) commit(() => it.name = v.slice(0, 80)); return; }
  if (t.dataset.cat) { commit(() => it[t.dataset.cat] = t.value.trim().slice(0, 40) || 'Unassigned'); return; }
  if (t.dataset.dim) { dragging = false; commit(() => it[t.dataset.dim] = num(t.value)); return; }
  if (t.id === 'ed-notes') { commit(() => it.notes = t.value.slice(0, 2000)); return; }
});
document.addEventListener('input', e => {
  const t = e.target; if (t.id === 'a-in') { aInput[aTab] = t.value; return; } if (!t.dataset.dim) return; const it = byId(UI.sel); if (!it) return;
  it[t.dataset.dim] = num(t.value); const o = $('#o-' + CSS.escape(t.dataset.dim)); if (o) o.textContent = it[t.dataset.dim]; dragging = true; layoutPills();
});
document.addEventListener('pointerup', () => { if (dragging && !drag && !gdrag) dragging = false; });
document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'f-version') { const name = $('#vname').value.trim() || `Version ${W.versions.length + 1}`; closeModal(); commit(w => w.versions.push({id:'v' + uid(), label:name.slice(0, 60), at:nowISO(), items:clone(w.items)}), `Saved “${name}”.`); }
  if (e.target.id === 'f-dim') { const name = $('#dname').value.trim(); const type = $('#dtype').value; if (!name) return; let key = slug(name); while (W.dims.some(d => d.key === key) || W.cats.some(c => c.key === key) || ['id','code','name','notes','confidence','addedAt'].includes(key)) key += '_';
    closeModal(); commit(w => { if (type === 'num') { w.dims.push({key, label:name}); w.items.forEach(i => i[key] = 50); UI.x = key; } else { w.cats.push({key, label:name}); w.items.forEach(i => i[key] = 'Unassigned'); UI.color = key; } }, type === 'num' ? `Added “${name}”. It's now the across axis; everyone starts at 50.` : `Added “${name}”. Set it per stakeholder in the panel.`); }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (!$('#modal').hidden) closeModal(); else if (!$('#drawer').hidden) $('#drawer').hidden = true; return; }
  const pill = e.target.closest && e.target.closest('.pill');
  if (pill) { const it = byId(pill.dataset.id); const k = {ArrowLeft:[-2,0], ArrowRight:[2,0], ArrowUp:[0,2], ArrowDown:[0,-2]}[e.key];
    if (k) { e.preventDefault(); commit(() => { it[UI.x] = num(it[UI.x] + k[0]); it[UI.y] = num(it[UI.y] + k[1]); UI.sel = it.id; }); const p = $(`.pill[data-id="${CSS.escape(it.id)}"]`); p && p.focus(); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(it.id); } return; }
  const row = e.target.closest && e.target.closest('tr[data-id], .gpill');
  if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(row.dataset.id); }
});
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

/* drag on map */
let drag = null;
document.addEventListener('pointerdown', e => {
  const el = e.target.closest('.pill'); if (!el || e.button > 0) return;
  drag = {el, it:byId(el.dataset.id), sx:e.clientX, sy:e.clientY, moved:false, before:JSON.stringify(W)};
  try { el.setPointerCapture(e.pointerId); } catch (err) {}
});
document.addEventListener('pointermove', e => {
  if (drag) {
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) return;
    drag.moved = true; dragging = true; drag.el.classList.add('drag');
    const r = $('#board').getBoundingClientRect();
    drag.it[UI.x] = num((e.clientX - r.left) / r.width * 100); drag.it[UI.y] = num((1 - (e.clientY - r.top) / r.height) * 100);
    layoutPills(); return;
  }
  if (gdrag) gMove(e);
});
const endDrag = () => {
  if (!drag) return; const d = drag; drag = null; d.el.classList.remove('drag');
  if (d.moved) { undoStack.push(d.before); UI.sel = d.it.id; dragging = false; scheduleSave(); render(); } else { dragging = false; select(d.it.id); }
};
document.addEventListener('pointerup', e => { if (drag) endDrag(); else if (gdrag) gEnd(e); });
document.addEventListener('pointercancel', () => { if (drag) endDrag(); if (gdrag) { gdrag.fl && gdrag.fl.remove(); gdrag = null; dragging = false; } });

/* drag between group columns */
let gdrag = null;
document.addEventListener('pointerdown', e => { const el = e.target.closest('.gpill'); if (!el || e.button > 0) return; gdrag = {el, id:el.dataset.id, sx:e.clientX, sy:e.clientY, fl:null}; });
function gMove(e) {
  if (!gdrag.fl) { if (Math.hypot(e.clientX - gdrag.sx, e.clientY - gdrag.sy) < 6) return; dragging = true; gdrag.fl = gdrag.el.cloneNode(true); gdrag.fl.classList.add('floater'); gdrag.fl.style.width = gdrag.el.offsetWidth + 'px'; document.body.appendChild(gdrag.fl); gdrag.el.style.opacity = .3; }
  gdrag.fl.style.left = e.clientX + 'px'; gdrag.fl.style.top = e.clientY + 'px';
  $$('.col').forEach(c => c.classList.remove('over')); const c = document.elementFromPoint(e.clientX, e.clientY); const col = c && c.closest('.col'); col && col.classList.add('over');
}
function gEnd(e) {
  const g = gdrag; gdrag = null; dragging = false;
  if (!g.fl) { select(g.id); return; }
  g.fl.remove(); const c = document.elementFromPoint(e.clientX, e.clientY); const col = c && c.closest('.col'); const it = byId(g.id);
  if (col && it && (it[UI.group] || 'Unassigned') !== col.dataset.val) commit(() => { it[UI.group] = col.dataset.val; UI.sel = it.id; }, `${it.name} is now in ${col.dataset.val}.`); else render();
}

/* ---------- print + narrative ---------- */
function doPrint() {
  $('#print').innerHTML = sheetHTML() + (UI.label.poster ? posterHTML() : '');
  try { window.print(); } catch (e) { toast("This view doesn't allow printing. Open the site in its own tab."); }
}
async function writeNarrative() {
  const A = resolveV(UI.vA), B = resolveV(UI.vB), an = analyse(A, B);
  const facts = {from:A.label, to:B.label, count:[A.items.length, B.items.length], added:an.added.map(i => `${i.name} (${an.firstSeen(i)})`), stance:an.stance.map(s => `${s.i.name}: ${s.from}→${s.to} (confidence ${s.conf})`), biggestMoves:an.moves.slice(0, 5).map(m => `${m.i.name}: ${dimLabel(UI.y)} ${m.a[UI.y]}→${m.i[UI.y]}, ${dimLabel(UI.x)} ${m.a[UI.x]}→${m.i[UI.x]}`), insights:an.ins.map(([t, d]) => `${t}. ${d}`)};
  aBusy = 'narrative'; renderVersions();
  try { if (!aiLive) throw new Error('offline'); const r = await callAI('narrative', facts); narrative = {text:String(r.text || '').slice(0, 2000), example:false}; }
  catch (e) { await sleep(500); narrative = {example:true, text:`Between “${A.label}” and “${B.label}” the map grew from ${A.items.length} to ${B.items.length} stakeholders. ${an.added.length ? `${plural(an.added.length, 'stakeholder')} only appeared later (${an.added.slice(0, 3).map(i => i.name).join(', ')}), which points to a narrow first scouting pass. ` : ''}${an.stance.length ? `${plural(an.stance.length, 'stance assumption')} turned out wrong. ` : ''}${an.moves[0] && an.moves[0].d >= 5 ? `The biggest shift was ${an.moves[0].i.name}. ` : ''}For the next project: scout wider at kick-off, flag confidence on every placement, and record the evidence behind high-power placements.`}; }
  aBusy = null; renderVersions();
}

/* ---------- tooltips: hover or keyboard focus on anything with data-tip ---------- */
const tip = document.createElement('div'); tip.className = 'tip'; tip.id = 'tip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip);
let tipT = null, tipEl = null;
function showTip(el) {
  const text = el.dataset.tip; if (!text) return;
  tipEl = el; tip.textContent = text; tip.classList.add('on'); el.setAttribute('aria-describedby', 'tip');
  const r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
  let y = r.bottom + 8; if (y + th > innerHeight - 8) y = r.top - th - 8;
  tip.style.left = clamp(r.left + r.width / 2 - tw / 2, 8, innerWidth - tw - 8) + 'px'; tip.style.top = Math.max(8, y) + 'px';
}
function hideTip() { clearTimeout(tipT); if (tipEl) tipEl.removeAttribute('aria-describedby'); tipEl = null; tip.classList.remove('on'); }
document.addEventListener('pointerover', e => {
  if (e.pointerType === 'touch' || drag || gdrag) return;
  const el = e.target.closest('[data-tip]'); if (el === tipEl) return;
  hideTip(); if (el) tipT = setTimeout(() => showTip(el), 300);
});
document.addEventListener('pointerout', e => { const el = e.target.closest('[data-tip]'); if (el && !el.contains(e.relatedTarget)) hideTip(); });
document.addEventListener('focusin', e => { const el = e.target.closest('[data-tip]'); if (el && e.target.matches(':focus-visible')) showTip(el); });
document.addEventListener('focusout', hideTip);
document.addEventListener('pointerdown', hideTip, true);
addEventListener('scroll', hideTip, true);

boot();
})();
