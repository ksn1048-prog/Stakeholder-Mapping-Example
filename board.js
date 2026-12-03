/* Live workshop board: participants post sticky notes from their phones, the facilitator sorts them into
   themes on the big screen, everyone dot-votes, results are ranked. Shared state lives behind /api/board;
   without a database it runs in demo mode, synced between tabs on one device. */
(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plural = (n, a, b) => `${n} ${n === 1 ? a : (b || a + 's')}`;
const tilt = id => { let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) | 0; return ((Math.abs(h) % 9) - 4) * 0.9; };
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
const COLORS = ['#fff2a5', '#a9daff', '#97edaa', '#ffc5cd', '#c2b5ff', '#ffd6a5'];
const PHASES = [['post', 'Post notes'], ['sort', 'Sort into themes'], ['vote', 'Vote'], ['results', 'Results']];
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const rid = n => Array.from({length:n}, () => ALPH[Math.floor(Math.random() * ALPH.length)]).join('');
const EXAMPLES = [
  ["Researchers don't know who to talk to in government", 'Amira'], ['Policy timelines move faster than research', 'Tom'],
  ['The evidence is buried in long papers', 'Priya'], ['Engagement is not rewarded in promotions', ''],
  ['Officials change roles every couple of years', 'Jon'], ['Jargon on both sides', 'Lena'],
  ['We only get in touch when we have a paper out', ''], ["Hard to know what officials actually need", 'Sam'],
  ['Not enough trust built before we ask for things', 'Maya'], ['Unclear who owns the policy', ''],
  ["Two-page briefings get read, reports don't", 'Chris'], ['Engagement time is not costed into grants', 'Ola']
];

const ACTS = {
  free:{name:'Open question', blurb:'Everyone posts sticky notes answering your question.', q:'What stops research evidence reaching policymakers?'},
  hopes:{name:'Hopes & fears', blurb:'Each note is a hope or a fear. The big screen splits them into two columns you can tick off later in the session.', q:'What are your hopes and fears about tracking our impact?'},
  hmw:{name:'How might we\u2026', blurb:'Every note is a \u201cHow might we\u2026\u201d question, ready for the room to vote on.', q:'Turn today\u2019s challenges into \u201cHow might we\u2026\u201d questions'},
  crazy8:{name:'Crazy 8s', blurb:'Eight quick ideas each, against a big countdown timer.', q:'Eight ideas in eight minutes: what else would help you track impact?'}
};
const KIND_COLORS = {hope:'#97edaa', fear:'#ffc5cd'};
const EX = {
  free: EXAMPLES.map(([t, n]) => [t, n, '']),
  hopes: [['Seeing which briefings actually get used', 'Rhi', 'hope'], ['One shared record everyone adds to', 'Tom', 'hope'], ['Annual reporting takes a day, not a month', '', 'hope'], ['Researchers can see their own impact', 'Priya', 'hope'],
    ['Another spreadsheet nobody updates', 'Sam', 'fear'], ['Impact gets reduced to numbers', 'Lena', 'fear'], ['It takes time away from actual engagement', '', 'fear'], ['Researchers feel judged by it', 'Maya', 'fear']],
  hmw: [['How might we capture impact as it happens, so that nothing is lost by report time?', 'Rhi', ''], ['How might we make logging take under a minute?', 'Tom', ''], ['How might we count impact that isn\u2019t a citation?', '', ''],
    ['How might we share wins with researchers, so that they stay engaged?', 'Priya', ''], ['How might we ask officials for feedback without being awkward?', 'Sam', ''], ['How might we spot impact we didn\u2019t plan for?', 'Lena', ''],
    ['How might we make the tracker useful to researchers, not just to us?', 'Maya', ''], ['How might we link activities to outcomes years later?', '', '']],
  crazy8: [['A bot that asks \u201cany wins this week?\u201d every Friday', 'Rhi', ''], ['Impact stickers on the office wall', 'Rhi', ''], ['A 15-minute impact huddle each month', 'Tom', ''], ['Auto-find mentions of our work in Hansard', 'Tom', ''],
    ['A one-line log after every meeting', 'Priya', ''], ['A dashboard on the team screen', 'Priya', ''], ['A quarterly impact story competition', 'Sam', ''], ['A template email asking officials for feedback', 'Sam', '']]
};

const P = new URLSearchParams(location.search);
let code = (P.get('s') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
let fkey = P.get('k') || '';
let pid = store.get('board-pid', ''); if (!pid) { pid = 'p' + rid(12); store.set('board-pid', pid); }
let S = null, rev = 0, live = false, mode = 'loading', seen = new Set(), firstLoad = true;
let clockOffset = 0, pKind = 'hope';
let pColor = store.get('board-color', COLORS[0]), editing = false, gdrag = null, myVotes = null, voteTimer = null, confirmClear = false;

/* ---------- backends ---------- */
const Remote = {
  async get() {
    const q = new URLSearchParams({s:code, p:pid, rev:String(rev)}); if (fkey) q.set('k', fkey);
    const r = await fetch('/api/board?' + q, {cache:'no-store'});
    if (r.status === 404) throw Object.assign(new Error('no_board'), {code:'no_board'});
    if (!r.ok) throw new Error('get ' + r.status);
    return r.json();
  },
  async post(body) {
    const r = await fetch('/api/board', {method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({s:code, pid, key:fkey, ...body})});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || String(r.status)), {code:j.error});
    return j;
  }
};
// Demo mode: the same rules, kept in this browser's storage so several tabs act like several phones.
const Local = {
  k: c => 'board-demo:' + c,
  load(c = code) { return store.get(this.k(c), null); },
  save(st, c = code) { st.rev++; store.set(this.k(c), st); return st.rev; },
  async get() {
    const st = this.load(); if (!st) throw Object.assign(new Error('no_board'), {code:'no_board'});
    if (st.rev === rev) return {rev, unchanged:true};
    const admin = !!fkey && fkey === st.key, tally = {};
    Object.values(st.votes).forEach(ids => ids.forEach(id => { tally[id] = (tally[id] || 0) + 1; }));
    const notes = Object.values(st.notes).sort((a, b) => a.at - b.at).map(({pid:a, ...n}) => ({...n, mine:a === pid}));
    const {key, ...meta} = st.meta;
    return {rev:st.rev, admin, meta, notes, now:Date.now(), tally: meta.phase === 'vote' && !meta.reveal && !admin ? {} : tally,
      myVotes: st.votes[pid] || [], voters: Object.values(st.votes).filter(v => v.length).length, authors: new Set(Object.values(st.notes).map(n => n.pid)).size};
  },
  async post(b) {
    await sleep(80);
    if (b.action === 'create') { const c = 'DEMO' + rid(2), key = rid(12);
      store.set(this.k(c), {rev:0, key, meta:{prompt:b.prompt || 'What should we talk about today?', activity:ACTS[b.activity] ? b.activity : 'free', phase:'post', themes:[], votesPer:+b.votesPer || 3, reveal:false, names:true, timer:null, key}, notes:{}, votes:{}});
      const st = this.load(c); st.key = key; this.save(st, c); return {code:c, key}; }
    const st = this.load(); if (!st) throw Object.assign(new Error('no_board'), {code:'no_board'});
    const admin = !!b.key && b.key === st.key, who = b.pid || pid, m = st.meta;
    const fail = c => { throw Object.assign(new Error(c), {code:c}); };
    if (b.action === 'post') { if (m.phase !== 'post' && !admin) fail('posting_closed'); const id = rid(8);
      if (Object.values(st.notes).filter(n => n.pid === who).length >= (m.activity === 'crazy8' ? 8 : 40)) fail('too_many');
      const kind = m.activity === 'hopes' ? (b.kind === 'fear' ? 'fear' : 'hope') : '';
      st.notes[id] = {id, text:String(b.text).slice(0, 200), name:String(b.name || '').slice(0, 30), color:kind ? KIND_COLORS[kind] : (COLORS.includes(b.color) ? b.color : COLORS[0]), kind, done:false, theme:'', at:Date.now(), pid:who}; return {rev:this.save(st), id}; }
    if (['edit','delete','move','done'].includes(b.action)) { const n = st.notes[b.id]; if (!n) fail('no_note');
      if (['move','done'].includes(b.action) && !admin) fail('facilitator_only'); if (!['move','done'].includes(b.action) && n.pid !== who && !admin) fail('not_yours');
      if (b.action === 'done') n.done = !n.done;
      if (b.action === 'delete') delete st.notes[b.id]; if (b.action === 'edit') n.text = String(b.text).slice(0, 200);
      if (b.action === 'move') n.theme = m.themes.some(t => t.id === b.theme) ? b.theme : ''; return {rev:this.save(st)}; }
    if (b.action === 'vote') { if (m.phase !== 'vote') fail('voting_closed'); st.votes[who] = (b.votes || []).filter(id => st.notes[id]).slice(0, m.votesPer); return {rev:this.save(st)}; }
    if (b.action === 'admin') { if (!admin) fail('facilitator_only'); const p = b.patch || {};
      ['prompt','phase','votesPer','reveal','names','activity'].forEach(k => { if (p[k] !== undefined) m[k] = p[k]; });
      if (p.timer !== undefined) m.timer = p.timer && p.timer.secs ? {secs:p.timer.secs, endsAt:Date.now() + p.timer.secs * 1000} : null;
      if (Array.isArray(p.themes)) { m.themes = p.themes; const ids = new Set(p.themes.map(t => t.id)); Object.values(st.notes).forEach(n => { if (n.theme && !ids.has(n.theme)) n.theme = ''; }); }
      return {rev:this.save(st)}; }
    if (b.action === 'clear') { if (!admin) fail('facilitator_only'); st.notes = {}; st.votes = {}; m.phase = 'post'; m.themes = []; return {rev:this.save(st)}; }
    fail('unknown_action');
  }
};
let api = Remote;
const call = async body => { try { const j = await api.post(body); await refresh(true); return j; } catch (e) { toast(errText(e)); throw e; } };
const errText = e => ({too_many:"That's all your ideas for this round.", posting_closed:'Posting is closed for now.', voting_closed:'Voting is not open.', board_full:'The board is full.', not_yours:'You can only change your own notes.', facilitator_only:'Only the facilitator can do that.', no_board:"That board doesn't exist, or it has expired."}[e.code] || "Couldn't reach the board. Check your connection and try again.");

/* ---------- boot + polling ---------- */
async function boot() {
  try { const r = await fetch('/api/board?ping=1', {cache:'no-store'}); const j = r.ok && (r.headers.get('content-type') || '').includes('json') ? await r.json() : null; mode = j && j.db ? 'remote' : 'demo'; }
  catch (e) { mode = 'demo'; }
  api = mode === 'remote' ? Remote : Local;
  if (!code) { renderLanding(); return; }
  await refresh(true);
  setInterval(() => { if (!document.hidden) refresh(); }, mode === 'remote' ? 2000 : 1000);
  addEventListener('storage', e => { if (mode === 'demo' && e.key === Local.k(code)) refresh(true); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(true); });
}
let busy = false;
async function refresh(force) {
  if (busy && !force) return; busy = true;
  try {
    if (force) rev = rev ? rev - 0.5 : 0;
    const j = await api.get();
    if (!j.unchanged) { if (j.now) clockOffset = j.now - Date.now(); const phaseChanged = !S || S.meta.phase !== j.meta.phase || S.meta.activity !== j.meta.activity; S = j; rev = j.rev; if (myVotes === null || phaseChanged || !voteTimer) myVotes = [...(j.myVotes || [])]; render(phaseChanged); }
  } catch (e) {
    if (e.code === 'no_board') { renderMissing(); }
  } finally { busy = false; }
}

/* ---------- shared bits ---------- */
let toastT = null;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 3500); }
const joinUrl = () => location.origin + location.pathname + '?s=' + code;
const isFac = () => S && S.admin;
const noteHTML = (n, opts = {}) => {
  const isNew = !seen.has(n.id) && !firstLoad; seen.add(n.id);
  const votes = opts.votes ? (S.tally[n.id] || 0) : 0;
  const hm = /^how might we\b/i.test(n.text) ? `<span><b>${esc(n.text.slice(0, 12))}</b>${esc(n.text.slice(12))}</span>` : `<span>${esc(n.text)}</span>`;
  return `<div class="note${isNew ? ' pop' : ''}${opts.mine && n.mine ? ' mine' : ''}${n.done ? ' done' : ''}" data-id="${esc(n.id)}" style="--c:${esc(n.color)};--r:${tilt(n.id)}deg"${opts.drag ? ' tabindex="0"' : ''}>
    ${n.kind ? `<span class="kind">${n.kind === 'fear' ? 'Fear' : 'Hope'}${n.done ? ' · addressed' : ''}</span>` : ''}${hm}
    ${opts.votes ? `<span class="dots" aria-label="${plural(votes, 'vote')}">${Array.from({length:Math.min(votes, 12)}, () => '<span></span>').join('')}${votes ? `<b>${votes}</b>` : ''}</span>` : ''}
    ${S.meta.names && n.name ? `<span class="by">${esc(n.name)}</span>` : ''}
    ${opts.del ? `<button type="button" class="x" data-del="${esc(n.id)}" aria-label="Remove this note" data-tip="Remove this note from the board.">×</button>` : ''}
    ${opts.tick && n.kind ? `<button type="button" class="tick" data-done="${esc(n.id)}" aria-pressed="${!!n.done}" aria-label="Mark as addressed" data-tip="${n.done ? 'Addressed. Click to undo.' : 'Mark this as addressed, for when you revisit hopes and fears later.'}">✓</button>` : ''}</div>`;
};
const themeName = id => (S.meta.themes.find(t => t.id === id) || {name:'Not sorted yet'}).name;
const demoNote = () => mode === 'demo' ? `<p class="demo">Demo mode: there's no shared database here, so this board only syncs between tabs in this browser. Open the phone view in another tab to try it. Once the site is connected to its database, real phones can join.</p>` : '';

/* ---------- landing ---------- */
function renderLanding() {
  const mine = store.get('board-keys', {});
  const recent = Object.entries(mine).slice(-3).reverse();
  $('#app').innerHTML = `<header class="btop"><div class="topline"><span>Workshop board · live sticky notes from phones</span><span>${new Date().toLocaleDateString('en-GB', {day:'numeric', month:'long', year:'numeric'})}</span></div>
    <h1 class="sw">Run a workshop board</h1>
    <p style="max-width:60ch;margin:12px 0 0;font-size:17px">People scan a QR code and post sticky notes from their phones. You sort them into themes on the big screen, everyone votes with dots, and the results come out ranked.</p></header>
    ${demoNote()}
    <div class="land">
      <section><h2 class="sw">Start a board</h2>
        <form id="f-create" style="display:grid;gap:10px">
          <span style="font-size:14px;font-weight:700">Activity</span>
          <div class="acts-pick" role="radiogroup" aria-label="Activity">${Object.entries(ACTS).map(([k, a], i) => `<label class="apick" data-tip="${esc(a.blurb)}"><input type="radio" name="act" value="${k}"${i ? '' : ' checked'}><b>${esc(a.name)}</b><span>${esc(a.blurb)}</span></label>`).join('')}</div>
          <label for="q">Question for the room</label><input id="q" maxlength="160" value="${esc(ACTS.free.q)}" data-tip="Shown at the top of the big screen and on everyone's phone. You can change it later.">
          <div class="ctl" data-tip="How many votes each person gets in the voting round. They can put more than one on the same note."><label for="vp">Dots per person</label><select id="vp">${[1,2,3,4,5,6].map(n => `<option${n === 3 ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
          <button type="submit" class="btn pri big" data-tip="Creates the board and opens the big-screen view with the QR code.">Create board</button></form>
        ${recent.length ? `<p class="mute" style="margin:6px 0 0;font-size:14px">Your recent boards: ${recent.map(([c, k]) => `<a class="linkbtn" href="?s=${esc(c)}&k=${esc(k)}">${esc(c)}</a>`).join(' · ')}</p>` : ''}</section>
      <section><h2 class="sw">Join a board</h2>
        <form id="f-join" style="display:grid;gap:10px"><label for="jc">Board code</label><input id="jc" class="codein" maxlength="8" autocomplete="off" placeholder="ABCD" data-tip="The code shown on the big screen.">
          <button type="submit" class="btn big" data-tip="Opens the phone view for that board.">Join</button></form></section>
    </div>`;
  $('#f-create').addEventListener('submit', async e => {
    e.preventDefault(); const btn = e.submitter || $('#f-create button'); btn.disabled = true;
    try { const j = await api.post({action:'create', prompt:$('#q').value, votesPer:$('#vp').value, activity:($('input[name=act]:checked') || {}).value}); const keys = store.get('board-keys', {}); keys[j.code] = j.key; store.set('board-keys', keys); location.href = `?s=${j.code}&k=${j.key}`; }
    catch (err) { toast("Couldn't create the board. Try again in a moment."); btn.disabled = false; }
  });
  let qTouched = false; $('#q').addEventListener('input', () => { qTouched = true; });
  $$('input[name=act]').forEach(r => r.addEventListener('change', () => { if (!qTouched) $('#q').value = ACTS[r.value].q; if (r.value === 'crazy8' && !qTouched) {} }));
  $('#f-join').addEventListener('submit', e => { e.preventDefault(); const c = $('#jc').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c) location.href = '?s=' + c; });
}
function renderMissing() {
  $('#app').innerHTML = `<header class="btop"><div class="topline"><span>Workshop board</span></div><h1 class="sw">That board doesn't exist</h1>
    <p style="margin:12px 0 0">It may have expired (boards last 30 days after their last change), or the code is mistyped.</p><p><a class="btn pri" style="display:inline-grid;place-items:center" href="${esc(location.pathname)}">Start or join a board</a></p></header>`;
}

/* ---------- render ---------- */
function render(phaseChanged) {
  if (!S) return;
  if (isFac()) renderFacilitator(phaseChanged); else renderPhone(phaseChanged);
  firstLoad = false;
}

/* facilitator / big screen */
function renderFacilitator(phaseChanged) {
  const m = S.meta;
  if (!$('#fac')) {
    $('#app').innerHTML = `<div id="fac"><header class="btop">
      <div class="topline"><span>Workshop board · code <b id="f-code"></b></span><span><button type="button" class="tb" data-act="copylink" data-tip="Copy this big-screen link so you can reopen the board later. Keep it private: it lets anyone run the board.">Copy facilitator link</button> <a class="tb" style="display:inline-grid;place-items:center" target="_blank" rel="noopener" id="f-phone" data-tip="Opens what participants see, in a new tab. Handy for testing.">Preview phone view</a></span></div>
      <div id="f-q"></div>
      <div class="stepsrow"><div class="steps" role="group" aria-label="Phase" id="f-steps"></div>
        <div class="timerbox" data-tip="A countdown everyone sees, on the big screen and on their phones."><select id="t-min" aria-label="Timer length">${[1,2,3,5,8,10,15,20].map(n => `<option value="${n}">${n} min</option>`).join('')}</select><button type="button" class="btn" id="t-go" data-act="timer">Start timer</button><span class="clock" id="f-clock" aria-live="off"></span></div></div></header>
      ${demoNote()}
      <div class="fmain"><section><div class="wallbar" id="f-bar"></div><div id="f-wall"></div></section>
      <aside class="joinp" aria-label="How to join">
        <div class="qr" id="f-qr" aria-label="QR code to join"></div>
        <p>Scan, or go to</p><span class="url" id="f-url"></span><p>and enter</p><span class="code" id="f-code2"></span>
        <div class="counts"><span><b id="f-notes">0</b>notes</span><span><b id="f-people">0</b>people</span></div>
        <div class="settings">
          <div class="ctl" data-tip="Switch the activity. Phones change their form straight away; notes already posted stay on the board."><label for="s-act">Activity</label><select id="s-act">${Object.entries(ACTS).map(([k, a]) => `<option value="${k}">${esc(a.name)}</option>`).join('')}</select></div>
          <div class="ctl" data-tip="How many votes each person gets. They can stack more than one on a note."><label for="s-vp">Dots per person</label><select id="s-vp">${[1,2,3,4,5,6,8,10].map(n => `<option value="${n}">${n}</option>`).join('')}</select></div>
          <label class="check" data-tip="Show who wrote each note. Turn off for anonymous input."><input type="checkbox" id="s-names">Show names on notes</label>
          <label class="check" data-tip="During voting, show the dots on the big screen and on phones as they come in. Off avoids people following the crowd."><input type="checkbox" id="s-reveal">Show votes while voting</label>
          <button type="button" class="tb" data-act="examples" data-tip="Adds example notes (or example votes, in the voting round) from pretend participants, so you can try the board without phones.">Add example notes</button>
          <button type="button" class="tb" data-act="clear" style="color:#c0263d" data-tip="Removes every note and vote and goes back to the first round. Click twice to confirm.">Clear the board</button>
        </div></aside></div></div>`;
    $('#f-code').textContent = code; $('#f-code2').textContent = code;
    $('#f-url').textContent = location.host + location.pathname; $('#f-phone').href = joinUrl();
    drawQR();
  }
  if (!editing || !$('#f-q input')) $('#f-q').innerHTML = `<h1 class="sw">${esc(m.prompt)}</h1><button type="button" class="tb" data-act="editq" data-tip="Change the question shown to everyone.">Edit question</button>`;
  $('#f-steps').innerHTML = PHASES.map(([k, l], i) => `<button type="button" data-phase="${k}" aria-pressed="${m.phase === k}" data-tip="${esc({post:'Everyone posts sticky notes from their phones.', sort:'Posting closes. Drag notes into themes on this screen.', vote:'Everyone gets dots to vote for the notes that matter most.', results:'Notes ranked by votes, ready to copy or download.'}[k])}"><i>${i + 1}</i>${l}</button>`).join('');
  $('#f-notes').textContent = S.notes.length; $('#f-people').textContent = Math.max(S.authors, S.voters);
  if (document.activeElement !== $('#s-vp')) $('#s-vp').value = String(m.votesPer);
  if (document.activeElement !== $('#s-act')) $('#s-act').value = m.activity || 'free';
  if (!$('#t-min').dataset.set) { $('#t-min').value = m.activity === 'crazy8' ? '8' : '5'; $('#t-min').dataset.set = '1'; }
  $('#t-go').textContent = m.timer && m.timer.endsAt > Date.now() + clockOffset ? 'Stop timer' : 'Start timer';
  $('#s-names').checked = !!m.names; $('#s-reveal').checked = !!m.reveal;
  $('[data-act="examples"]').textContent = m.phase === 'vote' ? 'Add example votes' : 'Add example notes';
  if (phaseChanged || !$('#f-bar').dataset.phase || $('#f-bar').dataset.phase !== m.phase) {
    $('#f-bar').dataset.phase = m.phase;
    $('#f-bar').innerHTML = {
      post:`<p class="hint">${esc({free:'Notes appear here as people post them.', hopes:'Hopes on the left, fears on the right. Tick a note when it has been addressed.', hmw:'Every note arrives as a \u201cHow might we\u2026\u201d question.', crazy8:'Start the timer: everyone has 8 idea slots on their phone.'}[m.activity || 'free'])} Hover over a note to remove it.</p>`,
      sort:`<form id="f-theme"><input id="t-new" maxlength="40" placeholder="New theme, e.g. Timing" aria-label="New theme name"><button type="submit" class="btn pri" data-tip="Adds a column. Drag notes into it.">Add theme</button></form><p class="hint">Drag notes into themes. Click a theme name to rename it.</p>`,
      vote:`<p class="hint"><b id="f-voters">0</b> people have voted so far.</p>`,
      results:`<button type="button" class="btn pri" data-act="copyres" data-tip="Copies the ranked list as text, ready to paste into an email or notes.">Copy results</button><button type="button" class="btn" data-act="csv" data-tip="Downloads every note with its theme and votes as a spreadsheet file.">Download spreadsheet</button>`
    }[m.phase];
  }
  const fv = $('#f-voters'); if (fv) fv.textContent = S.voters;
  if (!editing) renderWall();
}
function renderWall() {
  const m = S.meta, w = $('#f-wall');
  if (m.phase === 'post' && m.activity === 'hopes') {
    w.className = 'tcols two';
    w.innerHTML = [['hope', 'Hopes'], ['fear', 'Fears']].map(([k, l]) => { const ns = S.notes.filter(n => (n.kind || 'hope') === k);
      return `<section class="tcol ${k}"><div class="thead"><span class="tname" style="cursor:default">${l}</span><span class="n">${ns.length}</span></div><div class="tbody">${ns.map(n => noteHTML(n, {del:true, tick:true})).join('') || `<p class="mute" style="margin:0">No ${l.toLowerCase()} yet.</p>`}</div></section>`; }).join('');
    return;
  }
  if (m.phase === 'post') {
    w.className = 'wall';
    w.innerHTML = S.notes.length ? S.notes.map(n => noteHTML(n, {del:true})).join('') : `<div class="empty"><div><b>Waiting for the first note…</b>Scan the QR code on the right with a phone camera to post one.</div></div>`;
    return;
  }
  if (m.phase === 'results') { renderResults(w); return; }
  w.className = 'tcols';
  const cols = [{id:'', name:'Not sorted yet'}, ...m.themes];
  const voting = m.phase === 'vote';
  w.innerHTML = cols.map(t => {
    const ns = S.notes.filter(n => (n.theme || '') === t.id); if (voting && !t.id && !ns.length) return '';
    const sorted = voting && m.reveal ? [...ns].sort((a, b) => (S.tally[b.id] || 0) - (S.tally[a.id] || 0)) : ns;
    return `<section class="tcol${t.id ? '' : ' unsorted'}" data-theme="${esc(t.id)}"><div class="thead">${t.id && !voting ? `<button type="button" class="tname" data-rename="${esc(t.id)}" data-tip="Click to rename this theme.">${esc(t.name)}</button>` : `<span class="tname" style="cursor:default">${esc(t.name)}</span>`}<span class="n">${ns.length}</span>${t.id && !voting ? `<button type="button" class="tx" data-deltheme="${esc(t.id)}" aria-label="Delete theme ${esc(t.name)}" data-tip="Delete this theme. Its notes go back to Not sorted yet.">×</button>` : ''}</div>
      <div class="tbody">${sorted.map(n => noteHTML(n, {drag:!voting, votes:voting && m.reveal, del:!voting, tick:true})).join('')}</div></section>`;
  }).join('');
}
function ranked() { return [...S.notes].map(n => ({n, v:S.tally[n.id] || 0})).sort((a, b) => b.v - a.v || a.n.at - b.n.at); }
function renderResults(w) {
  const r = ranked(), total = r.reduce((s, x) => s + x.v, 0);
  const themes = [{id:'', name:'Not sorted'}, ...S.meta.themes].map(t => ({t, v:S.notes.filter(n => (n.theme || '') === t.id).reduce((s, n) => s + (S.tally[n.id] || 0), 0)})).filter(x => x.v).sort((a, b) => b.v - a.v);
  w.className = '';
  w.innerHTML = r.length ? `${themes.length ? `<div class="themesum">${themes.map(x => `<span>${esc(x.t.name)}: ${plural(x.v, 'vote')}</span>`).join('')}</div>` : ''}
    <div class="results">${r.slice(0, 15).map((x, i) => `<div class="rrow"><span class="rank">${i + 1}</span>${noteHTML(x.n)}<span class="rbar"><b>${x.v}</b><span>${total ? Math.round(x.v / total * 100) : 0}% of votes${x.n.theme ? ` · ${esc(themeName(x.n.theme))}` : ''}</span></span></div>`).join('')}</div>
    ${r.length > 15 ? `<p class="hint">${r.length - 15} more notes are in the spreadsheet download.</p>` : ''}` : `<div class="empty"><div><b>No notes yet</b>Go back to the first round to collect some.</div></div>`;
}
function drawQR() {
  const el = $('#f-qr'); if (!el) return;
  if (!window.qrcode) { setTimeout(drawQR, 300); return; }
  const qr = window.qrcode(0, 'M'); qr.addData(joinUrl()); qr.make();
  el.innerHTML = qr.createSvgTag({cellSize:6, margin:1, scalable:true});
}

/* phone view */
function renderPhone(phaseChanged) {
  const m = S.meta;
  if (!$('#ph') || phaseChanged) {
    const base = `<div id="ph"><p class="pclock" id="p-clock" hidden></p><header class="btop"><div class="topline"><span>Workshop board · ${esc(code)}</span><span id="p-act"></span></div><h1 class="sw" id="p-q"></h1></header><div class="pwrap" id="p-body"></div></div>`;
    if (!$('#ph')) $('#app').innerHTML = base;
    const body = $('#p-body');
    if (m.phase === 'post') {
      const act = m.activity || 'free';
      const nameField = `<label for="p-name">Your name (optional)</label><input id="p-name" maxlength="30" autocomplete="given-name" value="${esc(store.get('board-name', ''))}">`;
      const swatches = `<div class="swatches" role="group" aria-label="Note colour">${COLORS.map(c => `<button type="button" data-color="${c}" style="--c:${c}" aria-pressed="${c === pColor}" aria-label="Colour ${c}"></button>`).join('')}</div>`;
      const field = {
        free:`<label for="p-text">Your note</label><textarea id="p-text" maxlength="200" placeholder="One idea per note" style="--c:${esc(pColor)}"></textarea>${swatches}`,
        hopes:`<span style="font-size:14px;font-weight:700">This is a\u2026</span><div class="kindpick" role="group" aria-label="Hope or fear"><button type="button" data-kind="hope" aria-pressed="${pKind === 'hope'}" style="--c:${KIND_COLORS.hope}">Hope</button><button type="button" data-kind="fear" aria-pressed="${pKind === 'fear'}" style="--c:${KIND_COLORS.fear}">Fear</button></div>
          <label for="p-text">Your note</label><textarea id="p-text" maxlength="200" placeholder="One hope or fear per note" style="--c:${KIND_COLORS[pKind]}"></textarea>`,
        hmw:`<label for="p-text" class="hmwlab">How might we\u2026</label><textarea id="p-text" maxlength="150" placeholder="\u2026make impact easier to record" style="--c:${esc(pColor)}"></textarea>
          <label for="p-so">\u2026so that (optional)</label><input id="p-so" maxlength="60" placeholder="researchers see their own impact">${swatches}`,
        crazy8:`<p class="c8" id="p-c8"></p><label for="p-text">Your idea</label><textarea id="p-text" maxlength="120" placeholder="Quick and rough is fine" style="--c:${esc(pColor)}"></textarea>`
      }[act];
      body.innerHTML = `<form class="compose" id="f-post">${nameField}${field}
          <button type="submit" class="btn pri big">${act === 'crazy8' ? 'Add idea' : 'Post note'}</button><p class="pcount" id="p-count"></p></form>
        <h2>Your ${act === 'crazy8' ? 'ideas' : 'notes'}</h2><div class="mylist" id="p-mine"></div>`;
    } else if (m.phase === 'sort') {
      body.innerHTML = `<p class="wait">Posting has closed. The facilitator is sorting the notes into themes on the big screen. Voting comes next.</p><div id="p-themes"></div>`;
    } else if (m.phase === 'vote') {
      body.innerHTML = `<p class="left" id="p-left" aria-live="polite"></p><p class="mute" style="margin:0">Tap + to give a note one of your dots. You can put more than one on the same note.</p><div id="p-vote"></div>`;
    } else {
      body.innerHTML = `<p class="wait">Voting has closed. Here's how the room voted:</p><div class="results" id="p-res" style="margin-top:14px"></div>`;
    }
  }
  $('#p-q').textContent = m.prompt; $('#p-act').textContent = (ACTS[m.activity] || ACTS.free).name;
  if (m.phase === 'post') {
    $('#p-count').textContent = `${plural(S.notes.length, 'note')} on the board so far.`;
    const mine = S.notes.filter(n => n.mine);
    if (m.activity === 'crazy8' && $('#p-c8')) { const left = 8 - mine.length; $('#p-c8').textContent = left > 0 ? `Idea ${mine.length + 1} of 8` : 'All 8 ideas in. Nice!'; const btn = $('#f-post button[type=submit]'); if (btn && !$('#p-text').dataset.editing) btn.disabled = left <= 0; }
    $('#p-mine').innerHTML = mine.length ? mine.map(n => `<div class="note" style="--c:${esc(n.color)};--r:${tilt(n.id)}deg" data-id="${esc(n.id)}"><span>${esc(n.text)}</span><span class="acts2"><button type="button" data-edit="${esc(n.id)}">Edit</button><button type="button" data-del="${esc(n.id)}">Delete</button></span></div>`).join('') : '<p class="mute" style="margin:0">Nothing yet. Your notes will show up here.</p>';
  } else if (m.phase === 'sort') {
    const cols = [{id:'', name:'Not sorted yet'}, ...m.themes];
    $('#p-themes').innerHTML = cols.map(t => { const ns = S.notes.filter(n => (n.theme || '') === t.id); return ns.length ? `<div class="vtheme"><h3>${esc(t.name)} (${ns.length})</h3><div class="mylist">${ns.map(n => noteHTML(n, {mine:true})).join('')}</div></div>` : ''; }).join('');
  } else if (m.phase === 'vote') {
    renderPhoneVotes();
  } else {
    const r = ranked();
    $('#p-res').innerHTML = r.slice(0, 10).map((x, i) => `<div class="rrow"><span class="rank">${i + 1}</span>${noteHTML(x.n, {mine:true})}<span class="rbar"><b>${x.v}</b></span></div>`).join('') || '<p class="mute">No notes were posted.</p>';
  }
}
function renderPhoneVotes() {
  const m = S.meta, left = m.votesPer - myVotes.length;
  $('#p-left').textContent = left > 0 ? `You have ${left} of ${plural(m.votesPer, 'dot')} left` : `All ${plural(m.votesPer, 'dot')} used. Tap − to move one.`;
  const cols = [...m.themes, {id:'', name:m.themes.length ? 'Other notes' : 'All notes'}];
  $('#p-vote').innerHTML = cols.map(t => {
    const ns = S.notes.filter(n => (n.theme || '') === t.id); if (!ns.length) return '';
    return `<div class="vtheme"><h3>${esc(t.name)}</h3>${ns.map(n => { const mineN = myVotes.filter(v => v === n.id).length;
      return `<div class="vrow">${noteHTML(n, {votes:m.reveal})}<div class="vbtns"><button type="button" data-minus="${esc(n.id)}" aria-label="Take a dot off" ${mineN ? '' : 'disabled'}>−</button><b aria-label="Your dots on this note">${mineN}</b><button type="button" class="plus" data-plus="${esc(n.id)}" aria-label="Add a dot" ${left > 0 ? '' : 'disabled'}>+</button></div></div>`; }).join('')}</div>`;
  }).join('') || '<p class="mute">No notes to vote on yet.</p>';
}
function sendVotes() {
  clearTimeout(voteTimer);
  voteTimer = setTimeout(async () => { try { await api.post({action:'vote', votes:myVotes}); } catch (e) { toast(errText(e)); } voteTimer = null; refresh(true); }, 450);
}

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('button, a[data-act]'); if (!t) return;
  if (t.dataset.color) { pColor = t.dataset.color; store.set('board-color', pColor); $$('.swatches button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.color === pColor))); $('#p-text').style.setProperty('--c', pColor); return; }
  if (t.dataset.plus) { if (myVotes.length < S.meta.votesPer) { myVotes.push(t.dataset.plus); renderPhoneVotes(); sendVotes(); } return; }
  if (t.dataset.minus) { const i = myVotes.lastIndexOf(t.dataset.minus); if (i >= 0) { myVotes.splice(i, 1); renderPhoneVotes(); sendVotes(); } return; }
  if (t.dataset.phase) { if (t.dataset.phase !== S.meta.phase) { await call({action:'admin', patch:{phase:t.dataset.phase}}); } return; }
  if (t.dataset.del) { try { await call({action:'delete', id:t.dataset.del}); toast('Note removed.'); } catch (err) {} return; }
  if (t.dataset.edit) { const n = S.notes.find(x => x.id === t.dataset.edit); if (!n) return; const ta = $('#p-text'); ta.value = n.text; ta.dataset.editing = n.id; ta.focus(); $('#f-post button[type=submit]').textContent = 'Save changes'; return; }
  if (t.dataset.done) { try { await call({action:'done', id:t.dataset.done}); } catch (err) {} return; }
  if (t.dataset.kind) { pKind = t.dataset.kind; $$('.kindpick button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === pKind))); $('#p-text').style.setProperty('--c', KIND_COLORS[pKind]); return; }
  if (t.dataset.deltheme) { const themes = S.meta.themes.filter(x => x.id !== t.dataset.deltheme); await call({action:'admin', patch:{themes}}); return; }
  if (t.dataset.rename) { startRename(t); return; }
  switch (t.dataset.act) {
    case 'copylink': try { await navigator.clipboard.writeText(location.href); toast('Facilitator link copied. Keep it private: it lets anyone run the board.'); } catch (err) { toast('Copy this page\'s address from the address bar.'); } break;
    case 'editq': editing = true; $('#f-q').innerHTML = `<form class="qedit" id="f-q-form"><input id="q-in" maxlength="160" value="${esc(S.meta.prompt)}" aria-label="Question"><button type="submit" class="btn pri">Save</button><button type="button" class="btn" data-act="cancelq">Cancel</button></form>`; $('#q-in').focus(); $('#q-in').select(); break;
    case 'cancelq': editing = false; render(); break;
    case 'clear': if (!confirmClear) { confirmClear = true; toast('Click "Clear the board" again to remove every note and vote.'); setTimeout(() => confirmClear = false, 5000); break; } confirmClear = false; await call({action:'clear'}); toast('Board cleared.'); break;
    case 'examples': await addExamples(); break;
    case 'timer': { const on = S.meta.timer && S.meta.timer.endsAt > Date.now() + clockOffset; await call({action:'admin', patch:{timer:on ? null : {secs:+$('#t-min').value * 60}}}); toast(on ? 'Timer stopped.' : 'Timer started on every screen.'); break; }
    case 'copyres': try { await navigator.clipboard.writeText(resultsText()); toast('Results copied.'); } catch (err) { toast("This browser wouldn't copy. Use Download spreadsheet instead."); } break;
    case 'csv': downloadCSV(); break;
  }
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id === 'f-post') {
    const ta = $('#p-text'), text = ta.value.trim(); if (!text) { ta.focus(); return; }
    const name = $('#p-name').value.trim(); store.set('board-name', name);
    let full = text; const act = S.meta.activity || 'free';
    if (act === 'hmw' && !ta.dataset.editing) { const so = ($('#p-so') || {}).value ? $('#p-so').value.trim() : ''; full = 'How might we ' + text.replace(/^(how might we|hmw)\s*/i, '').replace(/[?.!\s]+$/, '') + (so ? ', so that ' + so.replace(/^so that\s*/i, '').replace(/[?.!\s]+$/, '') : '') + '?'; }
    const btn = $('#f-post button[type=submit]'); btn.disabled = true;
    try {
      if (ta.dataset.editing) { await call({action:'edit', id:ta.dataset.editing, text}); delete ta.dataset.editing; btn.textContent = act === 'crazy8' ? 'Add idea' : 'Post note'; toast('Note updated.'); }
      else { await call({action:'post', text:full, name, kind:pKind, color:act === 'crazy8' ? COLORS[S.notes.filter(n => n.mine).length % COLORS.length] : pColor}); toast('Posted! It is on the big screen.'); }
      ta.value = ''; if ($('#p-so')) $('#p-so').value = ''; ta.focus();
    } catch (err) {} finally { btn.disabled = false; if (S && S.meta.activity === 'crazy8') renderPhone(false); }
  }
  if (e.target.id === 'f-theme') { const v = $('#t-new').value.trim(); if (!v) return; $('#t-new').value = ''; await call({action:'admin', patch:{themes:[...S.meta.themes, {id:rid(6), name:v}]}}); }
  if (e.target.id === 'f-q-form') { const v = $('#q-in').value.trim(); editing = false; if (v) await call({action:'admin', patch:{prompt:v}}); else render(); }
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 's-vp') await call({action:'admin', patch:{votesPer:+t.value}});
  if (t.id === 's-act') await call({action:'admin', patch:{activity:t.value}});
  if (t.id === 's-names') await call({action:'admin', patch:{names:t.checked}});
  if (t.id === 's-reveal') await call({action:'admin', patch:{reveal:t.checked}});
});
function startRename(btn) {
  const id = btn.dataset.rename, th = S.meta.themes.find(x => x.id === id); if (!th) return;
  editing = true;
  const inp = document.createElement('input'); inp.value = th.name; inp.maxLength = 40; inp.setAttribute('aria-label', 'Theme name'); btn.replaceWith(inp); inp.focus(); inp.select();
  let done = false;
  const finish = async save => { if (done) return; done = true; editing = false; const v = inp.value.trim();
    if (save && v && v !== th.name) await call({action:'admin', patch:{themes:S.meta.themes.map(x => x.id === id ? {...x, name:v} : x)}}); else render(); };
  inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); finish(true); } if (ev.key === 'Escape') finish(false); });
  inp.addEventListener('blur', () => finish(true));
}

/* drag notes between theme columns (facilitator, sorting round) */
document.addEventListener('pointerdown', e => {
  if (!isFac() || S.meta.phase !== 'sort' || e.button > 0) return;
  const el = e.target.closest('.tcol .note'); if (!el || e.target.closest('.x')) return;
  gdrag = {el, id:el.dataset.id, sx:e.clientX, sy:e.clientY, fl:null};
});
document.addEventListener('pointermove', e => {
  if (!gdrag) return;
  if (!gdrag.fl) { if (Math.hypot(e.clientX - gdrag.sx, e.clientY - gdrag.sy) < 6) return; editing = true; gdrag.fl = gdrag.el.cloneNode(true); gdrag.fl.classList.add('floater'); gdrag.fl.classList.remove('pop'); document.body.appendChild(gdrag.fl); gdrag.el.classList.add('drag'); }
  gdrag.fl.style.left = e.clientX + 'px'; gdrag.fl.style.top = e.clientY + 'px';
  $$('.tcol').forEach(c => c.classList.remove('over')); const under = document.elementFromPoint(e.clientX, e.clientY); const col = under && under.closest('.tcol'); if (col) col.classList.add('over');
});
document.addEventListener('pointerup', async e => {
  if (!gdrag) return; const g = gdrag; gdrag = null;
  if (!g.fl) return; g.fl.remove(); editing = false; $$('.tcol').forEach(c => c.classList.remove('over'));
  const under = document.elementFromPoint(e.clientX, e.clientY); const col = under && under.closest('.tcol');
  const n = S.notes.find(x => x.id === g.id);
  if (col && n && (n.theme || '') !== col.dataset.theme) { n.theme = col.dataset.theme; renderWall(); try { await call({action:'move', id:g.id, theme:col.dataset.theme}); } catch (err) {} }
  else renderWall();
});
document.addEventListener('pointercancel', () => { if (gdrag && gdrag.fl) gdrag.fl.remove(); gdrag = null; editing = false; });

/* ---------- examples, results export ---------- */
async function addExamples() {
  const btn = $('[data-act="examples"]'); btn.disabled = true;
  try {
    if (S.meta.phase === 'vote') {
      const ids = S.notes.map(n => n.id); if (!ids.length) { toast('Add some notes first.'); return; }
      for (let i = 0; i < 8; i++) { const picks = Array.from({length:S.meta.votesPer}, () => ids[Math.floor(Math.random() ** 1.8 * ids.length)]); await api.post({action:'vote', pid:'example-' + i, votes:picks}); }
      toast('Added votes from 8 pretend participants.');
    } else {
      const wasPost = S.meta.phase === 'post';
      const act = S.meta.activity || 'free', list = EX[act] || EX.free;
      const pick = act === 'crazy8' ? list : [...list].sort(() => Math.random() - .5).slice(0, 8);
      for (const [text, name, kind] of pick) { await api.post({action:'post', pid:'example-' + (act === 'crazy8' ? name : rid(4)), text, name, kind, color:COLORS[Math.floor(Math.random() * COLORS.length)]}); if (wasPost) { await refresh(true); await sleep(250); } }
      toast('Added 8 example notes from pretend participants.');
    }
  } catch (e) { toast(errText(e)); } finally { btn.disabled = false; await refresh(true); }
}
function resultsText() {
  const r = ranked();
  return `${S.meta.prompt}\n\n` + r.map((x, i) => `${i + 1}. ${x.n.text} (${plural(x.v, 'vote')})${x.n.theme ? ` [${themeName(x.n.theme)}]` : ''}`).join('\n');
}
function downloadCSV() {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['rank', 'note', 'theme', 'votes', 'name'], ...ranked().map((x, i) => [i + 1, x.n.text, x.n.theme ? themeName(x.n.theme) : '', x.v, x.n.name])];
  const blob = new Blob(['﻿' + rows.map(r => r.map(q).join(',')).join('\n')], {type:'text/csv'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `workshop-board-${code}.csv`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------- timer ---------- */
const fmt = ms => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
setInterval(() => {
  if (!S) return; const tm = S.meta.timer, left = tm ? tm.endsAt - (Date.now() + clockOffset) : -1;
  const fc = $('#f-clock'), pc = $('#p-clock');
  const txt = !tm ? '' : left > 0 ? fmt(left) : "Time's up!";
  if (fc) { fc.textContent = txt; fc.classList.toggle('up', !!tm && left <= 0); fc.classList.toggle('low', left > 0 && left < 30000); }
  if (pc) { pc.hidden = !tm; pc.textContent = tm ? (left > 0 ? `${fmt(left)} left` : "Time's up!") : ''; pc.classList.toggle('up', !!tm && left <= 0); }
  const go = $('#t-go'); if (go) go.textContent = tm && left > 0 ? 'Stop timer' : 'Start timer';
}, 250);

/* ---------- tooltips (hover or keyboard focus on anything with data-tip) ---------- */
const tip = document.createElement('div'); tip.className = 'tip'; tip.id = 'tip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip);
let tipT = null, tipEl = null;
function showTip(el) {
  const text = el.dataset.tip; if (!text) return; tipEl = el; tip.textContent = text; tip.classList.add('on'); el.setAttribute('aria-describedby', 'tip');
  const r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight; let y = r.bottom + 10; if (y + th > innerHeight - 8) y = r.top - th - 10;
  tip.style.left = Math.min(Math.max(8, r.left + r.width / 2 - tw / 2), innerWidth - tw - 8) + 'px'; tip.style.top = Math.max(8, y) + 'px';
}
function hideTip() { clearTimeout(tipT); if (tipEl) tipEl.removeAttribute('aria-describedby'); tipEl = null; tip.classList.remove('on'); }
document.addEventListener('pointerover', e => { if (e.pointerType === 'touch' || gdrag) return; const el = e.target.closest('[data-tip]'); if (el === tipEl) return; hideTip(); if (el) tipT = setTimeout(() => showTip(el), 300); });
document.addEventListener('pointerout', e => { const el = e.target.closest('[data-tip]'); if (el && !el.contains(e.relatedTarget)) hideTip(); });
document.addEventListener('focusin', e => { const el = e.target.closest('[data-tip]'); if (el && e.target.matches(':focus-visible')) showTip(el); });
document.addEventListener('focusout', hideTip);
document.addEventListener('pointerdown', hideTip, true);
addEventListener('scroll', hideTip, true);

boot();
})();
