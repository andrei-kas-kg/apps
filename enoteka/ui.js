// Простые помощники интерфейса. Весь текст попадает на страницу через textContent — разметка из данных не выполняется.
// Одинаковый файл в веб-версиях «Командировок», FinanceApp и «Домашней энотеки».

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
export function add(el, kids) {
  for (const k of [kids].flat(9)) if (k != null && k !== false && k !== '') el.append(k);
  return el;
}

const PATHS = {
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', close: 'M6 6l12 12M18 6L6 18', back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', down: 'M6 9l6 6 6-6',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6', edit: 'M4 20l1-4L16 5l3 3L8 19z', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', chart: 'M5 20V11M12 20V4M19 20v-6', folder: 'M3 6h6l2 2h10v11H3z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l4 4', sync: 'M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5', bag: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
  doc: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6', clip: 'M19 11l-7 7a4.5 4.5 0 0 1-6.400-6.400l8-8a3 3 0 0 1 4.300 4.300l-8 8a1.500 1.500 0 0 1-2.100-2.100l7-7',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', pin: 'M12 21s7-6.500 7-11a7 7 0 1 0-14 0c0 4.500 7 11 7 11M12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4', star: 'M12 4l2.500 5.200 5.700.800-4.100 4 1 5.700L12 17l-5.100 2.700 1-5.700-4.100-4 5.700-.800z',
  camera: 'M4 8h4l1.500-2h5L16 8h4v11H4zM12 10a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7',
};
export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', PATHS[name]); s.append(p);
  return s;
}
export const iconButton = (name, label, onclick, cls = '') => h('button', { class: 'ib ' + cls, type: 'button', title: label, 'aria-label': label, onclick }, icon(name));
export const button = (text, onclick, cls = '', props) => h('button', { class: 'btn ' + cls, type: 'button', onclick, ...props }, text);

// ---- поля. Каждое сообщает новое значение через on(value).

export const field = (label, input, hint) => h('label', { class: 'field' }, h('span', null, label), input, hint && h('small', null, hint));
export function text(value, on, props) {
  return h(props?.rows ? 'textarea' : 'input', { value: value ?? '', autocomplete: 'off', oninput: (e) => on(e.target.value), ...props });
}
export const amount = (value, on, props) => text(value, on, { inputMode: 'decimal', ...props });
export const date = (value, on, props) => h('input', { type: 'date', value: value ?? '', oninput: (e) => on(e.target.value), ...props });
/** options: [значение, подпись]. Значения сравниваются как строки, наружу отдаётся исходное. */
export function select(options, value, on, props) {
  const el = h('select', { onchange: () => on(options[el.selectedIndex][0]), ...props }, options.map(([v, t]) => h('option', { selected: v === value }, t)));
  return el;
}
export const check = (label, hint, value, on) => h('label', { class: 'check' }, h('span', null, label, hint && h('small', null, hint)),
  h('input', { type: 'checkbox', checked: !!value, onchange: (e) => on(e.target.checked) }));
export const chips = (options, value, on) => h('div', { class: 'chips' }, options.map(([v, t]) =>
  h('button', { type: 'button', class: 'chip' + (v === value ? ' on' : ''), 'aria-pressed': String(v === value), onclick: () => on(v) }, t)));

// ---- окна

/**
 * Окно с формой. build(redraw, close) возвращает содержимое; redraw() строит его заново (после смены вида операции и т. п.).
 * actions(close) — кнопки внизу. Начатый ввод случайно не теряется: при закрытии спрашивается подтверждение.
 */
export function dialog({ title, build, actions, wide, guard = true, onclose }) {
  const body = h('div', { class: 'dbody' });
  const foot = h('div', { class: 'dfoot' });
  let dirty = false;
  const el = h('dialog', { class: wide ? 'wide' : '' });
  const close = () => { if (el.isConnected) { el.close(); el.remove(); onclose?.(); } };
  const tryClose = async () => { if (!guard || !dirty || await ask(T('Закрыть без сохранения?'), '', T('Закрыть'), true)) close(); };
  const redraw = () => {
    const top = body.scrollTop, id = document.activeElement?.dataset?.key;
    body.replaceChildren(); foot.replaceChildren();
    add(body, build(redraw, close)); add(foot, actions?.(close, redraw));
    foot.hidden = !foot.childNodes.length;
    body.scrollTop = top;
    if (id) body.querySelector(`[data-key="${id}"]`)?.focus();
  };
  add(el, [h('div', { class: 'dhead' }, h('h2', null, title), iconButton('close', T('Закрыть'), tryClose)), body, foot]);
  el.addEventListener('input', () => { dirty = true; });
  el.addEventListener('cancel', (e) => { if (e.target === el) { e.preventDefault(); tryClose(); } });
  document.body.append(el);
  redraw();
  el.showModal();
  if (matchMedia('(hover: hover)').matches) body.querySelector('[data-focus]')?.focus(); else el.focus();
  return { close, redraw, el };
}

/** Вопрос с двумя кнопками. */
export const ask = (title, textLine, ok = T('Да'), danger = false) => new Promise((done) => {
  let result = false;
  dialog({
    title, guard: false, onclose: () => done(result),
    build: () => textLine && h('p', null, textLine),
    actions: (close) => [button(T('Отмена'), close), button(ok, () => { result = true; close(); }, danger ? 'primary danger' : 'primary')],
  }).el.classList.add('small');
});
export const tell = (title, textLine) => new Promise((done) => {
  dialog({ title, guard: false, onclose: done, build: () => h('p', null, textLine), actions: (close) => button(T('Понятно'), close, 'primary') }).el.classList.add('small');
});

let toastTimer;
export function toast(message, action, onaction) {
  document.querySelector('.toast')?.remove();
  const el = h('div', { class: 'toast', role: 'status', popover: 'manual' }, h('span', null, message),
    action && h('button', { type: 'button', onclick: () => { el.remove(); onaction(); } }, action));
  document.body.append(el);
  el.showPopover?.(); // поверх открытых окон
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), action ? 9000 : 4000);
}

// Перевод подписей: у программ с одним языком — сама подпись.
let T = (s) => s;
export const setTranslator = (f) => { T = f; };

// ---- файлы

export function save(name, data, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export const pick = (accept, multiple = false, capture) => new Promise((done) => {
  const el = h('input', { type: 'file', accept, multiple, style: 'display:none', onchange: () => { done([...el.files]); el.remove(); }, oncancel: () => { done([]); el.remove(); } });
  if (capture) el.setAttribute('capture', capture);
  document.body.append(el);
  el.click();
});
/** Снимок → JPEG не больше max точек по длинной стороне (поворот из камеры учитывается). */
export async function toJpeg(file, max = 1600, quality = 0.85) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = h('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', quality));
    if (!blob) throw new Error('Не удалось прочитать изображение');
    return await blob.arrayBuffer();
  } finally { URL.revokeObjectURL(url); }
}
