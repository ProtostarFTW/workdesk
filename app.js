// Work Desk phone app: Today and Daily Sheet, synced through Harshal's Google Sheet (cloud/Code.gs).
// Everything is kept on the phone too, so it opens and works without internet; changes wait and sync later.
'use strict';
{
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const nice = d => new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
const STATUS = ['Done', 'In progress', 'Pending', 'Change'];
const TYPES = ['Reel', 'Drone', 'Sample House', 'Video', 'Campaign'];
const SME = 'Rutvi';
const KEY = 'workdesk-phone-v1';
const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

/* ---------- state kept on the phone ---------- */
let st = { url: '', key: '', pullAt: 0, tasks: {}, clients: {}, outT: {}, outC: {}, last: 0 };
try { Object.assign(st, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { /* first run */ }
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { toast('Phone storage is full', true); } };
let tab = 'Today', day = today();

// First open from the link Work Desk on the PC gives: ...#u=<script url>&k=<key>
const h = new URLSearchParams(location.hash.slice(1));
// The iPhone keeps a home-screen app's storage apart from Safari's. So the link stays in the address bar:
// "Add to Home Screen" saves it, settings included, and the home-screen app reads them when it opens.
if (h.get('u') && h.get('k') && (h.get('u') !== st.url || h.get('k') !== st.key)) { st.url = h.get('u'); st.key = h.get('k'); st.pullAt = 0; keep(); }
const fromLink = s => { const p = new URLSearchParams(String(s).split('#')[1] || ''); return p.get('u') && p.get('k') ? { url: p.get('u'), key: p.get('k') } : null; };
const inSafari = !navigator.standalone && !matchMedia('(display-mode: standalone)').matches;

const tasks = () => Object.values(st.tasks).filter(t => !t.deleted);
const clients = () => Object.values(st.clients).filter(c => !c.deleted && !c.archived);
const nameOf = t => st.clients[t.clientId]?.name || t.clientName || 'Client';

/* ---------- changes ---------- */
function putTask(t) { t.u = Date.now(); st.tasks[t.id] = t; st.outT[t.id] = t; keep(); render(); syncSoon(); }
function clientFor(name) {
  name = name.trim();
  let c = Object.values(st.clients).find(x => !x.deleted && x.name.toLowerCase() === name.toLowerCase());
  if (!c) { c = { id: uid(), name, archived: false, u: Date.now() }; st.clients[c.id] = c; st.outC[c.id] = c; }
  else if (c.archived) { c.archived = false; c.u = Date.now(); st.outC[c.id] = c; }
  return c;
}
async function setStatus(id, to) {
  const t = { ...st.tasks[id] };
  if (t.status === to && to !== 'Change') return;
  if (to === 'Change') {
    const note = await ask('What change is needed?', true);
    if (note === null) return;
    t.changes = [...(t.changes || []), { date: today(), note: note.trim() || 'Change' }];
  }
  if ((to === 'Done' || to === 'Change') && !t.day) t.day = today();
  if ((to === 'Pending' || to === 'In progress') && tab === 'Today' && !t.manual) t.day = null;
  t.status = to; putTask(t);
}

/* ---------- sync ---------- */
let syncing = false, again = false, timer;
const syncSoon = () => { clearTimeout(timer); timer = setTimeout(sync, 800); };
async function sync() {
  if (!st.url || !st.key) return;
  if (syncing) { again = true; return; }
  syncing = true; label('Syncing...');
  const sentT = { ...st.outT }, sentC = { ...st.outC };
  try {
    const res = await fetch(st.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ key: st.key, since: st.pullAt, tasks: Object.values(sentT), clients: Object.values(sentC) }) });
    const r = await res.json();
    if (r.error) throw new Error(r.error);
    // what was sent and not changed again since then is done
    for (const [id, t] of Object.entries(sentT)) if (st.outT[id]?.u === t.u) delete st.outT[id];
    for (const [id, c] of Object.entries(sentC)) if (st.outC[id]?.u === c.u) delete st.outC[id];
    for (const c of r.clients || []) if (!st.outC[c.id] || (c.u || 0) >= st.outC[c.id].u) st.clients[c.id] = c;
    for (const t of r.tasks || []) if (!st.outT[t.id] || (t.u || 0) >= st.outT[t.id].u) st.tasks[t.id] = t;
    st.pullAt = r.now; st.last = Date.now(); keep(); render(); label();
  } catch (e) {
    label(navigator.onLine ? 'Sync problem: ' + e.message : 'Offline', true);
  } finally {
    syncing = false; if (again) { again = false; sync(); }
  }
}
function label(text, bad = false) {
  const el = $('#sync'), n = Object.keys(st.outT).length + Object.keys(st.outC).length;
  el.classList.toggle('bad', bad);
  el.textContent = text || (n ? n + ' change' + (n > 1 ? 's' : '') + ' waiting' : st.last ? 'Synced ' + new Date(st.last).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : 'Not synced yet');
  if (bad && n) el.textContent += ' · ' + n + ' waiting';
}

/* ---------- dialogs ---------- */
function ask(title, input = false, ok = 'Save') {
  return new Promise(res => {
    const m = $('#modal');
    m.innerHTML = `<div class="dlg"><h2>${esc(title)}</h2>${input ? '<input id="dlgIn" style="width:100%">' : ''}<div class="row" style="justify-content:flex-end;margin-top:12px"><button id="dlgNo">Cancel</button><button class="primary" id="dlgOk">${esc(ok)}</button></div></div>`;
    m.hidden = false;
    const f = $('#dlgIn'), close = v => { m.hidden = true; m.innerHTML = ''; res(v); };
    $('#dlgNo').onclick = () => close(null); $('#dlgOk').onclick = () => close(input ? f.value : true);
    if (f) { f.focus(); f.onkeydown = e => { if (e.key === 'Enter') close(f.value); }; }
  });
}
let tt;
function toast(msg, bad = false) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('bad', bad); t.hidden = false; clearTimeout(tt); tt = setTimeout(() => t.hidden = true, 3000); }

/* ---------- screens ---------- */
const opts = (list, sel) => list.map(x => `<option ${x === sel ? 'selected' : ''}>${x}</option>`).join('');
const clientInput = () => `<input name="client" list="cl" placeholder="Client name" required autocomplete="off"><datalist id="cl">${clients().map(c => `<option value="${esc(c.name)}">`).join('')}</datalist>`;

function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  if (!st.url || !st.key) return setup();
  if (tab === 'Today') renderToday(); else renderDaily();
}
function setup() {
  $('#main').innerHTML = `<div class="box"><h2 style="margin-top:0">Connect to Work Desk</h2>
  <p class="mute">Open Work Desk on the PC and click "Phone sync". Scan the code with the iPhone camera, or copy the phone link and paste it below. The sync address and key are shown there too.</p>
  <form id="setupForm"><input name="url" placeholder="Paste the phone link, or the sync address" required><input name="key" placeholder="Sync key (not needed with the phone link)"><button class="primary">Connect</button></form></div>`;
}
function renderToday() {
  const d = today(), all = tasks();
  const open = all.filter(t => t.status !== 'Done'), fin = all.filter(t => t.status === 'Done' && t.day === d);
  const total = open.length + fin.length, pct = total ? Math.round(fin.length * 100 / total) : 0;
  const list = [...fin, ...open].sort((a, b) => (a.assigned || '').localeCompare(b.assigned || ''));
  const groups = {};
  for (const t of list) (groups[nameOf(t)] ??= []).push(t);
  $('#main').innerHTML = `${inSafari && h.get('k') ? '<div class="box"><b>Connected.</b> Now tap Share &rarr; <i>Add to Home Screen</i>, so the home-screen app keeps this connection.</div>' : ''}<div class="hero"><h2>${greet()}, Harshal</h2><p>${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
  <div class="bar"><u style="width:${pct}%"></u></div><span class="mute">${fin.length} done · ${open.length} remaining · ${pct}%</span></div>
  <h2>Add work from ${SME}</h2>
  <form id="add" class="box">${clientInput()}<div class="two"><select name="type" aria-label="Work">${opts(TYPES)}</select><input name="count" type="number" inputmode="numeric" min="1" max="50" value="1" aria-label="How many"></div><button class="primary">Add</button></form>
  <h2>Client work</h2>
  ${Object.entries(groups).sort((a, b) => a[0].localeCompare(b[0])).map(([name, g]) => `<div class="box client"><div class="head"><b>${esc(name)}</b><span class="mute">${g.filter(t => t.status === 'Done').length} / ${g.length} done</span></div>
    ${g.map(t => `<div class="item"><div class="top"><div>${esc(t.type)}${t.count > 1 ? ` (x${t.count})` : ''}<small>${t.assigned && t.assigned < d ? 'From ' + nice(t.assigned) : 'Given today'}${t.changes?.length ? ' · Change: ' + esc(t.changes.at(-1).note) : ''}</small></div><button class="ico" data-del="${t.id}" aria-label="Delete">✕</button></div>
    <div class="seg">${STATUS.map(x => `<button data-set="${x}" data-id="${t.id}" class="${x.replace(' ', '')} ${t.status === x ? 'on' : ''}">${x === 'In progress' ? 'Working' : x}</button>`).join('')}</div></div>`).join('')}</div>`).join('') || `<div class="box empty">Add the work ${SME} gives you.</div>`}`;
}
function renderDaily() {
  const list = tasks().filter(t => t.day === day).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  $('#main').innerHTML = `<div class="row"><input type="date" id="day" value="${day}" style="flex:1" aria-label="Day">${day !== today() ? '<button id="toToday">Today</button>' : ''}</div>
  <h2>Write work</h2>
  <form id="daily" class="box">${clientInput()}<div class="two"><select name="type" aria-label="Work">${opts(TYPES)}</select><input name="count" type="number" inputmode="numeric" min="1" max="50" value="1" aria-label="How many"></div>
  <select name="status" aria-label="Status">${opts(STATUS, 'Done')}</select><button class="primary">Add</button></form>
  <h2>${day === today() ? 'Today, ' : ''}${nice(day)}</h2>
  <div class="box">${list.map(t => `<div class="dayrow"><div><b>${esc(nameOf(t))}</b><div class="mute">${esc(t.type)}${t.count > 1 ? ' x' + t.count : ''}${t.changes?.length ? ' · ' + esc(t.changes.at(-1).note) : ''}</div></div>
    <div class="row"><select data-status="${t.id}" class="${t.status.replace(' ', '')}" aria-label="Status">${opts(STATUS, t.status)}</select><button class="ico" data-del="${t.id}" aria-label="Delete">✕</button></div></div>`).join('') || '<div class="empty">No work written for this day.</div>'}</div>`;
}

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b || b.closest('#modal')) return; const x = b.dataset;
  if (x.tab) { tab = x.tab; render(); window.scrollTo(0, 0); }
  else if (x.set) await setStatus(x.id, x.set);
  else if (x.del) { if (await ask('Delete this work entry?', false, 'Delete')) { const t = st.tasks[x.del]; putTask({ id: t.id, deleted: true }); } }
  else if (b.id === 'toToday') { day = today(); render(); }
  else if (b.id === 'syncNow') sync();
});
document.addEventListener('change', e => {
  if (e.target.dataset.status) setStatus(e.target.dataset.status, e.target.value);
  else if (e.target.id === 'day' && e.target.value) { day = e.target.value; render(); }
});
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, v = Object.fromEntries(new FormData(f));
  if (f.id === 'setupForm') {
    const got = fromLink(v.url.trim()) || { url: v.url.trim(), key: v.key.trim() };
    if (!got.key) return toast('Paste the phone link from Work Desk, or fill in the sync key too.', true);
    st.url = got.url; st.key = got.key; st.pullAt = 0; keep(); render(); sync(); return;
  }
  const n = Math.min(50, Math.max(1, parseInt(v.count) || 1));
  let changes = [];
  if (f.id === 'daily' && v.status === 'Change') { const note = await ask('What change is needed?', true); if (note === null) return; changes = [{ date: today(), note: note.trim() || 'Change' }]; }
  const c = clientFor(v.client);
  // every piece of work gets its own row: 3 Reels = Reel, Reel, Reel
  for (let i = 0; i < n; i++) {
    const t = f.id === 'add'
      ? { id: uid(), clientId: c.id, clientName: c.name, type: v.type, count: 1, assigned: today(), status: 'Pending', day: null, changes: [] }
      : { id: uid(), clientId: c.id, clientName: c.name, type: v.type, count: 1, assigned: day, status: v.status, day, manual: true, changes };
    t.u = Date.now(); st.tasks[t.id] = t; st.outT[t.id] = t;
  }
  keep(); render(); syncSoon(); toast(n + ' ' + v.type + (n > 1 ? 's' : '') + ' added for ' + c.name);
});

addEventListener('online', sync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); sync(); } });
setInterval(() => { if (!document.hidden) sync(); }, 30000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

render(); label(); sync();
}
