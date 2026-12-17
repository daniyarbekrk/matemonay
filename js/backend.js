import { CONFIG } from '../config.js';

const SDK_VERSIONS = ['12.12.0', '12.11.0', '10.12.2'];
let SDK = '';
export const isMock = () => !CONFIG.firebase.apiKey || /[?&]mock=1/.test(location.search);
export const email = login => (String(login).includes('@') ? String(login).trim().toLowerCase() : String(login).trim().toLowerCase() + '@' + CONFIG.emailDomain);
const sid = (tid, uid) => tid + '_' + uid;

/* ====================================================== MOCK (localStorage, for offline demo/tests) */
function mockBackend() {
  const KEY = 'mo_mock_v1', TEACHER = 'TEACHER';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { return null; } };
  let S = load() || {users: {}, secrets: {}, tests: {}, keys: {}, starts: {}, subs: {}, accounts: {'teacher@demo.kz': {pw: 'teacher', uid: TEACHER}}, cur: null};
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));
  const refresh = () => { S = load() || S; };
  const cbs = [];
  const fire = () => { const u = S.cur ? {uid: S.cur, email: Object.keys(S.accounts).find(e => S.accounts[e].uid === S.cur)} : null; cbs.forEach(c => c(u)); };
  const me = () => S.cur;
  const isT = () => S.cur === TEACHER;
  const deny = () => { throw new Error('permission-denied'); };
  const clone = o => o === undefined ? undefined : JSON.parse(JSON.stringify(o));
  return {
    mock: true, teacherUid: TEACHER,
    onAuth(cb) { cbs.push(cb); setTimeout(() => { refresh(); fire(); }, 0); },
    async signIn(login, pw) {
      refresh();
      const a = S.accounts[email(login)];
      if (!a || a.pw !== pw) throw Object.assign(new Error('auth/invalid-credential'), {code: 'auth/invalid-credential'});
      S.cur = a.uid; save(); fire();
    },
    async signOutUser() { S.cur = null; save(); fire(); },
    async createAccount(login, pw) {
      refresh(); if (!isT()) deny();
      const e = email(login);
      if (S.accounts[e]) throw Object.assign(new Error('auth/email-already-in-use'), {code: 'auth/email-already-in-use'});
      const uid = 'u' + Math.random().toString(36).slice(2, 10);
      S.accounts[e] = {pw, uid}; save(); return uid;
    },
    async getUser(uid) { refresh(); if (!isT() && me() !== uid) deny(); return clone(S.users[uid]) || null; },
    async listUsers() { refresh(); if (!isT()) deny(); return Object.entries(S.users).map(([uid, v]) => ({uid, ...clone(v)})); },
    async setUser(uid, d) { refresh(); if (!isT()) deny(); S.users[uid] = clone(d); save(); },
    async setSecret(uid, d) { refresh(); if (!isT()) deny(); S.secrets[uid] = clone(d); save(); },
    async listSecrets() { refresh(); if (!isT()) deny(); return Object.entries(S.secrets).map(([uid, v]) => ({uid, ...clone(v)})); },
    async listTests() { refresh(); if (!me()) deny(); return Object.entries(S.tests).map(([id, v]) => ({id, ...clone(v)})); },
    async saveTest(id, d) { refresh(); if (!isT()) deny(); S.tests[id] = {...(S.tests[id] || {}), ...clone(d)}; save(); },
    async getKey(id) {
      refresh(); const t = S.tests[id];
      if (!isT() && !(me() && t && t.status === 'closed')) deny();
      return clone(S.keys[id]) || null;
    },
    async saveKey(id, d) { refresh(); if (!isT()) deny(); S.keys[id] = clone(d); save(); },
    async getStart(tid, uid) { refresh(); if (!isT() && me() !== uid) deny(); return clone(S.starts[sid(tid, uid)]) || null; },
    async createStart(tid, uid) {
      refresh(); if (me() !== uid || !S.users[uid]) deny();
      if (S.starts[sid(tid, uid)]) deny();
      { const t0 = S.tests[tid]; if (t0 && t0.only && t0.only.length && !t0.only.includes(uid)) deny(); }
      S.starts[sid(tid, uid)] = {tid, uid, startedAt: Date.now()}; save(); return clone(S.starts[sid(tid, uid)]);
    },
    async listStarts(tid) { refresh(); if (!isT()) deny(); return Object.values(S.starts).filter(x => x.tid === tid).map(clone); },
    async getSub(tid, uid) { refresh(); if (!isT() && me() !== uid) deny(); return clone(S.subs[sid(tid, uid)]) || null; },
    async submit(tid, uid, d) {
      refresh(); const t = S.tests[tid];
      if (me() !== uid || !S.users[uid] || !t || t.status !== 'open') deny();
      if (t.only && t.only.length && !t.only.includes(uid)) deny();
      if (S.subs[sid(tid, uid)]) deny();
      S.subs[sid(tid, uid)] = {...clone(d), tid, uid, submittedAt: Date.now()}; save();
    },
    async listSubs(tid) { refresh(); if (!isT()) deny(); return Object.values(S.subs).filter(x => x.tid === tid).map(clone); },
    async listMySubs(uid) { refresh(); if (!isT() && me() !== uid) deny(); return Object.values(S.subs).filter(x => x.uid === uid).map(clone); },
    async deleteSub(tid, uid) { refresh(); if (!isT()) deny(); delete S.subs[sid(tid, uid)]; delete S.starts[sid(tid, uid)]; save(); },

    // generic document store (journal data: m_* collections, pub/*)
    store: (() => {
      const lis = [];
      const col = c => (S.store = S.store || {}, S.store[c] = S.store[c] || {});
      const notify = c => lis.filter(l => l.c === c).forEach(l => setTimeout(l.f, 0));
      const chk = c => { if (!isT()) { if (c === 'pub') return; deny(); } };
      window.addEventListener('storage', e => { if (e.key === KEY) { refresh(); lis.forEach(l => setTimeout(l.f, 0)); } });
      const rows = c => Object.entries(col(c)).sort((a, b) => a[0].localeCompare(b[0])).map(([id, data]) => ({id, data: clone(data)}));
      return {
        async get(c, id) { refresh(); chk(c); if (c === 'pub' && !isT() && me() !== id) deny(); const d = col(c)[id]; return d === undefined ? null : clone(d); },
        async list(c) { refresh(); chk(c); if (c === 'pub' && !isT()) deny(); return rows(c); },
        async set(c, id, d) { refresh(); if (!isT()) deny(); col(c)[id] = clone(d); save(); notify(c); },
        async merge(c, id, d) { refresh(); if (!isT()) deny(); col(c)[id] = {...(col(c)[id] || {}), ...clone(d)}; save(); notify(c); },
        async del(c, id) { refresh(); if (!isT()) deny(); delete col(c)[id]; save(); notify(c); },
        listen(c, next, err) {
          const l = {c, f: () => { try { refresh(); chk(c); next(rows(c)); } catch (e) { err && err(e); } }};
          lis.push(l); setTimeout(l.f, 0);
          return () => { const i = lis.indexOf(l); if (i >= 0) lis.splice(i, 1); };
        }
      };
    })(),
  };
}

/* ====================================================== FIREBASE */
async function fbBackend() {
  let mods = null, lastErr = null;
  for (const v of SDK_VERSIONS) {
    try {
      const base = 'https://www.gstatic.com/firebasejs/' + v + '/';
      mods = await Promise.all([import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js')]);
      SDK = base; break;
    } catch (e) { lastErr = e; }
  }
  if (!mods) throw lastErr || new Error('network');
  const [{initializeApp, getApp}, A, F] = mods;
  const app = initializeApp(CONFIG.firebase);
  const auth = A.getAuth(app), db = F.getFirestore(app);
  const ms = v => (v && typeof v.toMillis === 'function') ? v.toMillis() : v;
  const fix = o => { if (!o) return o; const r = {...o}; for (const k of ['startedAt', 'submittedAt', 'createdAt']) if (k in r) r[k] = ms(r[k]); return r; };
  const D = (c, id) => F.doc(db, c, id);
  const all = async q => (await F.getDocs(q)).docs.map(d => ({id: d.id, ...fix(d.data())}));
  return {
    mock: false, teacherUid: CONFIG.teacherUid,
    onAuth(cb) { A.onAuthStateChanged(auth, u => cb(u ? {uid: u.uid, email: u.email} : null)); },
    async signIn(login, pw) { await A.signInWithEmailAndPassword(auth, email(login), pw); },
    async signOutUser() { await A.signOut(auth); },
    async createAccount(login, pw) {
      // second app instance: so the teacher stays signed in
      let app2; try { app2 = getApp('secondary'); } catch (e) { app2 = initializeApp(CONFIG.firebase, 'secondary'); }
      const a2 = A.getAuth(app2);
      const cred = await A.createUserWithEmailAndPassword(a2, email(login), pw);
      const uid = cred.user.uid;
      await A.signOut(a2);
      return uid;
    },
    async getUser(uid) { const s = await F.getDoc(D('users', uid)); return s.exists() ? s.data() : null; },
    async listUsers() { return (await all(F.collection(db, 'users'))).map(x => ({uid: x.id, ...x, id: undefined})); },
    async setUser(uid, d) { await F.setDoc(D('users', uid), d); },
    async setSecret(uid, d) { await F.setDoc(D('secrets', uid), d); },
    async listSecrets() { return (await all(F.collection(db, 'secrets'))).map(x => ({uid: x.id, ...x, id: undefined})); },
    async listTests() { return all(F.collection(db, 'tests')); },
    async saveTest(id, d) { await F.setDoc(D('tests', id), d, {merge: true}); },
    async getKey(id) { const s = await F.getDoc(D('keys', id)); return s.exists() ? s.data() : null; },
    async saveKey(id, d) { await F.setDoc(D('keys', id), d); },
    async getStart(tid, uid) { const s = await F.getDoc(D('starts', sid(tid, uid))); return s.exists() ? fix(s.data()) : null; },
    async createStart(tid, uid) {
      await F.setDoc(D('starts', sid(tid, uid)), {tid, uid, startedAt: F.serverTimestamp()});
      const s = await F.getDoc(D('starts', sid(tid, uid)));
      return fix(s.data());
    },
    async listStarts(tid) { return (await all(F.query(F.collection(db, 'starts'), F.where('tid', '==', tid)))); },
    async getSub(tid, uid) { const s = await F.getDoc(D('subs', sid(tid, uid))); return s.exists() ? fix(s.data()) : null; },
    async submit(tid, uid, d) { await F.setDoc(D('subs', sid(tid, uid)), {...d, tid, uid, submittedAt: F.serverTimestamp()}); },
    async listSubs(tid) { return (await all(F.query(F.collection(db, 'subs'), F.where('tid', '==', tid)))); },
    async listMySubs(uid) { return (await all(F.query(F.collection(db, 'subs'), F.where('uid', '==', uid)))); },
    async deleteSub(tid, uid) { await F.deleteDoc(D('subs', sid(tid, uid))); try { await F.deleteDoc(D('starts', sid(tid, uid))); } catch (e) {} },

    store: {
      async get(c, id) { const s = await F.getDoc(D(c, id)); return s.exists() ? s.data() : null; },
      async list(c) { return (await F.getDocs(F.collection(db, c))).docs.map(d => ({id: d.id, data: d.data()})); },
      async set(c, id, d) { await F.setDoc(D(c, id), JSON.parse(JSON.stringify(d))); },
      async merge(c, id, d) { await F.setDoc(D(c, id), JSON.parse(JSON.stringify(d)), {merge: true}); },
      async del(c, id) { await F.deleteDoc(D(c, id)); },
      listen(c, next, err) { return F.onSnapshot(F.collection(db, c), snap => next(snap.docs.map(d => ({id: d.id, data: d.data()}))), e => err && err(e)); },
    },
  };
}

let _b = null;
export async function backend() {
  if (_b) return _b;
  _b = isMock() ? mockBackend() : await fbBackend();
  return _b;
}
export function errText(e) {
  const c = (e && (e.code || e.message)) || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(c)) return 'Логин немесе құпиясөз дұрыс емес';
  if (/too-many-requests/.test(c)) return 'Тым көп әрекет. Бірнеше минут күтіп қайталаңыз';
  if (/network/.test(c)) return 'Интернет байланысы жоқ';
  if (/permission-denied|insufficient/.test(c)) return 'Рұқсат жоқ (серверде ереже тыйым салды)';
  if (/email-already-in-use/.test(c)) return 'Бұл логин бұрын жасалған';
  return c || 'Белгісіз қате';
}
