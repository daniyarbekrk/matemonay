import { backend, errText } from './backend.js';
import { CONFIG } from '../config.js';
import { SHORT, scoreKey, maxOf, fmtN, pct, parseKeyBlock, pasteLine, normAnswers, translit, genPassword, maxFromKey } from './scoring.js';
import { h, mount, fmtDate, fmtD, scoreCls, copyText, modal } from './ui.js';

const app = document.getElementById('app');
let be, user = null, tab = localStorage.getItem('mo_admin_tab') || 'students';

function msg(text, cls) { const n = h('div', {class: cls || 'okmsg'}, text); return n; }
function topbar() {
  return h('div', {class: 'top'}, h('div', {class: 'brand'}, h('i', null, 'Σ'), 'MatemOnay · мұғалім'),
    h('div', {class: 'row'}, h('a', {class: 'btn sm', href: 'journal.html', id: 'to-journal'}, 'Журнал'), h('button', {class: 'btn sm quiet', onclick: () => be.signOutUser()}, 'Шығу')));
}
function tabsBar() {
  const defs = [['students', 'Оқушылар'], ['tests', 'Тесттер'], ['results', 'Нәтижелер']];
  return h('div', {class: 'tabs'}, defs.map(([k, l]) => h('button', {class: 'tab' + (tab === k ? ' on' : ''), 'data-tab': k, onclick: () => { tab = k; localStorage.setItem('mo_admin_tab', k); show(); }}, l)));
}
function shell(...kids) { mount(app, h('div', {class: 'wrap wide'}, topbar(), tabsBar(), ...kids)); }
async function show() {
  shell(h('p', {class: 'muted'}, 'Жүктелуде…'));
  try {
    if (tab === 'students') await studentsTab(); else if (tab === 'tests') await testsTab(); else await resultsTab();
  } catch (e) { shell(h('div', {class: 'err'}, errText(e))); }
}

/* ============================================================ login */
function loginView(text) {
  const em = h('input', {type: 'email', id: 'em', autocomplete: 'username', value: localStorage.getItem('mo_t_email') || (be.mock ? 'teacher@demo.kz' : '')});
  const pw = h('input', {type: 'password', id: 'pw', autocomplete: 'current-password', value: ''});
  const er = h('div', {class: 'err', style: 'display:none'});
  const go = async () => {
    er.style.display = 'none';
    try { localStorage.setItem('mo_t_email', em.value.trim()); await be.signIn(em.value.trim(), pw.value); }
    catch (e) { er.textContent = errText(e); er.style.display = ''; }
  };
  pw.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  mount(app, h('div', {class: 'wrap'}, h('div', {class: 'login'},
    h('div', {class: 'brand', style: 'justify-content:center;margin-bottom:18px;font-size:22px'}, h('i', null, 'Σ'), 'Мұғалім беті'),
    h('div', {class: 'card'}, text ? h('div', {class: 'err'}, text) : null,
      be.mock ? h('p', {class: 'small muted'}, 'Демо режим: teacher@demo.kz / teacher') : null,
      h('label', {class: 'f'}, 'Пошта'), em, h('label', {class: 'f'}, 'Құпиясөз'), pw, er,
      h('button', {class: 'btn pri', id: 'go', style: 'width:100%;margin-top:16px', onclick: go}, 'Кіру')))));
}

/* ============================================================ students */
function givenName(full) { const p = full.trim().split(/\s+/); return p.length > 1 ? p[1] : p[0]; }
const nkey = x => String(x || '').trim().toLowerCase();
async function loadRoster() { try { const d = await be.store.get('m_app', 'roster'); return (d && d.students) || []; } catch (e) { return []; } }
// account of a journal student: by rid, else by identical full name
const accOf = (users, s) => users.find(u => u.rid === s.id) || users.find(u => !u.rid && nkey(u.name) === nkey(s.name));
/* demo accounts: a roster student who is NOT marked as a math student (e.g. the teacher's own test login) is never counted in class stats, journal sync, MatemOnay lines or error sheets */
const isDemo = (roster, u) => { const rid = ridOf(roster, u); const s = rid && roster.find(r => r.id === rid); return !!(s && s.math === false); };
const ridOf = (roster, u) => u ? (u.rid && roster.some(r => r.id === u.rid) ? u.rid : (roster.find(r => nkey(r.name) === nkey(u.name)) || {}).id) : undefined;

async function makeAccounts(entries, users) {
  // entries: [{name, base, rid?}] -> {made, errs}
  const taken = new Set(users.map(u => u.login));
  const made = [], errs = [];
  for (const e of entries) {
    if (users.some(u => nkey(u.name) === nkey(e.name))) { errs.push(e.name + ': бұрын тізімде бар'); continue; }
    let base = translit(e.base) || 'user', login = base, i = 2;
    while (taken.has(login)) login = base + i++;
    const pw = genPassword();
    try {
      const uid = await be.createAccount(login, pw);
      const d = {name: e.name, login, createdAt: Date.now()}; if (e.rid) d.rid = e.rid;
      await be.setUser(uid, d);
      await be.setSecret(uid, {login, pw, name: e.name});
      taken.add(login); made.push({name: e.name, login, pw});
    } catch (er) { errs.push(e.name + ': ' + errText(er)); }
  }
  return {made, errs};
}

async function studentsTab(flash) {
  const [users, secrets, roster] = await Promise.all([be.listUsers(), be.listSecrets(), loadRoster()]);
  const sec = {}; secrets.forEach(s => sec[s.uid] = s);
  users.sort((a, b) => a.name.localeCompare(b.name, 'kk'));
  const pwOf = u => (u && sec[u.uid] && sec[u.uid].pw) || '—';
  const site = location.origin + location.pathname.replace(/admin\.html$/, '');

  // ---- journal students (MatemOnay roster)
  const checks = [];
  const rrows = roster.map(s => {
    const u = accOf(users, s);
    let cb = null;
    if (!u) { cb = h('input', {type: 'checkbox', 'data-rid': s.id, checked: !!s.math}); checks.push({cb, s}); }
    return h('tr', {'data-name': s.name}, h('td', null, cb || ''), h('td', null, s.name), h('td', {class: 'muted'}, s.group || ''),
      h('td', {class: 'mono'}, u ? u.login : ''), h('td', {class: 'mono'}, u ? pwOf(u) : h('span', {class: 'muted'}, 'аккаунт жоқ')));
  });
  const rcreate = h('button', {class: 'btn pri', id: 'mk-roster'}, 'Белгіленгендерге аккаунт жасау');
  const out = h('div');
  rcreate.onclick = async () => {
    const pick = checks.filter(c => c.cb.checked).map(c => ({name: c.s.name, base: c.s.short || givenName(c.s.name), rid: c.s.id}));
    if (!pick.length) { out.replaceChildren(msg('Ешкім белгіленбеген', 'err')); return; }
    rcreate.disabled = true; out.replaceChildren(h('p', {class: 'muted'}, 'Жасалуда…'));
    const r = await makeAccounts(pick, users);
    await studentsTab(r);
  };

  // ---- other accounts (not in the roster) + typed names
  const known = new Set(roster.map(s => accOf(users, s)).filter(Boolean).map(u => u.uid));
  const others = users.filter(u => !known.has(u.uid));
  const ta = h('textarea', {id: 'names', placeholder: 'Абаева Наргиз\nӘміржан Кәусар', style: 'min-height:110px'});
  const createBtn = h('button', {class: 'btn', id: 'mkacc'}, 'Аккаунт жасау');
  createBtn.onclick = async () => {
    const names = ta.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (!names.length) return;
    createBtn.disabled = true; out.replaceChildren(h('p', {class: 'muted'}, 'Жасалуда…'));
    const r = await makeAccounts(names.map(n => { const rs = roster.find(x => nkey(x.name) === nkey(n)); return {name: n, base: givenName(n), rid: rs && rs.id}; }), users);
    await studentsTab(r);
  };
  const orows = others.map(u => h('tr', null, h('td', null, u.name), h('td', {class: 'mono'}, u.login), h('td', {class: 'mono'}, pwOf(u))));

  const text = () => users.map(u => u.name + '\tлогин: ' + u.login + '\tқұпиясөз: ' + pwOf(u)).join('\n');
  const printCards = () => {
    const root = h('div', {class: 'cards-print'}, users.map(u => h('div', {class: 'cred'}, h('div', null, u.name), h('div', null, 'Логин: ', h('b', {class: 'mono'}, u.login)), h('div', null, 'Құпиясөз: ', h('b', {class: 'mono'}, pwOf(u))), h('div', {class: 'small muted'}, 'Сайт: ' + site))));
    printNode(root, 'Оқушы логиндері', false);
  };
  shell(
    flash && flash.made.length ? h('div', {class: 'okmsg', id: 'flash'}, 'Жасалды: ' + flash.made.length + ' аккаунт. Логин мен құпиясөз төмендегі кестеде.') : null,
    flash && flash.errs.length ? h('div', {class: 'err'}, flash.errs.join('; ')) : null,
    roster.length ? h('div', {class: 'card'}, h('h3', null, 'Журналдағы оқушылар (' + roster.length + ') · аккаунттары: ' + roster.filter(s => accOf(users, s)).length),
      h('div', {style: 'overflow-x:auto'}, h('table', {class: 't', id: 'roster-table'}, h('thead', null, h('tr', null, h('th', null, ''), h('th', null, 'Аты-жөні'), h('th', null, 'Топ'), h('th', null, 'Логин'), h('th', null, 'Құпиясөз'))), h('tbody', null, rrows))),
      checks.length ? h('div', {class: 'row', style: 'margin-top:12px'}, rcreate) : null, out,
      h('p', {class: 'small muted', style: 'margin:10px 0 0'}, 'Әр оқушының аккаунты журналдағы өз жазбасымен байланысады: оның ескі нәтижелері де, жаңа онлайн тест нәтижелері де өз бетінде көрінеді. Құпиясөз тек осы жерде көрінеді; оқушы ұмытса, осыдан қарап айтасыз.'))
      : h('div', {class: 'card'}, h('p', {class: 'muted', style: 'margin:0'}, 'Журнал әлі бос: алдымен «Журнал» бетінен бұрынғы JSON көшірмені жүктеңіз, сонда оқушылар тізімі осы жерде шығады.')),
    users.length ? h('div', {class: 'card'}, h('div', {class: 'row'}, h('button', {class: 'btn sm', id: 'copy-all', onclick: async () => { await copyText(text()); alert('Көшірілді'); }}, 'Барлық логин-құпиясөзді көшіру'), h('button', {class: 'btn sm', id: 'print-all', onclick: printCards}, 'Қиып беруге басып шығару'))) : null,
    h('div', {class: 'card'}, h('h3', null, 'Басқа аккаунттар' + (others.length ? ' (' + others.length + ')' : '')),
      others.length ? h('div', {style: 'overflow-x:auto'}, h('table', {class: 't'}, h('thead', null, h('tr', null, h('th', null, 'Аты-жөні'), h('th', null, 'Логин'), h('th', null, 'Құпиясөз'))), h('tbody', null, orows))) : null,
      h('p', {class: 'small muted', style: 'margin:8px 0 6px'}, 'Журнал тізімінде жоқ оқушыны қосу: әр жолға бір «Тегі Аты».'), ta,
      h('div', {class: 'row', style: 'margin-top:10px'}, createBtn)));
}

/* ============================================================ tests */
async function testsTab() {
  const [ts, manifest, mrows, uAll0] = await Promise.all([be.listTests(), fetch('t/manifest.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : []).catch(() => []), be.store.list('m_tests').catch(() => []), be.listUsers().catch(() => [])]);
  const uAll = uAll0.slice().sort((x, y) => x.name.localeCompare(y.name, 'kk'));
  const mts = mrows.map(r => ({id: r.id, ...r.data})).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  ts.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const counts = {};
  await Promise.all(ts.map(async t => { try { const [s, st] = await Promise.all([be.listSubs(t.id), be.listStarts(t.id)]); counts[t.id] = {subs: s.length, starts: st.length}; } catch (e) { counts[t.id] = {subs: '?', starts: '?'}; } }));
  const chip = s => h('span', {class: 'chip ' + s}, s === 'open' ? 'ашық' : s === 'closed' ? 'жабық' : 'жоба');
  const nameOf = uid => (uAll.find(u => u.uid === uid) || {}).name || '(жойылған аккаунт)';
  const audText = t => (t.only && t.only.length) ? 'Кімге: тек ' + t.only.map(nameOf).join(', ') : 'Кімге: барлық оқушыға';
  // audience picker: "all students" or only the chosen ones (students not chosen do not see the test at all)
  const audPanel = (t, openAfter) => {
    const cbs = uAll.map(u => h('label', {class: 'chk'}, h('input', {type: 'checkbox', 'data-uid': u.uid, checked: (t.only || []).includes(u.uid)}), ' ' + u.name));
    const err = h('div');
    const go = async all => {
      const uids = all ? [] : cbs.map(l => l.firstChild).filter(i => i.checked).map(i => i.getAttribute('data-uid'));
      if (!all && !uids.length) { err.replaceChildren(msg('Кемінде бір оқушыны белгілеңіз', 'err')); return; }
      if (openAfter && t.status === 'closed' && !confirm('Қайта ашсаңыз, оқушылар кілтті көре алмай қалады, ал кілтті бұрын көргендер бар. Жалғастырасыз ба?')) return;
      try { await be.saveTest(t.id, openAfter ? {only: uids, status: 'open'} : {only: uids}); show(); } catch (e) { err.replaceChildren(msg(errText(e), 'err')); }
    };
    return h('div', {class: 'aud', style: 'display:none', 'data-aud': t.id},
      h('div', {class: 'small muted'}, uAll.length ? 'Тек белгіленген оқушылар тестті көреді және тапсыра алады:' : 'Алдымен «Оқушылар» бөлімінде аккаунт жасаңыз.'),
      h('div', {class: 'audlist'}, cbs), err,
      h('div', {class: 'row', style: 'margin-top:8px'},
        h('button', {class: 'btn pri sm', 'data-act': openAfter ? 'open-sel' : 'aud-save', onclick: () => go(false)}, openAfter ? 'Таңдалғандарға ашу' : 'Сақтау'),
        openAfter ? null : h('button', {class: 'btn sm', 'data-act': 'aud-all', onclick: () => go(true)}, 'Барлығына ашу')));
  };
  const list = ts.map(t => {
    const panel = audPanel(t, t.status === 'draft' || t.status === 'closed');
    const tog = () => { panel.style.display = panel.style.display === 'none' ? '' : 'none'; };
    return h('div', {class: 'it', 'data-tid': t.id}, h('div', {class: 'sp'},
      h('div', null, h('b', null, t.title), ' ', chip(t.status)),
      h('div', {class: 'small muted'}, fmtD(t.date) + ' · ' + (t.durationMin || 90) + ' мин · бастаған: ' + counts[t.id].starts + ' · тапсырған: ' + counts[t.id].subs),
      t.status !== 'draft' ? h('div', {class: 'small muted', 'data-aud-line': t.id}, audText(t)) : null,
      panel),
      t.status === 'draft' ? h('button', {class: 'btn pri sm', 'data-act': 'open', onclick: () => { be.saveTest(t.id, {status: 'open', only: []}).then(show, e => alert(errText(e))); }}, 'Барлығына ашу') : null,
      t.status === 'draft' ? h('button', {class: 'btn sm', 'data-act': 'open-some', onclick: tog}, 'Біреуге ашу…') : null,
      t.status === 'open' ? h('button', {class: 'btn sm', 'data-act': 'aud', onclick: tog}, 'Кімге ашық: өзгерту') : null,
      t.status === 'open' ? h('button', {class: 'btn warn sm', 'data-act': 'close', onclick: () => closeTest(t)}, 'Жабу (нәтиже ашылады)') : null,
      t.status === 'closed' ? h('button', {class: 'btn sm', 'data-act': 'reopen-some', onclick: tog}, 'Біреуге қайта ашу…') : null,
      t.status === 'closed' ? h('button', {class: 'btn sm', 'data-act': 'reopen', onclick: () => { if (confirm('Қайта ашсаңыз, оқушылар кілтті көре алмай қалады, ал кілтті бұрын көргендер бар. Жалғастырасыз ба?')) be.saveTest(t.id, {status: 'open', only: []}).then(show, e => alert(errText(e))); }}, 'Барлығына қайта ашу') : null);
  });
  const sel = h('select', {id: 'f-pkg'}, manifest.map(m => h('option', {value: m.pkg}, m.title)));
  const title = h('input', {type: 'text', id: 'f-title', value: manifest[0] ? manifest[0].title : ''});
  const link = h('select', {id: 'f-link'}, h('option', {value: 'new'}, 'Журналда жаңа тест ашу (автоматты)'),
    mts.map(m => h('option', {value: m.id}, m.title + ' · ' + fmtD(m.date))));
  const syncLink = () => { const ex = ts.find(t => t.id === sel.value); link.value = ex && ex.mid && mts.some(m => m.id === ex.mid) ? ex.mid : 'new'; };
  sel.onchange = () => { const m = manifest.find(x => x.pkg === sel.value); if (m) title.value = m.title; syncLink(); };
  syncLink();
  const date = h('input', {type: 'date', id: 'f-date', value: new Date().toISOString().slice(0, 10)});
  const dur = h('input', {type: 'number', id: 'f-dur', value: 90, min: 10, max: 300});
  const key = h('textarea', {id: 'f-key', placeholder: 'Жауап: …\nТақырып: …\nДеңгей: …\nАлынбайды: -', style: 'min-height:110px'});
  const out = h('div');
  const save = h('button', {class: 'btn pri', id: 'f-save'}, 'Тестті сақтау (жоба)');
  save.onclick = async () => {
    out.replaceChildren();
    const pk = parseKeyBlock(key.value);
    if (pk.err) { out.replaceChildren(msg(pk.err, 'err')); return; }
    const id = sel.value; const ex = ts.find(t => t.id === id);
    if (ex && ex.status !== 'draft' && !confirm('Бұл тест бұрын ашылған. Кілтті ауыстырасыз ба?')) return;
    try {
      const mid = link.value === 'new' ? ((ex && ex.mid) || 'web_' + id) : link.value;
      await be.saveKey(id, {key: pk.key});
      if (link.value === 'new') {
        // the journal gets the same test (with the key), so online results land straight in it
        const nm = (title.value.match(/№\s*(\d+)/) || [])[1];
        const jd = {title: title.value.trim(), date: date.value, max: maxFromKey(pk.key), key: pk.key};
        if (nm) jd.short = '№' + nm;
        await be.store.set('m_tests', mid, jd);
      }
      await be.saveTest(id, {title: title.value.trim(), pkg: id, date: date.value, durationMin: +dur.value || 90, max: maxFromKey(pk.key), mid, status: ex ? ex.status : 'draft', createdAt: Date.now()});
      show();
    } catch (e) { out.replaceChildren(msg(errText(e), 'err')); }
  };
  async function setStatus(t, st) { try { await be.saveTest(t.id, {status: st}); show(); } catch (e) { alert(errText(e)); } }
  async function closeTest(t) {
    if (!confirm('«' + t.title + '» тестін жабасыз ба? Одан кейін оқушылар нәтиже мен дұрыс жауаптарды көреді, жаңа жауап қабылданбайды.')) return;
    try {
      const [subs, k, cUsers, cRoster] = await Promise.all([be.listSubs(t.id), be.getKey(t.id), be.listUsers(), loadRoster()]);
      const cBy = {}; cUsers.forEach(u => cBy[u.uid] = u);
      const scs = subs.filter(s => !isDemo(cRoster, cBy[s.uid])).map(s => scoreKey(k.key, s.a).total);
      const stats = {n: scs.length, avg: scs.length ? Math.round(10 * scs.reduce((a, b) => a + b, 0) / scs.length) / 10 : 0, max: maxFromKey(k.key)};
      await be.saveTest(t.id, {status: 'closed', stats, closedAt: Date.now()});
      let note = '';
      if (t.mid) { try { const r = await syncToJournal(t); note = '\nЖурналға жазылды: ' + r.n + ' оқушы.' + (r.skipped.length ? ' Журнал тізімімен байланыспады: ' + r.skipped.join(', ') : ''); } catch (e) { note = '\nЖурналға жазу сәтсіз: ' + errText(e) + ' (Нәтижелер → «Журналға жіберу» арқылы қайталаңыз).'; } }
      if (note) alert('Тест жабылды.' + note);
      show();
    } catch (e) { alert(errText(e)); }
  }
  shell(h('div', {class: 'card'}, h('h3', null, 'Тесттер'), list.length ? h('div', {class: 'list'}, list) : h('p', {class: 'muted'}, 'Әзірге тест жоқ.')),
    h('div', {class: 'card'}, h('h3', null, 'Жаңа тест қосу'),
      h('p', {class: 'small muted', style: 'margin:0'}, 'Есептер сайт папкасында (t/ ішінде) тұруы керек. Кілт оқушыларға көрінбейді: ол тек серверде сақталады, тест жабылғанда ғана ашылады.'),
      h('label', {class: 'f'}, 'Есептер жиыны'), sel, h('label', {class: 'f'}, 'Атауы'), title,
      h('label', {class: 'f'}, 'Журналмен байланыс (нәтиже қайда түседі)'), link,
      h('div', {class: 'row'}, h('div', {class: 'sp'}, h('label', {class: 'f'}, 'Күні'), date), h('div', {class: 'sp'}, h('label', {class: 'f'}, 'Уақыты (минут)'), dur)),
      h('label', {class: 'f'}, 'Кілт (төрт жол, Claude берген)'), key, out, h('div', {class: 'row', style: 'margin-top:10px'}, save)));
}

/* ============================================================ results */
// online submissions -> MatemOnay journal (m_results/<mid>), only for students linked to the journal roster
async function syncToJournal(t) {
  if (!t.mid) return {n: 0, skipped: [], none: true};
  const [subs, users, roster] = await Promise.all([be.listSubs(t.id), be.listUsers(), loadRoster()]);
  const byUid = {}; users.forEach(u => byUid[u.uid] = u);
  const add = {}, skipped = []; let n = 0;
  for (const s of subs) {
    const u = byUid[s.uid], rid = ridOf(roster, u);
    if (!rid) { skipped.push(u ? u.name : s.uid); continue; }
    if (isDemo(roster, u)) continue;
    add[rid] = {a: normAnswers(s.a), t: s.submittedAt || Date.now()}; n++;
  }
  const cur = (await be.store.get('m_results', t.mid)) || {};
  await be.store.set('m_results', t.mid, {...cur, ...add});
  return {n, skipped};
}

function printNode(node, title, landscape) {
  const pa = document.getElementById('printArea'), st = document.getElementById('pageStyle'), old = document.title;
  pa.replaceChildren(node);
  st.textContent = '@page{size:A4 ' + (landscape ? 'landscape' : 'portrait') + ';margin:12mm}';
  document.title = title;
  const done = () => { document.title = old; window.removeEventListener('afterprint', done); setTimeout(() => pa.replaceChildren(), 300); };
  window.addEventListener('afterprint', done);
  setTimeout(() => { try { window.print(); } catch (e) { done(); } }, 80);
}

export function errorSheet(t, key, rows, max) {
  // rows: [{name, a, sc}]
  const N = rows.length;
  const sepC = n => (n === 31 || n === 36) ? ' es-sep' : '';
  const cg = h('colgroup', null, h('col', {style: 'width:34mm'}), h('col', {style: 'width:9mm'}));
  for (let n = 1; n <= 40; n++) cg.appendChild(h('col', {style: 'width:' + (n <= 30 ? 4.7 : n <= 35 ? 6.4 : 8.0) + 'mm'}));
  cg.appendChild(h('col', {style: 'width:12mm'}));
  const h1 = h('tr', null, h('th', {colspan: 2, style: 'text-align:left;padding-left:1.2mm'}, '№'));
  const h2 = h('tr', {class: 'es-thick'}, h('th', {colspan: 2, class: 'es-lb', style: 'text-align:left;padding-left:1.2mm'}, 'тақырып'));
  for (let n = 1; n <= 40; n++) {
    const k0 = key[n - 1] || {};
    h1.appendChild(h('th', {class: sepC(n).trim()}, k0.x ? n + '*' : String(n)));
    h2.appendChild(h('td', {class: 'es-tp' + sepC(n)}, k0.x ? '' : (k0.t || '')));
  }
  h1.appendChild(h('th', null, 'Балл')); h2.appendChild(h('td', {class: 'es-lb'}, '/' + max));
  const body = [], cnt = Array(40).fill(0);
  rows.forEach(r => {
    const a = normAnswers(r.a);
    const tr1 = h('tr', null, h('td', {class: 'es-nm', rowspan: 2}, r.name), h('td', {class: 'es-lb'}, 'кілт'));
    const tr2 = h('tr', {class: 'es-thick'}, h('td', {class: 'es-lb'}, 'жауап'));
    for (let n = 1; n <= 40; n++) {
      const k = key[n - 1] || {}, g = a[n - 1] || '', sp = sepC(n), per = r.sc.per[n - 1], mx = maxOf(n);
      if (k.x) { tr1.appendChild(h('td', {class: 'es-xx' + sp}, '·')); tr2.appendChild(h('td', {class: 'es-xx' + sp}, '·')); continue; }
      const kt = n > 35 ? String(k.a || '').split('').sort().join('') : (k.a || '');
      tr1.appendChild(h('td', {class: (n > 35 && kt.length > 3 ? 'es-sm' : '') + sp}, kt));
      let td;
      if (n <= 30) td = per >= mx ? h('td', {class: sp.trim()}, g) : h('td', {class: 'es-bad' + sp}, g || '–');
      else if (n <= 35) {
        const pa = g ? (g + '--').slice(0, 2) : '--'; let bad = false; const sps = [];
        for (let i = 0; i < 2; i++) { const ch = pa.charAt(i), ok = ch === String(k.a || '').charAt(i); if (!ok) bad = true; sps.push(h('span', {class: ok ? '' : 'es-rd'}, ch === '-' ? '–' : ch)); }
        td = h('td', {class: (bad ? 'es-pk' : '') + sp}, sps);
      } else td = h('td', {class: (per >= mx ? '' : 'es-bad') + (g.length > 3 ? ' es-sm' : '') + sp}, g || '–');
      if (per < mx) cnt[n - 1]++;
      tr2.appendChild(td);
    }
    tr1.appendChild(h('td', {class: 'es-tot', rowspan: 2}, fmtN(r.sc.total)));
    body.push(tr1, tr2);
  });
  const thr = Math.max(1, Math.ceil(N / 2));
  const cr = h('tr', null, h('td', {colspan: 2, class: 'es-lb', style: 'text-align:left;padding-left:1.2mm'}, 'қателескен оқушы'));
  for (let n = 1; n <= 40; n++) { const kx = key[n - 1] || {}; cr.appendChild(kx.x ? h('td', {class: 'es-xx' + sepC(n)}, '·') : h('td', {class: (cnt[n - 1] >= thr ? 'es-bad' : '') + sepC(n)}, String(cnt[n - 1]))); }
  cr.appendChild(h('td', null, ''));
  const tl = {};
  for (let n = 1; n <= 40; n++) { const kk = key[n - 1] || {}; if (kk.x || !kk.t) continue; (tl[kk.t] = tl[kk.t] || []).push(n); }
  const legend = Object.keys(tl).sort().map(c => c + ' — ' + (SHORT[c] || c) + ' (№' + tl[c].join(', ') + ')').join('; ');
  const rh = Math.max(3.6, Math.min(8, 148 / (2 * N + 3)));
  return h('div', {class: 'es', style: '--rh:' + rh.toFixed(2) + 'mm'},
    h('h1', null, t.title), h('div', {class: 'es-sub'}, 'Жауаптарды талдау' + (t.date ? ' · ' + fmtD(t.date) : '')),
    h('table', null, cg, h('thead', null, h1, h2), h('tbody', null, body, cr)),
    h('div', {class: 'es-foot'}, 'Бірінші қатар — дұрыс жауап (кілт), екінші қатар — оқушының белгілегені. Қара — дұрыс, ', h('span', {class: 'es-rd'}, 'қызыл'),
      ' — қате немесе бос қалған (–). 31–35: 1-сұрақ пен 2-сұрақ жауабы бөлек тексеріледі. 36–40: дұрыс әріптердің бәрі болмаса, жауап қызыл (толық дұрыс 2 балл, бір қате болса 1 балл, ҰБТ ережесі бойынша). Төменгі қатарда әр сұрақта қателескен оқушы саны, ' + thr + ' және одан көп болса қызыл.',
      h('br'), 'Тақырып кодтары: ' + legend + '.'));
}

async function resultsTab() {
  const ts = (await be.listTests()).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  if (!ts.length) { shell(h('div', {class: 'card'}, h('p', {class: 'muted', style: 'margin:0'}, 'Әзірге тест жоқ.'))); return; }
  const cur = localStorage.getItem('mo_admin_tid');
  const t = ts.find(x => x.id === cur) || ts[0];
  const [subs, starts, k, users, rRoster] = await Promise.all([be.listSubs(t.id), be.listStarts(t.id), be.getKey(t.id), be.listUsers(), loadRoster()]);
  const key = k ? k.key : null;
  const sBy = {}; subs.forEach(s => sBy[s.uid] = s);
  const stBy = {}; starts.forEach(s => stBy[s.uid] = s);
  users.sort((a, b) => a.name.localeCompare(b.name, 'kk'));
  const inAud = u => !t.only || !t.only.length || t.only.includes(u.uid) || !!sBy[u.uid];
  const rows = users.filter(inAud).map(u => { const s = sBy[u.uid]; return {u, s, st: stBy[u.uid], sc: s && key ? scoreKey(key, s.a) : null, demo: isDemo(rRoster, u)}; });
  const done = rows.filter(r => r.sc && !r.demo);
  const sel = h('select', {id: 'r-test', onchange: e => { localStorage.setItem('mo_admin_tid', e.target.value); show(); }}, ts.map(x => h('option', {value: x.id, selected: x.id === t.id}, x.title + ' · ' + fmtD(x.date))));
  const max = key ? maxFromKey(key) : 50;
  const avg = done.length ? done.reduce((a, r) => a + r.sc.total, 0) / done.length : null;
  const trs = rows.map(r => {
    const p = r.sc ? 100 * r.sc.total / r.sc.max : null;
    const mins = r.s && r.s.startedMs && r.s.submittedAt ? Math.max(1, Math.round((r.s.submittedAt - r.s.startedMs) / 60000)) : null;
    return h('tr', {'data-name': r.u.name}, h('td', null, r.u.name, r.demo ? h('span', {class: 'small muted'}, ' · демо, есепке алынбайды') : null),
      h('td', null, r.st ? fmtDate(r.st.startedAt) : '—'), h('td', null, r.s ? fmtDate(r.s.submittedAt) : (r.st ? 'жұмыс үстінде' : '—')),
      h('td', {class: 'num'}, mins != null ? mins + ' мин' : ''),
      h('td', {class: 'num'}, r.sc ? h('span', {class: 'score ' + scoreCls(p)}, fmtN(r.sc.total) + '/' + r.sc.max) : (r.s ? 'кілт жоқ' : '')),
      h('td', {class: 'num'}, r.sc ? pct(p) : ''),
      h('td', {class: 'num'}, r.s ? h('button', {class: 'btn sm quiet', title: 'Қайта тапсыруға рұқсат', onclick: async () => { if (confirm(r.u.name + ' жауабын өшіріп, қайта тапсыруға рұқсат бересіз бе?')) { try { await be.deleteSub(t.id, r.u.uid); show(); } catch (e) { alert(errText(e)); } } }}, 'өшіру') : null));
  });
  shell(
    h('div', {class: 'card'}, h('div', {class: 'row'}, h('h3', {style: 'margin:0'}, 'Нәтиже'), sel, h('span', {class: 'chip ' + t.status}, t.status === 'open' ? 'ашық' : t.status === 'closed' ? 'жабық' : 'жоба'), h('span', {class: 'sp'}),
      avg != null ? h('span', {class: 'small muted'}, 'Орташа: ' + fmtN(avg) + ' / ' + max + ' (' + done.length + ' оқушы)') : null),
      h('div', {style: 'overflow-x:auto;margin-top:8px'}, h('table', {class: 't'}, h('thead', null, h('tr', null, ['Оқушы', 'Басталды', 'Тапсырды', 'Уақыт', 'Балл', '%', ''].map((x, i) => h('th', {class: i >= 3 ? 'num' : ''}, x)))), h('tbody', null, trs)))),
    h('div', {class: 'card'}, h('h3', null, 'Әрекеттер'),
      h('div', {class: 'row'},
        h('button', {class: 'btn pri', id: 'btn-paste', disabled: !done.length, onclick: async () => { await copyText(done.map(r => pasteLine(r.u.name, r.s.a)).join('\n')); alert('Көшірілді. MatemOnay → Математика тест → «Жауап жолдарын қою» ішіне қойыңыз.'); }}, 'MatemOnay жолдарын көшіру'),
        t.mid ? h('button', {class: 'btn', id: 'btn-sync', disabled: !subs.length, onclick: async () => { try { const r = await syncToJournal(t); alert('Журналға жазылды: ' + r.n + ' оқушы.' + (r.skipped.length ? '\nЖурнал тізімімен байланыспады: ' + r.skipped.join(', ') : '')); } catch (e) { alert(errText(e)); } }}, 'Журналға жіберу') : null,
        h('button', {class: 'btn', id: 'btn-err', disabled: !done.length, onclick: () => printNode(errorSheet(t, key, done.map(r => ({name: r.u.name, a: r.s.a, sc: r.sc})), max), 'Жауаптарды талдау ' + t.title, true)}, 'Қатемен жұмыс парағы (PDF)')),
      h('p', {class: 'small muted', style: 'margin:10px 0 0'}, 'Кілт тест жабылмай тұрса да сізге көрінеді. Парақ ашылғанда «PDF ретінде сақтау» таңдаңыз (Ландшафт).')));
}

/* ============================================================ boot */
(async function () {
  try { be = await backend(); } catch (e) { mount(app, h('div', {class: 'wrap'}, h('div', {class: 'err'}, 'Сервермен байланыс орнатылмады: ' + errText(e)))); return; }
  const sso = !be.mock || /[?&]sso=1/.test(location.search);
  const toLogin = () => location.replace('index.html' + location.search);
  be.onAuth(async u => {
    user = u;
    if (!u) { if (sso) { toLogin(); return; } loginView(); return; }
    if (u.uid !== be.teacherUid) { if (sso) { toLogin(); return; } await be.signOutUser(); loginView('Бұл аккаунт мұғалім аккаунты емес.'); return; }
    show();
  });
})();
