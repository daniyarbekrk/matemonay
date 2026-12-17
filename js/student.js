import { backend, errText } from './backend.js';
import { CONFIG } from '../config.js';
import { SHORT, scoreKey, maxOf, fmtN, pct } from './scoring.js';
import { h, mount, fmtD, fmtDate, mmss, scoreCls, modal, zoomable } from './ui.js';

const app = document.getElementById('app');
let be, user = null, profile = null;
let tests = [];
let tick = null;

const isTeacherUid = uid => !!be.teacherUid && uid === be.teacherUid;
const imgBase = t => 't/' + t.pkg + '/';
const letters = n => n <= 30 ? 'ABCD' : n <= 35 ? 'ABCD' : 'ABCDEF';

function stopTick() { if (tick) { clearInterval(tick); tick = null; } }
function topbar(extra) {
  return h('div', {class: 'top'},
    h('div', {class: 'brand'}, h('i', null, 'Σ'), 'MatemOnay'),
    h('div', {class: 'row'}, profile ? h('span', {class: 'small muted'}, profile.name) : null, extra,
      user ? h('button', {class: 'btn sm quiet', onclick: async () => { stopTick(); await be.signOutUser(); }}, 'Шығу') : null));
}
function page(...kids) { mount(app, h('div', {class: 'wrap'}, ...kids)); window.scrollTo(0, 0); }
function loading(msg) { page(topbar(), h('p', {class: 'muted'}, msg || 'Жүктелуде…')); }
function fail(e, back) { page(topbar(), h('div', {class: 'err'}, errText(e)), back ? h('button', {class: 'btn', onclick: back}, 'Артқа') : null); }

/* ---------------------------------------------------------------- login */
function loginView(msg) {
  stopTick();
  const lg = h('input', {type: 'text', id: 'lg', autocomplete: 'username', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', value: localStorage.getItem('mo_login') || ''});
  const pw = h('input', {type: 'password', id: 'pw', autocomplete: 'current-password'});
  const er = h('div', {class: 'err', style: 'display:none', id: 'lgerr'});
  const go = async () => {
    er.style.display = 'none';
    if (!lg.value.trim() || !pw.value) { er.textContent = 'Логин мен құпиясөзді жазыңыз'; er.style.display = ''; return; }
    btn.disabled = true; btn.textContent = 'Кіру…';
    try { localStorage.setItem('mo_login', lg.value.trim()); await be.signIn(lg.value, pw.value); }
    catch (e) { er.textContent = errText(e); er.style.display = ''; btn.disabled = false; btn.textContent = 'Кіру'; }
  };
  const btn = h('button', {class: 'btn pri', id: 'go', style: 'width:100%;margin-top:16px', onclick: go}, 'Кіру');
  pw.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  lg.addEventListener('keydown', e => { if (e.key === 'Enter') pw.focus(); });
  mount(app, h('div', {class: 'wrap'}, h('div', {class: 'login'},
    h('div', {class: 'brand', style: 'justify-content:center;margin-bottom:18px;font-size:24px'}, h('i', null, 'Σ'), 'MatemOnay'),
    h('div', {class: 'card'}, h('h2', {style: 'margin-bottom:6px'}, 'Кіру'), h('p', {class: 'small muted', style: 'margin:0 0 4px'}, 'Логин мен құпиясөзді мұғалім береді.'),
      msg ? h('div', {class: 'err'}, msg) : null,
      h('label', {class: 'f', for: 'lg'}, 'Логин'), lg, h('label', {class: 'f', for: 'pw'}, 'Құпиясөз'), pw, er, btn))));
}

/* ---------------------------------------------------------------- home */
async function home() {
  stopTick(); loading();
  try {
    const [ts, subs, pub] = await Promise.all([be.listTests(), be.listMySubs(user.uid), be.store.get('pub', user.uid).catch(() => null)]);
    tests = ts.filter(t => t.status === 'open' || t.status === 'closed').sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const subBy = {}; subs.forEach(s => subBy[s.tid] = s);
    const starts = {};
    await Promise.all(tests.filter(t => t.status === 'open' && !subBy[t.id]).map(async t => { try { starts[t.id] = await be.getStart(t.id, user.uid); } catch (e) {} }));
    const closed = tests.filter(t => t.status === 'closed');
    const res = [];
    await Promise.all(closed.map(async t => {
      const s = subBy[t.id]; if (!s) { res.push({t, none: true}); return; }
      try { const k = await be.getKey(t.id); if (k) res.push({t, s, sc: scoreKey(k.key, s.a)}); } catch (e) {}
    }));
    res.sort((a, b) => (b.t.date || '').localeCompare(a.t.date || ''));
    renderHome(tests, subBy, starts, res, pub);
  } catch (e) { fail(e, home); }
}

function topicAgg(list) {
  const agg = {};
  list.forEach(r => r.sc && Object.entries(r.sc.topics).forEach(([c, v]) => { const o = agg[c] = agg[c] || {e: 0, m: 0}; o.e += v.e; o.m += v.m; }));
  return agg;
}
function bars(agg, minM) {
  const keys = Object.keys(agg).filter(c => agg[c].m >= (minM || 1)).sort((a, b) => agg[a].e / agg[a].m - agg[b].e / agg[b].m);
  return keys.map(c => { const p = 100 * agg[c].e / agg[c].m; return h('div', {class: 'bar' + (p < 50 ? ' low' : '')}, h('span', null, SHORT[c] || c), h('div', {class: 'tr'}, h('div', {class: 'fl', style: 'width:' + Math.max(2, p) + '%'})), h('b', null, pct(p))); });
}

function renderHome(tests, subBy, starts, res, pub) {
  const open = tests.filter(t => t.status === 'open');
  const hasPub = !!(pub && pub.works && pub.works.length);   // the journal data already covers KPIs and topics
  const done = res.filter(r => r.sc);
  const ps = done.map(r => 100 * r.sc.total / r.sc.max);
  const avg = ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : null;
  const last = done.length ? done[0] : null;
  const openCards = open.map(t => {
    const s = subBy[t.id], st = starts[t.id];
    let action, note;
    if (s) { note = 'Тапсырылды ✓ ' + fmtDate(s.submittedAt) + '. Нәтиже тест жабылғаннан кейін көрінеді.'; action = null; }
    else if (st) { note = 'Басталған: ' + fmtDate(st.startedAt); action = h('button', {class: 'btn pri', onclick: () => openTest(t.id)}, 'Жалғастыру'); }
    else { note = (t.durationMin || 90) + ' минут · 40 тапсырма'; action = h('button', {class: 'btn pri', onclick: () => openTest(t.id)}, 'Бастау'); }
    return h('div', {class: 'it'}, h('div', {class: 'sp'}, h('b', null, t.title), h('div', {class: 'small muted'}, note)), action);
  });
  page(topbar(),
    h('div', {class: 'card'}, h('h3', null, 'Ашық тесттер'), open.length ? h('div', {class: 'list'}, openCards) : h('p', {class: 'muted', style: 'margin:0'}, 'Қазір ашық тест жоқ. Мұғалім ашқанда осында көрінеді.')),
    devSection(pub),
    done.length && !hasPub ? h('div', {class: 'kpis'},
      h('div', {class: 'kpi'}, h('div', {class: 'l'}, 'Тест саны'), h('div', {class: 'v'}, done.length)),
      h('div', {class: 'kpi'}, h('div', {class: 'l'}, 'Орташа нәтиже'), h('div', {class: 'v'}, pct(avg))),
      h('div', {class: 'kpi'}, h('div', {class: 'l'}, 'Соңғы тест'), h('div', {class: 'v'}, last ? pct(100 * last.sc.total / last.sc.max) : '–'))) : null,
    res.length ? h('div', {class: 'card'}, h('h3', null, 'Онлайн тапсырған тесттерім'),
      h('div', {class: 'list'}, res.map(r => {
        if (r.none) return h('div', {class: 'it'}, h('div', {class: 'sp'}, h('b', null, r.t.title), h('div', {class: 'small muted'}, fmtD(r.t.date))), h('span', {class: 'muted small'}, 'тапсырмаған'));
        const p = 100 * r.sc.total / r.sc.max;
        return h('div', {class: 'it', style: 'cursor:pointer', onclick: () => openResult(r.t.id)},
          h('div', {class: 'sp'}, h('b', null, r.t.title), h('div', {class: 'small muted'}, fmtD(r.t.date))),
          h('span', {class: 'score ' + scoreCls(p)}, fmtN(r.sc.total) + '/' + r.sc.max), h('span', {class: 'muted'}, '›'));
      }))) : null,
    done.length && !hasPub ? h('div', {class: 'card'}, h('h3', null, 'Тақырыптар бойынша'), h('p', {class: 'small muted', style: 'margin:0 0 6px'}, 'Барлық тесттер бойынша дұрыс жауап үлесі. Қызылы 50%-дан төмен.'), bars(topicAgg(done))) : null);
}


/* ---------------------------------------------------------------- my development (data from the teacher's journal) */
const KIND = {math: ['Математика тест', '#2a78d6'], unt: ['ҰБТ сынақ тест', '#eb6834'], lit: ['Мат.сауаттылық', '#1f9d62'], ctrl: ['Срез', '#d99a00']};
let devKind = 'all';
const esc = x => String(x).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const dayNum = d => { const t = Date.parse(d + 'T00:00:00Z'); return isNaN(t) ? 0 : t / 864e5; };
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;

function devChart(works, weak) {
  const W = Math.max(300, Math.min(640, (window.innerWidth || 640) - 54)), H = W < 450 ? 210 : 230, L = 36, R = 14, T = 12, B = 30, pw = W - L - R, ph = H - T - B;
  const ds = works.map(w => dayNum(w.d)).filter(x => x), lo = Math.min(...ds), hi = Math.max(...ds);
  const X = d => { const v = dayNum(d); return L + (hi === lo ? pw / 2 : (v - lo) / (hi - lo) * pw); };
  const Y = p => T + ph * (1 - Math.max(0, Math.min(100, p)) / 100);
  let g = '';
  [0, 25, 50, 75, 100].forEach(p => { g += `<line x1="${L}" x2="${W - R}" y1="${Y(p)}" y2="${Y(p)}" stroke="#e4e8f1"/><text x="${L - 6}" y="${Y(p) + 4}" font-size="11" fill="#7b8499" text-anchor="end">${p}%</text>`; });
  g += `<line x1="${L}" x2="${W - R}" y1="${Y(weak)}" y2="${Y(weak)}" stroke="#d64545" stroke-dasharray="4 4" opacity=".6"/>`;
  const fd = d => d ? d.slice(8, 10) + '.' + d.slice(5, 7) : '';
  const ticks = [...new Set([works[0].d, works[Math.floor((works.length - 1) / 2)].d, works[works.length - 1].d])];
  ticks.forEach((d, i) => { g += `<text x="${X(d)}" y="${H - 8}" font-size="11" fill="#7b8499" text-anchor="${hi === lo ? 'middle' : i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle'}">${fd(d)}</text>`; });
  Object.keys(KIND).forEach(k => {
    const ws = works.filter(w => w.k === k); if (!ws.length) return;
    const pts = ws.map(w => [X(w.d), Y(100 * w.v / w.m), w]);
    if (pts.length > 1) g += `<polyline fill="none" stroke="${KIND[k][1]}" stroke-width="2.2" stroke-linejoin="round" points="${pts.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ')}"/>`;
    pts.forEach(q => { g += `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="4" fill="${KIND[k][1]}" stroke="#fff" stroke-width="1.5"><title>${esc(q[2].t)}: ${fmtN(q[2].v)}/${q[2].m} (${Math.round(100 * q[2].v / q[2].m)}%)</title></circle>`; });
  });
  const d = document.createElement('div');
  d.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Нәтижелер динамикасы" style="display:block;max-width:100%">${g}</svg>`;
  return d;
}

function testDetail(t) {
  const lv = ['A', 'B', 'C'].filter(l => t.lv && t.lv[l]).map(l => h('span', {class: 'chip'}, l + ': ' + t.lv[l].e + '/' + t.lv[l].m));
  const tp = Object.entries(t.tp || {}).filter(([, v]) => v.m > 0).sort((a, b) => a[1].e / a[1].m - b[1].e / b[1].m);
  return h('details', {class: 'dt'},
    h('summary', null, h('b', null, t.t), ' ', h('span', {class: 'muted small'}, fmtD(t.d)), h('span', {class: 'score ' + scoreCls(100 * t.v / t.m), style: 'float:right'}, fmtN(t.v) + '/' + t.m)),
    h('div', {class: 'dtb'},
      lv.length ? h('div', {class: 'row', style: 'gap:6px;margin:4px 0 8px'}, h('span', {class: 'small muted'}, 'Деңгейлер:'), lv) : null,
      tp.length ? h('div', null, tp.map(([c, v]) => { const p = 100 * v.e / v.m; return h('div', {class: 'bar' + (p < 50 ? ' low' : '')}, h('span', null, SHORT[c] || c), h('div', {class: 'tr'}, h('div', {class: 'fl', style: 'width:' + Math.max(2, p) + '%'})), h('b', null, pct(p))); })) : null,
      t.w && t.w.length ? h('div', {style: 'overflow-x:auto;margin-top:8px'}, h('table', {class: 't'}, h('thead', null, h('tr', null, h('th', null, '№'), h('th', null, 'Менің жауабым'), h('th', null, 'Дұрысы'), h('th', null, 'Тақырып'))),
        h('tbody', null, t.w.map(x => h('tr', null, h('td', null, x.n), h('td', {class: 'mono'}, x.g || '—'), h('td', {class: 'mono'}, x.k), h('td', null, SHORT[x.c] || x.c)))))) : h('p', {class: 'small muted', style: 'margin:6px 0 0'}, 'Қате жоқ.')));
}

function devSection(pub) {
  if (!pub || !pub.works || !pub.works.length) {
    return h('div', {class: 'card', id: 'dev-empty'}, h('h3', null, 'Менің дамуым'), h('p', {class: 'muted', style: 'margin:0'}, 'Алдыңғы жұмыстарыңыздың нәтижесі мұғалім жариялағаннан кейін осында шығады.'));
  }
  const works = pub.works, weak = pub.weak || 50;
  const ps = works.map(w => 100 * w.v / w.m), last = works[works.length - 1];
  const host = h('div', {id: 'dev'});
  const draw = () => {
    const kinds = Object.keys(KIND).filter(k => works.some(w => w.k === k));
    const shown = works.filter(w => devKind === 'all' || w.k === devKind);
    const seg = h('div', {class: 'segs'}, [['all', 'Барлығы'], ...kinds.map(k => [k, KIND[k][0]])].map(([k, l]) => h('button', {class: 'segb' + (devKind === k ? ' on' : ''), 'data-kind': k, onclick: () => { devKind = k; draw(); }}, l)));
    const rows = shown.slice().reverse().map(w => { const p = 100 * w.v / w.m; return h('div', {class: 'it'},
      h('div', {class: 'sp'}, h('b', null, w.t), h('div', {class: 'small muted'}, fmtD(w.d) + ' · ' + KIND[w.k][0] + (w.c != null ? ' · топ орташасы ' + Math.round(w.c) + '%' : ''))),
      h('span', {class: 'score ' + scoreCls(p)}, fmtN(w.v) + '/' + w.m), h('span', {class: 'muted small', style: 'min-width:42px;text-align:right'}, pct(p))); });
    const tps = (pub.topics || []).slice().sort((a, b) => a.p - b.p);
    mount(host,
      h('div', {class: 'kpis'},
        h('div', {class: 'kpi'}, h('div', {class: 'l'}, 'Барлық жұмыс'), h('div', {class: 'v'}, works.length)),
        h('div', {class: 'kpi'}, h('div', {class: 'l'}, 'Орташа нәтиже'), h('div', {class: 'v'}, pct(mean(ps)))),
        h('div', {class: 'kpi'}, h('div', {class: 'l'}, 'Соңғы жұмыс'), h('div', {class: 'v'}, pct(100 * last.v / last.m)))),
      h('div', {class: 'card'}, h('h3', null, 'Менің дамуым'),
        h('p', {class: 'small muted', style: 'margin:0 0 6px'}, 'Әр жұмыстың нәтижесі, максимумға қатысты %. Қызыл сызық — ' + weak + '% белгісі.'),
        devChart(works, weak),
        h('div', {class: 'row', style: 'gap:12px;margin-top:6px'}, kinds.map(k => h('span', {class: 'small'}, h('i', {style: 'display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px;background:' + KIND[k][1]}), KIND[k][0])))),
      h('div', {class: 'card'}, h('h3', null, 'Барлық жұмыстарым'), seg, h('div', {class: 'list', style: 'margin-top:8px'}, rows),
        pub.updated ? h('p', {class: 'small muted', style: 'margin:10px 0 0'}, 'Мұғалім жаңартқан: ' + fmtDate(pub.updated)) : null),
      tps.length ? h('div', {class: 'card'}, h('h3', null, 'Тақырыптар картасы'), h('p', {class: 'small muted', style: 'margin:0 0 6px'}, 'Барлық математика тесттер бойынша дұрыс жауап үлесі: әлсізден күштіге қарай. Қызылы ' + weak + '%-дан төмен.'),
        tps.map(x => h('div', {class: 'bar' + (x.p < weak ? ' low' : '')}, h('span', null, x.c + ' ' + (SHORT[x.c] || x.n)), h('div', {class: 'tr'}, h('div', {class: 'fl', style: 'width:' + Math.max(2, x.p) + '%'})), h('b', null, pct(x.p))))) : null,
      pub.tests && pub.tests.length ? h('div', {class: 'card'}, h('h3', null, 'Қатемен жұмыс'), h('p', {class: 'small muted', style: 'margin:0 0 6px'}, 'Тестті басыңыз: қай тапсырмада қателестіңіз, жауабыңыз бен дұрысы.'), pub.tests.slice().reverse().map(testDetail)) : null);
  };
  draw();
  return host;
}

/* ---------------------------------------------------------------- result */
const fmtAns = (n, a) => {
  if (!a) return '—';
  if (n <= 30) return a;
  if (n <= 35) return '1) ' + (a[0] && a[0] !== '-' ? a[0] : '—') + '   2) ' + (a[1] && a[1] !== '-' ? a[1] : '—');
  return a.split('').join(', ');
};
async function openResult(tid) {
  stopTick(); loading();
  try {
    const t = tests.find(x => x.id === tid);
    const [s, k] = await Promise.all([be.getSub(tid, user.uid), be.getKey(tid)]);
    if (!s || !k) throw new Error('Нәтиже әзірге жоқ');
    const sc = scoreKey(k.key, s.a), p = 100 * sc.total / sc.max;
    const base = imgBase(t);
    const wrong = [];
    for (let n = 1; n <= 40; n++) { if (k.key[n - 1].x) continue; if (sc.per[n - 1] < maxOf(n)) wrong.push(n); }
    let ctxShown = false;
    const wcards = wrong.map(n => {
      const kk = k.key[n - 1], a = (s.a || [])[n - 1] || '';
      const ctx = (n >= 26 && n <= 30 && !ctxShown) ? (ctxShown = true, h('img', {class: 'pimg', src: base + 'ctx26.webp', alt: '', style: 'margin-bottom:8px'})) : null;
      return h('div', {class: 'card wrong'},
        h('div', {class: 'row small muted', style: 'margin-bottom:6px'}, h('b', {style: 'color:var(--ink)'}, '№' + n), h('span', null, (SHORT[kk.t] || kk.t) + ' · деңгей ' + kk.l), h('span', {class: 'sp'}), h('span', null, sc.per[n - 1] + '/' + maxOf(n) + ' ұпай')),
        ctx, zoomable(h('img', {class: 'pimg', src: base + 'p' + String(n).padStart(2, '0') + '.webp', alt: '№' + n, loading: 'lazy'})),
        h('div', {class: 'ans'}, h('span', null, 'Сіздің жауап: ', h('b', {class: 'r'}, fmtAns(n, a))), h('span', null, 'Дұрыс жауап: ', h('b', {class: 'g'}, fmtAns(n, kk.a)))));
    });
    const lv = ['A', 'B', 'C'].filter(x => sc.levels[x]).map(x => { const v = sc.levels[x], q = 100 * v.e / v.m; return h('div', {class: 'bar' + (q < 50 ? ' low' : '')}, h('span', null, 'Деңгей ' + x + ' · ' + v.e + '/' + v.m), h('div', {class: 'tr'}, h('div', {class: 'fl', style: 'width:' + Math.max(2, q) + '%'})), h('b', null, pct(q))); });
    page(topbar(h('button', {class: 'btn sm', onclick: home}, '‹ Басты бет')),
      h('div', {class: 'card'}, h('div', {class: 'small muted'}, fmtD(t.date)), h('h2', {style: 'margin:2px 0 10px'}, t.title),
        h('div', {class: 'row'}, h('span', {class: 'score ' + scoreCls(p), style: 'font-size:22px;padding:6px 14px'}, fmtN(sc.total) + ' / ' + sc.max), h('b', {style: 'font-size:20px'}, pct(p)),
          t.stats && t.stats.n ? h('span', {class: 'small muted'}, 'Сынып орташасы: ' + fmtN(t.stats.avg) + ' / ' + t.stats.max + ' (' + t.stats.n + ' оқушы)') : null),
        s.startedMs && s.submittedAt ? h('p', {class: 'small muted', style: 'margin:10px 0 0'}, 'Жұмсалған уақыт: ' + Math.max(1, Math.round((s.submittedAt - s.startedMs) / 60000)) + ' минут') : null),
      h('div', {class: 'card'}, h('h3', null, 'Деңгей бойынша'), lv),
      h('div', {class: 'card'}, h('h3', null, 'Тақырыптар бойынша (осы тест)'), bars(sc.topics)),
      h('h3', {style: 'margin:18px 2px 10px'}, wrong.length ? 'Қатемен жұмыс (' + wrong.length + ' тапсырма)' : 'Барлық тапсырма дұрыс!'),
      wcards);
  } catch (e) { fail(e, home); }
}

/* ---------------------------------------------------------------- test taking */
async function openTest(tid) {
  stopTick(); loading('Тест ашылуда…');
  try {
    const t = tests.find(x => x.id === tid);
    if (!t || t.status !== 'open') throw new Error('Тест жабық');
    const old = await be.getSub(tid, user.uid);
    if (old) { home(); return; }
    const meta = await fetch(imgBase(t) + 'meta.json', {cache: 'no-cache'}).then(r => { if (!r.ok) throw new Error('Тест файлдары табылмады'); return r.json(); });
    let st = await be.getStart(tid, user.uid);
    if (!st) { intro(t, meta); return; }
    runTest(t, meta, st.startedAt);
  } catch (e) { fail(e, home); }
}

function intro(t, meta) {
  const go = h('button', {class: 'btn pri', style: 'width:100%;margin-top:12px', id: 'start'}, 'Тестті бастау');
  go.onclick = async () => {
    go.disabled = true; go.textContent = 'Басталуда…';
    try { const st = await be.createStart(t.id, user.uid); runTest(t, meta, st.startedAt); }
    catch (e) { go.disabled = false; go.textContent = 'Тестті бастау'; er.textContent = errText(e); er.style.display = ''; }
  };
  const er = h('div', {class: 'err', style: 'display:none'});
  page(topbar(h('button', {class: 'btn sm', onclick: home}, '‹ Артқа')),
    h('div', {class: 'card'}, h('h2', {style: 'margin-bottom:8px'}, t.title),
      h('p', {style: 'margin:0 0 6px'}, '40 тапсырма · ' + (t.durationMin || 90) + ' минут.'),
      h('p', {class: 'small muted', style: 'margin:0 0 6px'}, 'Бастаған соң таймер тоқтамайды: бетті жауып қайта кірсеңіз де уақыт жүре береді. Жауаптарыңыз телефонда/браузерде сақталып тұрады. Уақыт бітсе, жауаптар өзі жіберіледі.'),
      h('p', {class: 'small muted', style: 'margin:0'}, 'Тапсыру бір рет қана жасалады. Қолыңызда қағаз бен қалам болсын.'),
      er, go));
}

function runTest(t, meta, startedMs) {
  stopTick();
  const dKey = 'mo_draft_' + user.uid + '_' + t.id;
  let ans = Array(40).fill('');
  try { const d = JSON.parse(localStorage.getItem(dKey)); if (d && d.length === 40) ans = d; } catch (e) {}
  let cur = 1;
  const deadline = startedMs + (t.durationMin || 90) * 60000;
  const base = imgBase(t);
  const saveDraft = () => { try { localStorage.setItem(dKey, JSON.stringify(ans)); } catch (e) {} };
  const img = n => base + 'p' + String(n).padStart(2, '0') + '.webp';
  let submitting = false;

  const timerEl = h('span', {class: 'timer'}, '--:--');
  const gridEl = h('div', {class: 'grid'});
  const qEl = h('div');
  const navEl = h('div', {class: 'navrow'});
  const counter = h('span', {class: 'small muted'});

  const status = n => { const a = ans[n - 1]; if (!a) return ''; if (n >= 31 && n <= 35) return (a.length === 2 && !a.includes('-')) ? 'done' : 'part'; return 'done'; };
  function drawGrid() {
    gridEl.replaceChildren(...Array.from({length: 40}, (_, i) => { const n = i + 1; return h('button', {class: 'gq ' + status(n) + (n === cur ? ' cur' : ''), onclick: () => go(n)}, n); }));
    const doneN = ans.filter(Boolean).length; counter.textContent = 'Белгіленген: ' + doneN + ' / 40';
  }
  function optRow(opts, selected, onPick, cls) {
    return h('div', {class: 'opts ' + (cls || '')}, [...opts].map(L => h('button', {class: 'opt' + (selected(L) ? ' on' : ''), 'data-l': L, onclick: () => onPick(L)}, L)));
  }
  function drawQ() {
    const n = cur, kids = [];
    if (n >= 26 && n <= 30) kids.push(h('div', {class: 'pbox'}, h('img', {class: 'pimg', src: base + 'ctx26.webp', alt: ''})));
    if (n === 31) kids.push(h('div', {class: 'pbox'}, h('img', {class: 'pimg', src: base + 'head31.webp', alt: ''})));
    if (n === 36) kids.push(h('div', {class: 'pbox'}, h('img', {class: 'pimg', src: base + 'head36.webp', alt: ''})));
    kids.push(h('div', {class: 'pbox'}, zoomable(h('img', {class: 'pimg', src: img(n), alt: '№' + n})), h('div', {class: 'small muted', style: 'margin-top:4px'}, 'Үлкейту үшін суретті басыңыз')));
    if (n <= 30) {
      kids.push(optRow('ABCD', L => ans[n - 1] === L, L => { ans[n - 1] = ans[n - 1] === L ? '' : L; changed(); }));
    } else if (n <= 35) {
      const pair = (ans[n - 1] || '--').padEnd(2, '-');
      [0, 1].forEach(j => {
        kids.push(h('div', {class: 'sub-l'}, (j + 1) + '-сұрақтың жауабы'));
        kids.push(optRow('ABCD', L => pair[j] === L, L => {
          const p = (ans[n - 1] || '--').padEnd(2, '-').split(''); p[j] = p[j] === L ? '-' : L;
          ans[n - 1] = p.join('') === '--' ? '' : p.join(''); changed();
        }));
      });
    } else {
      kids.push(h('div', {class: 'sub-l'}, 'Дұрыс нұсқалардың бәрін белгілеңіз'));
      kids.push(optRow('ABCDEF', L => (ans[n - 1] || '').includes(L), L => {
        const s = new Set((ans[n - 1] || '').split('').filter(Boolean)); if (s.has(L)) s.delete(L); else s.add(L);
        ans[n - 1] = [...s].sort().join(''); changed();
      }, 'six'));
    }
    qEl.replaceChildren(...kids);
    navEl.replaceChildren(
      h('button', {class: 'btn', disabled: cur === 1, onclick: () => go(cur - 1)}, '‹ Алдыңғы'),
      cur < 40 ? h('button', {class: 'btn pri', onclick: () => go(cur + 1)}, 'Келесі ›') : h('button', {class: 'btn pri', onclick: confirmSubmit}, 'Тапсыру'));
    const nx = cur + 1; if (nx <= 40) { const pre = new Image(); pre.src = img(nx); }
  }
  function updateControls() { // refresh only selection state (no image reload)
    drawQ();
  }
  function changed() { saveDraft(); drawGrid(); updateControls(); }
  function go(n) { cur = Math.min(40, Math.max(1, n)); drawGrid(); drawQ(); window.scrollTo(0, 0); }

  function confirmSubmit() {
    const blank = ans.map((a, i) => a ? null : i + 1).filter(Boolean);
    const close = modal([
      h('h3', null, 'Тестті тапсыру'),
      h('p', {style: 'margin:8px 0'}, blank.length ? 'Жауап берілмеген тапсырма: ' + blank.length + ' (№' + blank.slice(0, 12).join(', ') + (blank.length > 12 ? '…' : '') + ').' : 'Барлық тапсырмаға жауап берілген.'),
      h('p', {class: 'small muted', style: 'margin:0 0 12px'}, 'Тапсырған соң өзгертуге болмайды.'),
      h('div', {class: 'row'}, h('button', {class: 'btn', onclick: () => close()}, 'Жалғастыру'), h('span', {class: 'sp'}), h('button', {class: 'btn pri', id: 'confirm-submit', onclick: () => { close(); doSubmit(false); }}, 'Тапсыру'))]);
  }
  async function doSubmit(auto) {
    if (submitting) return; submitting = true; stopTick();
    try {
      await be.submit(t.id, user.uid, {name: profile.name, a: ans, startedMs});
      localStorage.removeItem(dKey);
      page(topbar(), h('div', {class: 'card'}, h('h2', {style: 'margin-bottom:8px'}, 'Жауаптарыңыз жіберілді ✓'),
        auto ? h('p', {class: 'muted'}, 'Уақыт аяқталды, жауаптарыңыз автоматты түрде жіберілді.') : null,
        h('p', {style: 'margin:0 0 14px'}, 'Нәтиже мен қателер мұғалім тестті жапқаннан кейін осы жерде көрінеді.'),
        h('button', {class: 'btn pri', onclick: home}, 'Басты бет')));
    } catch (e) {
      submitting = false;
      page(topbar(), h('div', {class: 'card'}, h('h2', {style: 'margin-bottom:8px'}, 'Жіберілмеді'),
        h('div', {class: 'err'}, errText(e)),
        h('p', {class: 'small muted'}, 'Жауаптарыңыз құрылғыда сақталған. Байланысты тексеріп, қайта көріңіз.'),
        h('div', {class: 'row'}, h('button', {class: 'btn pri', onclick: () => { runTest(t, meta, startedMs); }}, 'Тестке оралу'), h('button', {class: 'btn', onclick: home}, 'Басты бет'))));
    }
  }
  function tickFn() {
    const rem = (deadline - Date.now()) / 1000;
    timerEl.textContent = mmss(rem); timerEl.classList.toggle('low', rem < 300);
    if (rem <= 0) { stopTick(); doSubmit(true); }
  }

  page(h('div', {class: 'tbar'}, h('div', {class: 'row'}, h('b', null, t.title), h('span', {class: 'sp'}), timerEl, h('button', {class: 'btn sm pri', onclick: confirmSubmit}, 'Тапсыру')), counter, gridEl), qEl, navEl);
  drawGrid(); drawQ(); tickFn(); tick = setInterval(tickFn, 500);
  document.onkeydown = ev => {
    if (!tick || ev.target.tagName === 'INPUT' || ev.ctrlKey || ev.metaKey) return;
    if (ev.key === 'ArrowRight') go(cur + 1); else if (ev.key === 'ArrowLeft') go(cur - 1);
    else { const L = ev.key.toUpperCase(); const b = qEl.parentNode && document.querySelector('.opts .opt[data-l="' + L + '"]'); if (b && /^[A-F]$/.test(L) && (cur <= 30 || cur >= 36)) b.click(); }
  };
}

/* ---------------------------------------------------------------- boot */
(async function boot() {
  try {
    be = await backend();
  } catch (e) { mount(app, h('div', {class: 'wrap'}, h('div', {class: 'err'}, 'Сервермен байланыс орнатылмады: ' + errText(e)))); return; }
  be.onAuth(async u => {
    user = u; profile = null; stopTick(); document.onkeydown = null;
    if (!u) { loginView(); return; }
    loading();
    try { profile = await be.getUser(u.uid); } catch (e) { profile = null; }
    if (!profile) {
      if (isTeacherUid(u.uid)) { page(topbar(), h('div', {class: 'card'}, h('h3', null, 'Бұл мұғалім аккаунты'), h('p', null, 'Журнал мен онлайн тесттерді басқару беттері бөлек.'), h('div', {class: 'row'}, h('a', {class: 'btn pri', href: 'journal.html'}, 'Журналға өту'), h('a', {class: 'btn', href: 'admin.html'}, 'Онлайн тесттер · аккаунттар')))); }
      else page(topbar(), h('div', {class: 'err'}, 'Бұл аккаунт оқушылар тізімінде жоқ. Мұғалімге айтыңыз.'));
      return;
    }
    home();
  });
})();
