// Shared scoring rules. Same rules as MatemOnay.html (UNT rules, max 50).
export const SPEC = {'01':'Сандар: түбірлер, өрнектер','02':'Дәрежелер','03':'Тригонометрия','04':'Алгебралық өрнектер',
'05':'Сызықтық, квадрат, бөлшек-рационал теңдеулер','06':'Тригонометриялық, иррационал теңдеулер',
'07':'Көрсеткіштік теңдеулер','07л':'Логарифмдік теңдеулер','08':'Теңдеулер жүйесі','09':'Күрделі теңдеулер жүйелері',
'10':'Теңсіздіктер','11':'Теңсіздіктер жүйесі','12':'Арифметикалық, геометриялық прогрессия',
'13':'Математикалық анализ бастамалары','14':'Планиметрия: фигуралар','15':'Метрикалық қатыстар, векторлар',
'16':'Стереометрия: фигуралар','17':'Кеңістіктегі метрикалық қатыстар','18':'Кеңістіктегі векторлар'};
export const SHORT = {'01':'Түбірлер','02':'Дәрежелер','03':'Тригонометрия','04':'Алг. өрнектер','05':'Теңдеулер','06':'Тригон. теңдеу',
'07':'Көрсеткіштік','07л':'Логарифмдік','08':'Жүйелер','09':'Күрделі жүйелер','10':'Теңсіздіктер','11':'Теңс. жүйесі','12':'Прогрессиялар',
'13':'Анализ','14':'Планиметрия','15':'Векторлар','16':'Стереометрия','17':'Кеңістік. қатыс','18':'Кеңістік. вектор'};
export const CODES = Object.keys(SPEC);

export const maxOf = n => n <= 30 ? 1 : 2;

export function taskScore(n, g, a) {
  if (!g || !a) return 0;
  if (n <= 30) return g === a ? 1 : 0;
  if (n <= 35) return (g[0] === a[0] ? 1 : 0) + (g[1] === a[1] ? 1 : 0);
  const gs = {}, as = {}; let ok = 0, extra = 0, miss = 0;
  for (const c of g) if (/[A-F]/.test(c)) gs[c] = 1;
  for (const c of a) as[c] = 1;
  for (const x of Object.keys(gs)) { if (as[x]) ok++; else extra++; }
  for (const x of Object.keys(as)) if (!gs[x]) miss++;
  if (!extra && !miss) return 2;
  return (ok >= 1 && extra <= 1 && miss <= 1) ? 1 : 0;
}

// key: array of 40 {a,t,l,x?}; ans: array of 40 strings ('' = blank)
export function scoreKey(key, ans) {
  const per = [], topics = {}, levels = {}; let total = 0, max = 0;
  for (let n = 1; n <= 40; n++) {
    const k = key[n - 1] || {a: '', t: '', l: ''};
    if (k.x) { per.push(0); continue; }
    const e = taskScore(n, k.a, (ans || [])[n - 1] || ''), m = maxOf(n);
    per.push(e); total += e; max += m;
    if (k.t) { const o = topics[k.t] = topics[k.t] || {e: 0, m: 0}; o.e += e; o.m += m; }
    if (k.l) { const o = levels[k.l] = levels[k.l] || {e: 0, m: 0}; o.e += e; o.m += m; }
  }
  return {total, max, per, topics, levels};
}

// "BC DA ..." pair/group answers use letters; normalise a student's answer array
export function normAnswers(a) {
  const out = [];
  for (let i = 0; i < 40; i++) {
    let v = (a && a[i]) || '';
    if (i >= 35) v = [...new Set(v.split('').filter(c => /[A-F]/.test(c)))].sort().join('');
    out.push(v);
  }
  return out;
}

// Line for the "Жауап жолдарын қою" box of MatemOnay: Name: 30 letters 5 pairs 5 groups
export function pasteLine(name, a) {
  a = normAnswers(a);
  let s = '';
  for (let i = 0; i < 30; i++) s += a[i] || '-';
  const pairs = [];
  for (let i = 30; i < 35; i++) { const v = a[i] || ''; pairs.push(v.length === 2 ? v : (v ? (v + '-').slice(0, 2) : '--')); }
  const multi = [];
  for (let i = 35; i < 40; i++) multi.push(a[i] || '-');
  return name + ': ' + s + ' ' + pairs.join(' ') + ' ' + multi.join(' ');
}

// Parse the 4-line key block (same format as MatemOnay "Кілтті бірден қою")
export function parseKeyBlock(text) {
  const f = {};
  String(text || '').split(/\r?\n/).forEach(line => {
    const m = line.match(/^\s*([^:=]+?)\s*[:=]\s*(.*)$/); if (!m) return;
    const nm = m[1].toLowerCase();
    if (nm.startsWith('жауап')) f.a = m[2]; else if (nm.startsWith('тақырып')) f.t = m[2];
    else if (nm.startsWith('деңгей')) f.l = m[2]; else if (nm.startsWith('алынбайды')) f.x = m[2];
  });
  if (f.a === undefined || f.t === undefined || f.l === undefined) return {err: 'Үш жол керек: «Жауап:», «Тақырып:», «Деңгей:»'};
  const tok = f.a.trim().split(/\s+/).filter(Boolean).map(s => s.toUpperCase());
  let a;
  if (tok.length === 11 && tok[0].length === 30) a = tok[0].split('').concat(tok.slice(1));
  else if (tok.length === 40) a = tok;
  else return {err: '«Жауап» жолы қате: 30 әріп, 5 жұп, 5 әріп тобы керек'};
  const t = f.t.split(/[\s,;]+/).filter(Boolean);
  if (t.length !== 40) return {err: '«Тақырып» жолында 40 код болуы керек, қазір ' + t.length};
  const bt = t.filter(c => !CODES.includes(c)); if (bt.length) return {err: 'Белгісіз тақырып коды: ' + bt[0]};
  const l = f.l.replace(/[\s,;]+/g, '').toUpperCase();
  if (!/^[ABC]{40}$/.test(l)) return {err: '«Деңгей» жолында 40 әріп (A, B, C) болуы керек, қазір ' + l.length};
  const ex = {};
  if (f.x !== undefined) {
    for (const v of f.x.split(/[\s,;]+/).filter(v => v && v !== '-' && v.toLowerCase() !== 'жоқ')) {
      const n = +v; if (!(n >= 1 && n <= 40 && Number.isInteger(n))) return {err: '«Алынбайды» жолында 1–40 нөмірлер болуы керек: ' + v}; ex[n] = true;
    }
  }
  const key = a.map((v, i) => { const k = {a: v, t: t[i], l: l[i]}; if (ex[i + 1]) k.x = true; return k; });
  for (let i = 0; i < 40; i++) {
    const n = i + 1, k = key[i];
    const ok = n <= 30 ? /^[A-D]$/.test(k.a) : n <= 35 ? /^[A-D]{2}$/.test(k.a) : /^[A-F]{1,5}$/.test(k.a);
    if (!ok) return {err: 'Жауап пішімі қате: №' + n};
  }
  return {key};
}

export function fmtN(v) { return (Math.round(v * 10) / 10).toString().replace('.', ','); }
export function pct(v) { return Math.round(v) + '%'; }
export function maxFromKey(key) { let m = 0; for (let n = 1; n <= 40; n++) if (!(key[n - 1] || {}).x) m += maxOf(n); return m; }

// Safe login -> e-mail mapping
export function toEmail(login, domain) { return String(login).trim().toLowerCase() + '@' + domain; }

// Kazakh/Russian Cyrillic -> Latin login
const TR = {а:'a',ә:'a',б:'b',в:'v',г:'g',ғ:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'i',к:'k',қ:'k',л:'l',м:'m',н:'n',ң:'n',о:'o',ө:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ұ:'u',ү:'u',ф:'f',х:'h',һ:'h',ц:'c',ч:'ch',ш:'sh',щ:'sh',ъ:'',ы:'y',і:'i',ь:'',э:'e',ю:'yu',я:'ya'};
export function translit(s) {
  return String(s).toLowerCase().split('').map(c => TR[c] !== undefined ? TR[c] : (/[a-z0-9]/.test(c) ? c : '')).join('');
}
export function genPassword() {
  const alpha = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = '';
  const buf = new Uint32Array(7); crypto.getRandomValues(buf);
  for (let i = 0; i < 7; i++) s += alpha[buf[i] % alpha.length];
  return s;
}
