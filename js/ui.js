// tiny DOM helper
export function h(tag, props, ...kids) {
  const n = document.createElement(tag);
  if (props) for (const k in props) {
    const v = props[k]; if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'style') n.style.cssText = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  add(n, kids);
  return n;
}
function add(n, kids) {
  for (const c of kids) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) add(n, c);
    else n.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
  }
}
export function mount(root, ...kids) { root.replaceChildren(); add(root, kids); }
export function fmtDate(ms) {
  if (!ms) return '';
  const d = new Date(ms), p = x => String(x).padStart(2, '0');
  return p(d.getDate()) + '.' + p(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}
export function fmtD(s) { return s ? s.slice(8, 10) + '.' + s.slice(5, 7) + '.' + s.slice(0, 4) : ''; }
export function mmss(sec) { sec = Math.max(0, Math.floor(sec)); const m = Math.floor(sec / 60), s = sec % 60; return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0'); }
export function scoreCls(p) { return p >= 70 ? 'g' : p >= 50 ? 'y' : 'r'; }
export function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).catch(() => fallback(text));
  fallback(text); return Promise.resolve();
}
function fallback(t) { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); } catch (e) {} a.remove(); }
export function modal(content) {
  const m = h('div', {class: 'modal'}, h('div', {class: 'card'}, content));
  document.body.appendChild(m);
  return () => m.remove();
}

export function zoomable(img) {
  img.style.cursor = 'zoom-in';
  img.addEventListener('click', () => {
    const x = h('button', {class: 'btn sm pri', style: 'position:fixed;top:10px;right:10px;z-index:70'}, 'Жабу ✕');
    const big = h('img', {src: img.src, alt: img.alt || '', style: 'width:210%;max-width:none;display:block'});
    const box = h('div', {class: 'lb', style: 'position:fixed;inset:0;background:#fff;z-index:60;overflow:auto;-webkit-overflow-scrolling:touch'}, big);
    const close = () => { box.remove(); x.remove(); };
    x.onclick = close; box.addEventListener('dblclick', close);
    document.body.appendChild(box); document.body.appendChild(x);
  });
  return img;
}
