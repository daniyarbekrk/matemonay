/* MatemOnay journal (teacher only): the old single-file app, now with its data in Firebase.
   Provides the db / user / downloads interface that journal.html expects, after the teacher has signed in. */
import { backend, errText } from './backend.js';

const COLS = ['app', 'tests', 'results', 'ctrl', 'unt', 'lit2'];
const fcol = c => 'm_' + c;

/* Firestore has no nested arrays: wrap them on the way in, unwrap on the way out */
function enc(v) {
  if (Array.isArray(v)) return v.map(x => Array.isArray(x) ? {__na: enc(x)} : enc(x));
  if (v && typeof v === 'object') { const o = {}; for (const k in v) if (v[k] !== undefined) o[k] = enc(v[k]); return o; }
  return v;
}
function dec(v) {
  if (Array.isArray(v)) return v.map(dec);
  if (v && typeof v === 'object') {
    const ks = Object.keys(v);
    if (ks.length === 1 && ks[0] === '__na' && Array.isArray(v.__na)) return dec(v.__na);
    const o = {}; for (const k of ks) o[k] = dec(v[k]); return o;
  }
  return v;
}
const clone = o => JSON.parse(JSON.stringify(o));
function deepMerge(a, b) {
  for (const k in b) {
    const v = b[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) deepMerge(a[k], v);
    else a[k] = clone(v);
  }
}
const normErr = e => { if (e && e.code === 'resource-exhausted') e.code = 'resource_exhausted'; return e; };

/* ------------------------------------------------------------------ tiny UI (independent of the app's CSS) */
const css = document.createElement('style');
css.textContent = `
.jg-ov{position:fixed;inset:0;z-index:9999;background:#f3f6fb;display:flex;align-items:center;justify-content:center;padding:18px;font-family:Manrope,system-ui,sans-serif}
.jg-box{background:#fff;border:1px solid #dde3ee;border-radius:16px;padding:26px 24px;width:100%;max-width:380px;box-shadow:0 10px 40px rgba(20,40,80,.08)}
.jg-box h2{margin:0 0 4px;font-size:22px;color:#14213d}.jg-box p{margin:0 0 14px;color:#5b6678;font-size:14px}
.jg-box label{display:block;font-size:13px;font-weight:600;margin:12px 0 4px;color:#33405a}
.jg-box input{width:100%;box-sizing:border-box;padding:11px 12px;border:1px solid #c9d2e2;border-radius:10px;font-size:16px;font-family:inherit}
.jg-box button{width:100%;margin-top:18px;padding:12px;border:0;border-radius:10px;background:#2a6fd6;color:#fff;font-size:16px;font-weight:700;cursor:pointer;font-family:inherit}
.jg-err{background:#fde8e8;color:#9b1c1c;border-radius:9px;padding:9px 11px;font-size:14px;margin-bottom:10px}
.jx{display:flex;flex-direction:column;gap:7px;padding:14px 8px 0;margin-top:10px;border-top:1px solid #e3e7f1}
.jx a,.jx button{font:600 13px/1.2 Manrope,system-ui,sans-serif;text-align:center;padding:10px 11px;border-radius:9px;border:1px solid #c9d2e2;background:#fff;color:#1b3a6b;cursor:pointer;text-decoration:none;white-space:nowrap}
.jx button.jp{background:#2a6fd6;border-color:#2a6fd6;color:#fff}
.jx button:disabled{opacity:.6;cursor:default}
.jg-toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);background:#14213d;color:#fff;padding:12px 16px;border-radius:12px;font:500 14px/1.45 Manrope,system-ui,sans-serif;z-index:10000;max-width:min(560px,92vw);box-shadow:0 8px 30px rgba(0,0,0,.25);white-space:pre-line}
`;
document.head.appendChild(css);

function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  for (const k in (attrs || {})) { if (k.startsWith('on')) n[k] = attrs[k]; else if (attrs[k] != null) n.setAttribute(k, attrs[k]); }
  kids.flat().forEach(c => c != null && n.append(c.nodeType ? c : document.createTextNode(c)));
  return n;
}
let toastT = null;
function toast(text, ms = 6000) {
  document.querySelectorAll('.jg-toast').forEach(n => n.remove());
  const t = el('div', {class: 'jg-toast', role: 'status'}, text);
  document.body.append(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), ms);
}

/* ------------------------------------------------------------------ boot */
let be, started = false, overlay = null, lastErr = null, pendingW = 0;
const ping = () => { try { window.dispatchEvent(new Event('localchange')); } catch (e) {} };

function showLogin(text) {
  overlay && overlay.remove();
  const em = el('input', {type: 'email', id: 'jg-em', autocomplete: 'username', value: localStorage.getItem('mo_t_email') || (be.mock ? 'teacher@demo.kz' : '')});
  const pw = el('input', {type: 'password', id: 'jg-pw', autocomplete: 'current-password'});
  const er = el('div', {class: 'jg-err', style: 'display:none'});
  const go = async () => {
    er.style.display = 'none';
    try { localStorage.setItem('mo_t_email', em.value.trim()); await be.signIn(em.value.trim(), pw.value); }
    catch (e) { er.textContent = errText(e); er.style.display = ''; }
  };
  pw.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  overlay = el('div', {class: 'jg-ov', id: 'jg-login'}, el('div', {class: 'jg-box'},
    el('h2', null, 'MatemOnay · журнал'), el('p', null, 'Мұғалім аккаунтымен кіріңіз'),
    text ? el('div', {class: 'jg-err'}, text) : null, er,
    el('label', null, 'Пошта'), em, el('label', null, 'Құпиясөз'), pw,
    el('button', {id: 'jg-go', type: 'button', onclick: go}, 'Кіру')));
  document.body.append(overlay);
  (em.value ? pw : em).focus();
}

function start(user) {
  started = true;
  const track = p => { pendingW++; ping(); return p.then(v => { pendingW--; lastErr = null; ping(); return v; }, e => { pendingW--; lastErr = normErr(e); ping(); throw e; }); };
  const snap = (id, d) => ({id, exists: d != null, data: () => d == null ? undefined : dec(d), metadata: {fromCache: false, hasPendingWrites: false}});
  const split = p => { const i = p.indexOf('/'); return [p.slice(0, i), p.slice(i + 1)]; };

  const db = {
    doc(path) {
      const [c, id] = split(path);
      return {
        id, path,
        get: () => be.store.get(fcol(c), id).then(d => snap(id, d)),
        set: data => {
          if (!data || typeof data !== 'object' || Array.isArray(data)) return Promise.reject({code: 'invalid_argument'});
          return track(be.store.set(fcol(c), id, enc(data)));
        },
        update: data => track((async () => {
          const cur = await be.store.get(fcol(c), id);
          if (cur == null) throw {code: 'not_found'};
          const m = dec(cur); deepMerge(m, data); await be.store.set(fcol(c), id, enc(m));
        })()),
        delete: () => track(be.store.del(fcol(c), id)),
      };
    },
    collection(c) {
      return {
        onSnapshot(next, err) {
          return be.store.listen(fcol(c), rows => next({docs: rows.map(r => snap(r.id, r.data)), size: rows.length, empty: !rows.length, metadata: {fromCache: false, hasPendingWrites: false}}),
            e => { if (err) err(e); });
        }
      };
    }
  };
  const userCap = {can: () => true, canEdit: () => true, isOwner: () => true, id: () => Promise.resolve(user.uid)};
  const downloads = {
    save(x) {
      return new Promise((res, rej) => {
        try {
          const name = x.filename, data = typeof x.data === 'string' ? x.data : JSON.stringify(x.data);
          const mime = /\.csv$/i.test(name) ? 'text/csv;charset=utf-8' : /\.json$/i.test(name) ? 'application/json' : 'text/plain';
          const u = URL.createObjectURL(new Blob([data], {type: mime}));
          const a = el('a', {href: u, download: name, style: 'display:none'}); document.body.append(a); a.click();
          setTimeout(() => { URL.revokeObjectURL(u); a.remove(); }, 1500);
          if (/\.json$/i.test(name)) { try { localStorage.setItem('mo_last_backup', new Date().toISOString()); } catch (e) {} }
          res({status: 'saved'});
        } catch (e) { rej({code: 'failed'}); }
      });
    }
  };
  window.__jstatus = () => {
    if (lastErr) return {text: 'Сақталмады: ' + errText(lastErr) + '. Байланысты тексеріңіз', cls: 'ro'};
    if (pendingW) return {text: 'Сақталуда…', cls: 'ok'};
    return {text: 'Онлайн · барлық өзгеріс сервер дерекқорына сақталады', cls: 'ok'};
  };
  window.__claudeProvide({db, user: userCap, downloads});
  addTopbar();
  ping();
}

/* ------------------------------------------------------------------ topbar actions */
function addTopbar() {
  const side = document.getElementById('side');
  if (!side || document.getElementById('jx')) return;
  const pub = el('button', {class: 'jp', id: 'jx-pub', type: 'button', onclick: publish, title: 'Әр оқушының өз нәтижесі, қателері және тақырып картасы оның аккаунтына жарияланады'}, 'Оқушыларға жариялау');
  const bar = el('div', {class: 'jx', id: 'jx'},
    pub, el('a', {href: 'admin.html', id: 'jx-admin'}, 'Онлайн тесттер · аккаунттар'),
    el('button', {id: 'jx-out', type: 'button', onclick: () => be.signOutUser()}, 'Шығу'));
  const f = document.getElementById('sideF');
  if (f) f.after(bar); else side.append(bar);
}

/* publish every student's own page data: pub/<uid> (readable only by that student) */
async function publish() {
  const btn = document.getElementById('jx-pub');
  if (!window.__buildPub) { toast('Журнал әлі жүктелмеді'); return; }
  btn.disabled = true; const old = btn.textContent; btn.textContent = 'Жариялануда…';
  try {
    const data = window.__buildPub(), roster = window.__roster();
    if (!roster.length) { toast('Журнал бос: алдымен «Баптау → Көшірме» арқылы деректерді қалпына келтіріңіз'); return; }
    const users = await be.listUsers();
    const byName = {}; roster.forEach(s => { byName[s.name.trim().toLowerCase()] = s.id; });
    let n = 0; const miss = new Set(roster.map(s => s.id)); const orphan = [];
    for (const u of users) {
      const rid = u.rid && data[u.rid] ? u.rid : byName[String(u.name || '').trim().toLowerCase()];
      if (!rid || !data[rid]) { orphan.push(u.name); continue; }
      if (!u.rid) await be.setUser(u.uid, {...u, rid});
      await be.store.set('pub', u.uid, {...data[rid], rid, updated: Date.now()});
      miss.delete(rid); n++;
    }
    const noAcc = roster.filter(s => miss.has(s.id) && s.math).map(s => s.short || s.name);
    toast('Жарияланды: ' + n + ' оқушы.' + (noAcc.length ? '\nАккаунты жоқ: ' + noAcc.join(', ') + ' («Онлайн тесттер → Оқушылар»).' : '') + (orphan.length ? '\nТізімде табылмады: ' + orphan.join(', ') : ''), 9000);
  } catch (e) { toast('Жарияланбады: ' + errText(e)); }
  finally { btn.disabled = false; btn.textContent = old; }
}

(async function () {
  try { be = await backend(); }
  catch (e) { document.body.append(el('div', {class: 'jg-ov'}, el('div', {class: 'jg-box'}, el('h2', null, 'Байланыс жоқ'), el('p', null, 'Сервермен байланыс орнатылмады: ' + errText(e))))); return; }
  /* one entry link: everybody signs in on index.html; teacher is sent here automatically */
  const sso = !be.mock || /[?&]sso=1/.test(location.search);
  const toLogin = () => location.replace('index.html' + location.search);
  be.onAuth(async u => {
    if (u && u.uid === be.teacherUid) { overlay && overlay.remove(); overlay = null; if (!started) start(u); return; }
    if (u) { if (sso) { toLogin(); return; } await be.signOutUser(); showLogin('Бұл аккаунт мұғалім аккаунты емес.'); return; }
    if (sso) { toLogin(); return; }
    if (started) { location.reload(); return; }
    showLogin();
  });
})();
