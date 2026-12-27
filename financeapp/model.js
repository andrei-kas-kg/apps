// Правила FinanceApp: суммы, отчёты, объединение. Те же, что в core/sync/SyncData.kt, SyncMerge.kt и desktop/Reports.kt.
import { newUid } from './db.js';
import { md5 } from './md5.js';

export const FORMAT = 'financeapp-sync', VERSION = 1;
export class FormatError extends Error {}

// ---- суммы в копейках

const NBSP = '\u00a0';
export function money(k) {
  const a = Math.abs(k), r = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+$)/g, NBSP);
  return (k < 0 ? '−' : '') + r + (a % 100 ? ',' + String(a % 100).padStart(2, '0') : '') + NBSP + '₽';
}
export const toInput = (k) => (k < 0 ? '-' : '') + Math.floor(Math.abs(k) / 100) + (k % 100 ? ',' + String(Math.abs(k) % 100).padStart(2, '0').replace(/0$/, '') : '');
/** «1 000,5», «1,000.50» → копейки; больше двух знаков после запятой или не число — null. */
export function parseMoney(text) {
  let s = String(text).replace(/\s/g, '').replace('−', '-');
  const c = s.lastIndexOf(','), d = s.lastIndexOf('.');
  if (c >= 0 && d >= 0) { const at = Math.max(c, d); s = s.slice(0, at).replace(/[.,]/g, '') + '.' + s.slice(at + 1); } else s = s.replaceAll(',', '.');
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || !(m[2] || m[3])) return null;
  const frac = (m[3] || '').replace(/0+$/, '');
  if (frac.length > 2) return null;
  const v = Number(m[2] || 0) * 100 + Number(frac.padEnd(2, '0'));
  return Number.isSafeInteger(v) ? (m[1] && v ? -v : v) : null;
}

// ---- время: местное, в секундах, как если бы это был UTC

const two = (n) => String(n).padStart(2, '0');
export const nowSeconds = (d = new Date()) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) / 1000);
export const dayOf = (at) => new Date(at * 1000).toISOString().slice(0, 10);
export const timeOf = (at) => new Date(at * 1000).toISOString().slice(11, 16);
export const monthOf = (at) => dayOf(at).slice(0, 7);
export const toSeconds = (day, time) => { const v = Date.parse(`${day}T${time}:00Z`); return Number.isNaN(v) ? null : v / 1000; };
export const addMonths = (m, n) => { const d = new Date(m + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}`; };

// ---- отчёты

const counted = (o) => o.source !== 'BALANCE_ADJUSTMENT';
export const inMonth = (d, m) => d.operations.filter((o) => monthOf(o.at) === m);
export const total = (ops, type) => ops.reduce((a, o) => a + (o.type === type && counted(o) ? o.kopecks : 0), 0);

export function byCategory(d, ops, type) {
  const cats = new Map(d.categories.map((c) => [c.uid, c])), own = new Map(), tops = new Map();
  for (const o of ops) if (o.type === type && counted(o)) for (const p of o.parts) { const k = cats.has(p.category) ? p.category : null; own.set(k, (own.get(k) || 0) + p.kopecks); }
  for (const [id, sum] of own) { const parent = id && cats.get(id).parent, top = parent && cats.has(parent) ? parent : id; tops.set(top, [...(tops.get(top) || []), { category: cats.get(id) || null, kopecks: sum }]); }
  const desc = (a, b) => b.kopecks - a.kopecks;
  return [...tops].map(([top, rows]) => ({ category: cats.get(top) || null, kopecks: rows.reduce((a, r) => a + r.kopecks, 0), children: rows.length === 1 && (rows[0].category?.uid ?? null) === top ? [] : rows.sort(desc) })).sort(desc);
}
export function months(d, until, count, type) {
  const by = new Map();
  for (const o of d.operations) if (o.type === type && counted(o)) { const m = monthOf(o.at); by.set(m, (by.get(m) || 0) + o.kopecks); }
  return Array.from({ length: count }, (_, i) => addMonths(until, i - count + 1)).map((m) => [m, by.get(m) || 0]);
}
const payeeKey = (s) => s.toLowerCase().replace(/["«»'`]/g, '').replace(/\s+/g, ' ').trim();
export function topPayees(ops, limit = 10) {
  const by = new Map();
  for (const o of ops) if (o.type === 'EXPENSE' && counted(o) && o.payee?.trim()) { const k = payeeKey(o.payee), g = by.get(k) || { sum: 0, at: -Infinity }; g.sum += o.kopecks; if (o.at > g.at) { g.at = o.at; g.name = o.payee; } by.set(k, g); }
  return [...by.values()].sort((a, b) => b.sum - a.sum).slice(0, limit);
}
export function balances(d) {
  const r = new Map(d.accounts.map((a) => [a.uid, a.startKopecks]));
  for (const o of d.operations) {
    r.set(o.account, (r.get(o.account) || 0) + (o.type === 'INCOME' ? o.kopecks : -o.kopecks));
    if (o.toAccount) r.set(o.toAccount, (r.get(o.toAccount) || 0) + o.kopecks);
  }
  return r;
}
export function search(d, query) {
  const q = query.trim().toLowerCase(), names = new Map(d.categories.map((c) => [c.uid, c.name.toLowerCase()])), n = q.replace(/\s/g, '').replace(',', '.');
  if (!q) return d.operations;
  const has = (s) => !!s && s.toLowerCase().includes(q);
  return d.operations.filter((o) => has(o.payee) || has(o.comment) || o.tags.some(has) || o.parts.some((p) => names.get(p.category)?.includes(q)) || (n && (o.kopecks / 100).toFixed(2).startsWith(n)));
}
/** Категория, которую в последний раз выбирали для этого получателя. */
export function suggestCategory(d, payee, type) {
  const k = payeeKey(payee);
  let best = null;
  if (k) for (const o of d.operations) if (o.type === type && o.parts.length === 1 && o.payee && payeeKey(o.payee) === k && (!best || o.at > best.at)) best = o;
  return best?.parts[0].category ?? null;
}
const byName = (a, b) => a.name.localeCompare(b.name, 'ru', { sensitivity: 'base' });
/** Категории деревом: [uid, подпись]; подкатегории — с отступом. */
export function categoryOptions(d, kind) {
  const list = d.categories.filter((c) => c.kind === kind && !c.archived), ids = new Set(list.map((c) => c.uid)), label = (c) => [c.icon, c.name].filter(Boolean).join(' ');
  return list.filter((c) => !c.parent || !ids.has(c.parent)).sort(byName).flatMap((t) => [[t.uid, label(t)], ...list.filter((c) => c.parent === t.uid).sort(byName).map((c) => [c.uid, NBSP.repeat(5) + label(c)])]);
}

// ---- данные

const LISTS = ['accounts', 'categories', 'operations', 'budgets', 'recurring'];
const DEFAULTS = {
  accounts: { startKopecks: 0, inTotal: true, archived: false }, categories: { parent: null, icon: null, color: null, archived: false },
  operations: { toAccount: null, payee: null, comment: null, source: 'MANUAL', tags: [], parts: [] }, budgets: {},
  recurring: { toAccount: null, category: null, payee: null, comment: null, interval: 1, remindDaysBefore: 1, active: true },
};
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sortKeys = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
export function normalize(d) {
  if (d?.format !== FORMAT) throw new FormatError('Это не файл синхронизации FinanceApp');
  if (d.version > VERSION) throw new FormatError('Данные записаны более новой версией — обновите приложение на этом устройстве');
  const out = { format: FORMAT, version: VERSION };
  for (const k of LISTS) out[k] = (d[k] || []).map((x) => ({ ...DEFAULTS[k], ...x })).sort((a, b) => cmp(a.uid, b.uid));
  out.deletions = sortKeys(d.deletions || {}); out.aliases = sortKeys(d.aliases || {});
  return out;
}
/** Отпечаток содержимого; порядок полей и записей не важен. */
export function fingerprint(d) {
  const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).filter((k) => v[k] != null).sort().map((k) => [k, canon(v[k])])) : v);
  return md5(new TextEncoder().encode(JSON.stringify(canon(normalize(d)))));
}
const pump = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
export const pack = (d) => pump(new TextEncoder().encode(JSON.stringify(normalize(d))), new CompressionStream('gzip'));
export async function unpack(bytes) {
  let o;
  try { o = JSON.parse(new TextDecoder().decode(await pump(bytes, new DecompressionStream('gzip')))); } catch { throw new FormatError('Файл синхронизации повреждён'); }
  return normalize(o);
}

/** Стартовый набор — тот же, что на телефоне: при первой синхронизации одноимённые записи сольются. */
export function defaults(now = Date.now()) {
  const categories = [];
  const add = (kind, icon, color, name, ...children) => {
    const c = { uid: newUid(), updatedAt: now, name, kind, parent: null, icon, color, archived: false };
    categories.push(c, ...children.map((n) => ({ ...c, uid: newUid(), name: n, parent: c.uid })));
  };
  const E = 'EXPENSE', I = 'INCOME';
  add(E, '🍽️', 0xff2e7d32, 'Еда', 'Продукты', 'Кафе и рестораны');
  add(E, '🏠', 0xff6d4c41, 'Дом', 'Квартплата и ЖКХ', 'Бытовая химия', 'Ремонт и мебель');
  add(E, '🚗', 0xff1565c0, 'Транспорт', 'Общественный транспорт', 'Такси', 'Автомобиль');
  add(E, '💊', 0xffc62828, 'Здоровье', 'Аптека', 'Врачи');
  add(E, '🎬', 0xff6a1b9a, 'Развлечения', 'Подписки', 'Кино и события');
  add(E, '👕', 0xffad1457, 'Одежда и обувь'); add(E, '📱', 0xff00838f, 'Связь и интернет'); add(E, '📚', 0xff283593, 'Образование'); add(E, '🎁', 0xffef6c00, 'Подарки'); add(E, '📦', 0xff546e7a, 'Прочие расходы');
  add(I, '💼', 0xff2e7d32, 'Зарплата'); add(I, '🛠️', 0xff00838f, 'Подработка'); add(I, '💰', 0xffef6c00, 'Проценты и кешбэк'); add(I, '🎁', 0xffad1457, 'Подарки'); add(I, '📦', 0xff546e7a, 'Прочие доходы');
  return normalize({ format: FORMAT, version: VERSION, accounts: [{ uid: newUid(), updatedAt: now, name: 'Наличные', type: 'CASH' }], categories });
}

// ---- объединение

const newest = (list) => { const m = new Map(); for (const x of list) if (!m.has(x.uid) || x.updatedAt > m.get(x.uid).updatedAt) m.set(x.uid, x); return [...m.values()]; };
function remap(d, map) {
  if (!map.size) return d;
  const id = (u) => { for (let i = 0; i < 8 && u != null && map.has(u); i++) u = map.get(u); return u; };
  return {
    ...d, accounts: newest(d.accounts.map((a) => ({ ...a, uid: id(a.uid) }))), categories: newest(d.categories.map((c) => ({ ...c, uid: id(c.uid), parent: id(c.parent) }))),
    operations: d.operations.map((o) => ({ ...o, account: id(o.account), toAccount: id(o.toAccount), parts: o.parts.map((p) => ({ ...p, category: id(p.category) })) })),
    budgets: d.budgets.map((b) => ({ ...b, category: id(b.category) })), recurring: d.recurring.map((r) => ({ ...r, account: id(r.account), toAccount: id(r.toAccount), category: id(r.category) })),
  };
}
/** Одноимённые записи, созданные на разных устройствах: прежний uid → uid с Диска. */
function twins(local, remote, key) {
  const here = new Set(local.map((x) => x.uid)), there = new Set(remote.map((x) => x.uid)), free = new Map(), out = new Map();
  for (const r of remote) if (!here.has(r.uid)) free.set(key(r), [...(free.get(key(r)) || []), r]);
  for (const l of local) if (!there.has(l.uid)) { const r = free.get(key(l))?.shift(); if (r) out.set(l.uid, r.uid); }
  return out;
}
export function merge(local, remote) {
  const aliases = new Map([...Object.entries(local.aliases), ...Object.entries(remote.aliases)]), name = (s) => s.trim().toLowerCase().replaceAll('ё', 'е');
  let l = remap(local, aliases), r = remap(remote, aliases);
  const unite = (list, key) => { const t = twins(l[list], r[list], key); for (const [a, b] of t) aliases.set(a, b); l = remap(l, t); r = remap(r, t); };
  unite('accounts', (a) => name(a.name));
  for (let i = 0; i < 2; i++) unite('categories', (c) => [c.kind, c.parent || '', name(c.name)].join('|')); // сначала верхний уровень, потом подкатегории

  const del = new Map(Object.entries(l.deletions));
  for (const [k, v] of Object.entries(r.deletions)) del.set(k, Math.max(v, del.get(k) || 0));
  for (const a of [...l.accounts, ...r.accounts]) del.delete(a.uid); // счета только архивируются
  const join = (k) => newest([...r[k], ...l[k]]).filter((x) => { // при равном времени — версия с Диска
    if (!del.has(x.uid)) return true;
    if (del.get(x.uid) >= x.updatedAt) return false;
    del.delete(x.uid); return true; // исправили после удаления — запись остаётся
  });
  const accounts = join('accounts'), acc = new Set(accounts.map((a) => a.uid)), cats = join('categories'), cat = new Set(cats.map((c) => c.uid));
  const known = (x) => acc.has(x.account) && (x.toAccount == null || acc.has(x.toAccount)), catOr = (c) => (cat.has(c) ? c : null);
  const budgets = new Map();
  for (const b of join('budgets').filter((x) => cat.has(x.category)).sort((a, b2) => b2.updatedAt - a.updatedAt || cmp(a.uid, b2.uid))) {
    const k = `${b.category}|${b.month}`;
    if (budgets.has(k)) del.set(b.uid, b.updatedAt); else budgets.set(k, b); // бюджет категории на месяц один
  }
  return normalize({
    format: FORMAT, version: VERSION, accounts, categories: cats.map((c) => ({ ...c, parent: catOr(c.parent) })),
    operations: join('operations').filter(known).map((o) => ({ ...o, parts: o.parts.map((p) => ({ ...p, category: catOr(p.category) })) })), budgets: [...budgets.values()],
    recurring: join('recurring').filter(known).map((x) => ({ ...x, category: catOr(x.category) })), deletions: Object.fromEntries(del), aliases: Object.fromEntries(aliases),
  });
}

// ---- хранилище

export class Store {
  onchange = () => {};
  constructor(db) { this.db = db; this.data = db.get('data') ? normalize(db.get('data')) : defaults(); }
  replace(d) { this.data = d; return this.db.set('data', d); }
  /** Часы устройств расходятся: новая правка всё равно позже предыдущей (но не дальше суток вперёд). */
  #now() { let last = 0; for (const k of ['operations', 'categories', 'accounts']) for (const x of this.data[k]) last = Math.max(last, x.updatedAt); return Math.max(Date.now(), Math.min(last, Date.now() + 86400000) + 1); }
  #edit(d) { this.replace(d).catch(() => {}); this.onchange(); }
  /** Записать; новые — с пустым uid. Несколько — раздвоенная операция, всё или ничего. */
  save(list, records) {
    const at = this.#now(), ready = records.map((x) => ({ ...DEFAULTS[list], ...x, uid: x.uid || newUid(), updatedAt: at })), ids = new Set(ready.map((x) => x.uid));
    this.#edit({ ...this.data, [list]: [...this.data[list].filter((x) => !ids.has(x.uid)), ...ready] });
    return ready[0].uid;
  }
  deleteOperation(uid) { const at = this.#now(); this.#edit({ ...this.data, operations: this.data.operations.filter((o) => o.uid !== uid), deletions: { ...this.data.deletions, [uid]: at } }); }
  /** «Переводы» — категория для переводов людям; заводится при первом. */
  transfers() { return this.data.categories.find((c) => c.kind === 'EXPENSE' && !c.archived && c.name.toLowerCase() === 'переводы')?.uid ?? this.save('categories', [{ name: 'Переводы', kind: 'EXPENSE', icon: '💸', color: 0xff455a64 }]); }
}

// ---- обмен с Диском, как в sync/SyncManager.kt

const FILE = 'finance.json.gz';
export async function syncFinance(store, disk, progress) {
  const { db } = store;
  for (let i = 0; i < 3; i++) {
    progress('Проверяю Яндекс Диск…');
    const ver = await disk.version(FILE);
    if (ver && ver === db.get('sync.remote') && fingerprint(store.data) === db.get('sync.local')) return;
    const remote = ver ? await unpack(await disk.download(FILE)) : null;
    // Без пауз между чтением своих данных и записью: правка, сделанная во время загрузки, не пропадёт.
    const merged = remote ? merge(store.data, remote) : normalize(store.data), mark = fingerprint(merged);
    await store.replace(merged);
    if (!remote || mark !== fingerprint(remote)) {
      const bytes = await pack(merged);
      if (await disk.version(FILE) !== ver) continue; // другое устройство успело записать своё
      progress('Отправляю данные…');
      await disk.upload(FILE, bytes);
    }
    await db.set('sync.remote', await disk.version(FILE)); await db.set('sync.local', mark);
    return;
  }
  throw new Error('Другое устройство тоже отправляет изменения. Повторите синхронизацию');
}
