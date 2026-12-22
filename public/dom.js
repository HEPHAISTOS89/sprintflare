const $ = (id) => document.getElementById(id);
const path = {
  add: 'M5 12h14M12 5v14',
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  jobs: 'M4 7h16a1 1 0 0 1 1 1v11H3V8a1 1 0 0 1 1-1Zm4 0V4h8v3M3 11q9 5 18 0M12 12v3',
  decisions: 'M4 4h16v13H9l-5 4ZM8 9l3 3 5-5',
  memory: 'M12 3 2 8l10 5 10-5ZM3 12l9 5 9-5M3 16l9 5 9-5',
  results: 'M4 19V5M4 19h16M8 15v-4M13 15V5M18 15V8',
  play: 'M6 4l14 8-14 8Z',
  search: 'M17.5 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM15 15l6 6',
  pin: 'M20 10q0 5-8 12Q4 15 4 10a8 8 0 0 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  check: 'm5 12 4 4L19 6',
  down: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  right: 'm9 6 6 6-6 6',
  back: 'M20 12H4m6-6-6 6 6 6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  dots: 'M6 12h.01M12 12h.01M18 12h.01',
  stop: 'M5 5h14v14H5z',
  cross: 'M6 6l12 12M6 18 18 6',
  rotate: 'M21 12a9 9 0 1 1-3-7l3 3m0-6v6h-6',
  file: 'M6 3h8l5 5v13H6ZM14 3v6h5M9 13h7M9 17h5',
};
function icon(name, size = 18) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const p = document.createElementNS(ns, 'path');
  for (const [k, v] of Object.entries({
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-linejoin': 'round',
    'stroke-linecap': 'round',
    'stroke-width': '1.75',
    'aria-hidden': 'true',
  }))
    svg.setAttribute(k, v);
  p.setAttribute('d', path[name]);
  svg.append(p);
  return svg;
}
function el(tag, cls, ...contents) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const c of contents.flat(Infinity))
    if (c != null && c !== false) e.append(c instanceof Node ? c : String(c));
  return e;
}
const div = (cls, ...cs) => el('div', cls, ...cs);
const span = (cls, ...cs) => el('span', cls, ...cs);
const title = (s) =>
  String(s)
    .replace(/[-_]/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());
function button(label, cls, fn, glyph) {
  const b = el('button', cls, glyph ? icon(glyph, 17) : null, label);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
}
function initials(s) {
  return s
    .trim()
    .split(/\s+/)
    .filter((p) => p !== '&')
    .slice(0, 2)
    .map((x) => x[0])
    .join('')
    .toUpperCase();
}
const avatar = (s, large = false) =>
  div(
    'avatar tone' + ([...s].reduce((a, x) => a + x.codePointAt(0), 0) % 6) + (large ? ' large' : ''),
    initials(s)
  );
function confirm(title, text, accept, callback) {
  const modal = $('confirm');
  $('confirm-title').textContent = title;
  $('context').textContent = text;
  $('confirm-buttons').replaceChildren(
    button('Cancel', 'secondary', () => modal.close()),
    button(accept, 'primary', () => {
      modal.close();
      callback();
    })
  );
  modal.showModal();
}
export { $, el, div, span, icon, avatar, title, button, confirm };
