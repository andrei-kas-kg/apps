// Правила «Командировок»: суммы, суточные, объединение. Те же, что в программах, — docs/EXPORT_FORMAT.md, domain/*.kt, backup/Merge.kt.
import { newUid } from './db.js';
import { md5 } from './md5.js';

export const VERSION = 6;
export const DEFAULT_CATEGORIES = ['Самолёт', 'Такси', 'Поезд', 'Электричка', 'Гостиница', 'Прочее', 'Ремонт молотка'];
export const DEFAULT_SETTINGS = { fullName: '', position: '', department: '', baseCurrency: 'RUB', domesticRate: 70000, foreignRate: 350000, theme: 'SYSTEM' };

// ---- суммы: целые сотые доли

const NBSP = '\u00a0';
const group = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, NBSP);
export function money(minor) {
  const a = Math.abs(minor);
  return (minor < 0 ? '-' : '') + group(Math.floor(a / 100)) + ',' + String(a % 100).padStart(2, '0');
}
const SYMBOLS = { RUB: '₽', USD: '$', EUR: '€', CNY: '¥', GBP: '£', KZT: '₸', TRY: '₺' };
export const symbol = (c) => SYMBOLS[c.toUpperCase()] || c.toUpperCase();
export const moneyC = (minor, cur) => money(minor) + NBSP + symbol(cur);
export const moneyShort = (minor) => (minor % 100 ? money(minor) : group(minor / 100));
export function toInput(minor) {
  if (!minor) return '';
  const a = Math.abs(minor), r = a % 100;
  return (minor < 0 ? '-' : '') + Math.floor(a / 100) + (r ? ',' + String(r).padStart(2, '0') : '');
}
/** «1 234,5», «1234.50» → сотые доли; не число — null. */
export function parseMoney(text) {
  const t = String(text).replace(/\s/g, '').replace(',', '.');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const v = Number(t + 'e2');
  return Math.sign(v) * Math.round(Math.abs(v));
}
export function parseRate(text) {
  const t = String(text).replace(/\s/g, '').replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  return Number(t) > 0 ? Number(t) : null;
}
/** От 1 и выше — 4 знака после запятой, меньше 1 — 6 значащих цифр. */
export const roundRate = (r) => (!(r > 0) || !Number.isFinite(r) ? r : r >= 1 ? Number(r.toFixed(4)) : Number(r.toPrecision(6)));
export const formatRate = (r) => roundRate(r).toLocaleString('ru', { maximumFractionDigits: 10, useGrouping: false });
export const convert = (amount, rate) => Math.round(amount * rate);

// ---- даты: строки ГГГГ-ММ-ДД

export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const fmtDate = (s) => s.split('-').reverse().join('.');
export const range = (a, b) => `${fmtDate(a)} — ${fmtDate(b)}`;
const dayNo = (s) => Date.parse(s + 'T00:00:00Z') / 86400000;

// ---- расчёт

const finished = (t) => t.completed && !!t.endDate;
export const accrualEnd = (t, now = today()) => (finished(t) ? t.endDate : now);
export const days = (t, now = today()) => Math.max(0, dayNo(accrualEnd(t, now)) - dayNo(t.startDate) + 1);

export function perDiem(t, now = today()) {
  const n = days(t, now);
  if (!n) return [];
  const foreign = t.type === 'FOREIGN', hasLast = t.completed && n >= 2, local = t.localRate ?? 0;
  const firstSkip = t.firstDaySkip, firstLocal = !firstSkip && foreign && t.firstDayLocal;
  const lastSkip = hasLast && t.lastDaySkip, lastLocal = hasLast && !lastSkip && foreign && t.lastDayLocal;
  const lines = [];
  const add = (title, d, rate) => lines.push({ title, days: d, rate, sum: d * rate });
  if (firstSkip) add('Первый день (не учитывается)', 1, 0);
  if (firstLocal) add('Первый день (как по стране)', 1, local);
  const main = n - (firstSkip || firstLocal ? 1 : 0) - (lastSkip || lastLocal ? 1 : 0);
  if (main > 0) add(foreign ? 'Суточные загран' : 'Суточные', main, t.perDiemRate);
  if (lastLocal) add('Последний день (как по стране)', 1, local);
  if (lastSkip) add('Последний день (не учитывается)', 1, 0);
  return lines;
}

const sum = (l, f) => l.reduce((a, x) => a + f(x), 0);
export function totals(t, now = today()) {
  const lines = perDiem(t, now), byCategory = new Map();
  for (const e of t.expenses) byCategory.set(e.categoryUid, (byCategory.get(e.categoryUid) || 0) + convert(e.amount, e.rate));
  const issued = sum(t.advances, (a) => convert(a.amount, a.rate)), expenses = sum([...byCategory.values()], (v) => v), pd = sum(lines, (l) => l.sum);
  return { asOf: accrualEnd(t, now), completed: finished(t), days: days(t, now), lines, perDiem: pd, issued, expenses, byCategory, balance: issued - expenses - pd };
}
export const periodText = (t) => (finished(t) ? range(t.startDate, t.endDate)
  : `с ${fmtDate(t.startDate)}, не завершена${t.endDate ? ` (план до ${fmtDate(t.endDate)})` : ''}`);
export const balanceText = (b, cur) => (b > 0 ? `Вернуть в кассу: ${moneyC(b, cur)}` : b < 0 ? `Получить из кассы: ${moneyC(-b, cur)}` : `Расчёт закрыт: 0,00 ${symbol(cur)}`);
export const originals = (e) => (e.hasOriginal ? 1 : 0) + e.attachments.filter((a) => a.hasOriginal).length;

// ---- данные

export function emptyData(now = Date.now()) {
  return {
    format: 'trip-expenses', formatVersion: VERSION, appVersion: '', exportedAt: '', settings: { ...DEFAULT_SETTINGS },
    categories: DEFAULT_CATEGORIES.map((name, i) => ({ id: i + 1, name, sortOrder: i, archived: false, uid: newUid(), updatedAt: now })),
    trips: [], settingsUpdatedAt: 0, deletions: [],
  };
}
const TRIP = { title: '', destination: '', type: 'DOMESTIC', endDate: null, completed: true, perDiemRate: 0, localRate: null, firstDayLocal: false, lastDayLocal: false, comment: '', firstDaySkip: false, lastDaySkip: false, fixedRates: false, rates: [], updatedAt: 0 };

export class FormatError extends Error {}
/** Проверить данные и заполнить то, чего нет в файлах прежних версий. */
export function normalize(d) {
  if (d?.format !== 'trip-expenses') throw new FormatError('Это не файл программы «Командировки»');
  if (d.formatVersion > VERSION) throw new FormatError('Данные записаны более новой версией программы — обновите приложение');
  if (!Array.isArray(d.categories) || !Array.isArray(d.trips)) throw new FormatError('Файл данных повреждён');
  const categories = d.categories.map((c) => ({ ...c, uid: c.uid || newUid(), updatedAt: c.updatedAt ?? 0 }));
  const byId = new Map(categories.map((c) => [c.id, c.uid]));
  return {
    ...d, settings: { ...DEFAULT_SETTINGS, ...d.settings }, settingsUpdatedAt: d.settingsUpdatedAt ?? 0, deletions: d.deletions ?? [], categories,
    trips: d.trips.map((t) => ({
      ...TRIP, ...t, uid: t.uid || newUid(),
      expenses: (t.expenses || []).map((e) => ({
        comment: '', updatedAt: 0, hasOriginal: false, ...e, uid: e.uid || newUid(), categoryUid: e.categoryUid || byId.get(e.categoryId) || '',
        attachments: (e.attachments || []).map((a) => ({ hasOriginal: false, inReport: true, ...a })),
      })),
      advances: (t.advances || []).map((a) => ({ comment: '', updatedAt: 0, ...a, uid: a.uid || newUid() })),
    })),
  };
}

/** Номера id — только внутри файла: проставляются заново при каждой выгрузке. */
export function forExport(d, version) {
  let n = 0;
  const categories = d.categories.map((c, i) => ({ ...c, id: i + 1 }));
  const ids = new Map(categories.map((c) => [c.uid, c.id]));
  return {
    ...d, formatVersion: VERSION, appVersion: `web-${version}`, exportedAt: new Date().toISOString().replace(/\.\d+/, ''), settings: { ...d.settings, theme: 'SYSTEM' }, categories,
    trips: d.trips.map((t, i) => ({
      ...t, id: i + 1,
      expenses: t.expenses.map((e) => ({ ...e, id: ++n, categoryId: ids.get(e.categoryUid) ?? 0, attachments: e.attachments.map((a) => ({ ...a, id: ++n })) })),
      advances: t.advances.map((a) => ({ ...a, id: ++n })),
    })),
  };
}

const IGNORED = new Set(['id', 'categoryId', 'appVersion', 'exportedAt', 'theme']);
/** Отпечаток содержимого: без номеров, порядка записей и сведений о выгрузке. */
export function fingerprint(d) {
  const canon = (v) => {
    if (Array.isArray(v)) { const l = v.map(canon); return v[0]?.uid ? l.sort((a, b) => (a.uid < b.uid ? -1 : 1)) : l; }
    if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).filter((k) => !IGNORED.has(k) && v[k] != null).sort().map((k) => [k, canon(v[k])]));
    return v;
  };
  return md5(new TextEncoder().encode(JSON.stringify(canon(d))));
}
export const fileName = (a) => a.file.split('/').pop();
export const attachmentNames = (d) => new Set(d.trips.flatMap((t) => t.expenses).flatMap((e) => e.attachments).map(fileName));

// ---- объединение

const SHARED = Object.keys(DEFAULT_SETTINGS).filter((k) => k !== 'theme');
const untouched = (s) => SHARED.every((k) => s[k] === DEFAULT_SETTINGS[k]);
/** Только что установлено: своих данных ещё нет, поэтому берутся данные с Диска как есть. */
export const pristine = (d) => !d.trips.length && !d.deletions.length && untouched(d.settings) && d.categories.length === DEFAULT_CATEGORIES.length && d.categories.every((c, i) => c.name === DEFAULT_CATEGORIES[i] && !c.archived);

function mergeSettings(l, r) {
  const remoteWins = !untouched(r.settings) && (untouched(l.settings) || r.settingsUpdatedAt > l.settingsUpdatedAt);
  const [win, other] = remoteWins ? [r.settings, l.settings] : [l.settings, r.settings];
  const out = { ...win, theme: l.settings.theme };
  for (const k of ['fullName', 'position', 'department']) if (!out[k].trim()) out[k] = other[k];
  return out;
}
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function merge(l, r) {
  const deletions = new Map();
  for (const d of [...l.deletions, ...r.deletions]) if (!(deletions.get(d.uid)?.deletedAt >= d.deletedAt)) deletions.set(d.uid, d);
  const alive = (x) => !(deletions.get(x.uid)?.deletedAt >= x.updatedAt);
  /** Есть с обеих сторон — более поздняя правка, при равенстве своя. */
  const join = (a, b) => {
    const m = new Map(a.map((x) => [x.uid, x]));
    for (const x of b) if (!m.has(x.uid) || x.updatedAt > m.get(x.uid).updatedAt) m.set(x.uid, x);
    return [...m.values()];
  };
  const trips = join(l.trips, r.trips).filter(alive);
  const tripIds = new Set(trips.map((t) => t.uid));
  const children = (key) => {
    const of = (d) => d.trips.flatMap((t) => t[key].map((item) => ({ uid: item.uid, updatedAt: item.updatedAt, trip: t.uid, item })));
    return join(of(l), of(r)).filter((c) => alive(c) && tripIds.has(c.trip));
  };
  const expenses = children('expenses'), advances = children('advances');

  // Одинаковые названия — одна категория: неудалённая с наименьшим uid.
  const used = new Set(expenses.map((e) => e.item.categoryUid)), alias = new Map(), names = new Map(), categories = [];
  for (const c of join(l.categories, r.categories)) { const k = c.name.trim().toLowerCase(); names.set(k, [...(names.get(k) || []), c]); }
  for (const same of names.values()) {
    same.sort((a, b) => cmp(a.uid, b.uid));
    const keep = same.find(alive) || same[0];
    for (const c of same) alias.set(c.uid, keep.uid);
    if (alive(keep)) categories.push(keep);
    else if (same.some((c) => used.has(c.uid))) categories.push({ ...keep, archived: true });
  }
  const order = (a, b) => cmp(a.date, b.date) || cmp(a.uid, b.uid);
  return {
    ...l, formatVersion: VERSION, settings: mergeSettings(l, r), settingsUpdatedAt: Math.max(l.settingsUpdatedAt, r.settingsUpdatedAt),
    categories: categories.sort((a, b) => a.sortOrder - b.sortOrder || cmp(a.name, b.name)),
    trips: trips.sort((a, b) => cmp(a.startDate, b.startDate)).map((t) => ({
      ...t,
      expenses: expenses.filter((c) => c.trip === t.uid).map(({ item }) => ({ ...item, categoryUid: alias.get(item.categoryUid) ?? item.categoryUid })).sort(order),
      advances: advances.filter((c) => c.trip === t.uid).map((c) => c.item).sort(order),
    })),
    deletions: [...deletions.values()].sort((a, b) => cmp(a.uid, b.uid)),
  };
}

// ---- хранилище

export class Store {
  onchange = () => {};
  constructor(db) { this.db = db; this.data = db.get('data') ? normalize(db.get('data')) : emptyData(); }
  /** Замена данных целиком (синхронизация, загрузка копии). */
  replace(d) { this.data = d; return this.db.set('data', d); }
  #edit(d) { const p = this.replace(d); this.onchange(); return p; }
  /** Часы устройств расходятся: новая правка всё равно позже предыдущей. */
  #now(old) { return Math.max(Date.now(), (old?.updatedAt ?? 0) + 1); }
  trip(uid) { return this.data.trips.find((t) => t.uid === uid); }
  category(uid) { return this.data.categories.find((c) => c.uid === uid)?.name ?? ''; }
  get base() { return this.data.settings.baseCurrency; }

  saveTrip(t) {
    const old = this.trip(t.uid), at = this.#now(old);
    const rates = new Map(t.fixedRates ? t.rates.map((r) => [r.currency, r.rate]) : []);
    // Единый курс сразу ставится всем операциям командировки в этих валютах.
    const fix = (x) => (rates.has(x.currency) && rates.get(x.currency) !== x.rate ? { ...x, rate: rates.get(x.currency), updatedAt: this.#now(x) } : x);
    const saved = { ...TRIP, id: 0, ...t, uid: t.uid || newUid(), updatedAt: at, expenses: (old?.expenses ?? []).map(fix), advances: (old?.advances ?? []).map(fix) };
    const trips = [...this.data.trips.filter((x) => x.uid !== saved.uid), saved].sort((a, b) => cmp(a.startDate, b.startDate));
    this.#edit({ ...this.data, trips });
    return saved.uid;
  }
  #delete(kind, uid, old, change) {
    return this.#edit({ ...change, deletions: [...this.data.deletions.filter((d) => d.uid !== uid), { uid, kind, deletedAt: this.#now(old) }] });
  }
  deleteTrip(uid) { return this.#delete('trip', uid, this.trip(uid), { ...this.data, trips: this.data.trips.filter((t) => t.uid !== uid) }); }
  #children(tripUid, key, f) { return { ...this.data, trips: this.data.trips.map((t) => (t.uid === tripUid ? { ...t, [key]: f(t[key]).sort((a, b) => cmp(a.date, b.date) || cmp(a.uid, b.uid)) } : t)) }; }
  /** key: expenses | advances. uid записи при правке не меняется. */
  saveItem(tripUid, key, x) {
    const old = this.trip(tripUid)[key].find((e) => e.uid === x.uid);
    const saved = { id: 0, ...(key === 'expenses' ? { categoryId: 0 } : {}), ...x, uid: x.uid || newUid(), updatedAt: this.#now(old) };
    return this.#edit(this.#children(tripUid, key, (l) => [...l.filter((e) => e.uid !== saved.uid), saved]));
  }
  deleteItem(tripUid, key, uid) {
    const old = this.trip(tripUid)[key].find((e) => e.uid === uid);
    return this.#delete(key === 'expenses' ? 'expense' : 'advance', uid, old, this.#children(tripUid, key, (l) => l.filter((e) => e.uid !== uid)));
  }
  addCategory(name) {
    const same = this.data.categories.find((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (same) { if (same.archived) this.saveCategory({ ...same, archived: false }); return same.uid; }
    const c = { id: 0, name: name.trim(), sortOrder: Math.max(-1, ...this.data.categories.map((x) => x.sortOrder)) + 1, archived: false, uid: newUid(), updatedAt: Date.now() };
    this.#edit({ ...this.data, categories: [...this.data.categories, c] });
    return c.uid;
  }
  saveCategory(c) { return this.#edit({ ...this.data, categories: this.data.categories.map((x) => (x.uid === c.uid ? { ...c, updatedAt: this.#now(x) } : x)) }); }
  deleteCategory(uid) { return this.#delete('category', uid, this.data.categories.find((c) => c.uid === uid), { ...this.data, categories: this.data.categories.filter((c) => c.uid !== uid) }); }
  saveSettings(s) { return this.#edit({ ...this.data, settings: { ...this.data.settings, ...s }, settingsUpdatedAt: this.#now({ updatedAt: this.data.settingsUpdatedAt }) }); }
  /** Файлы, на которые данные больше не ссылаются (старше суток: начатый расход ещё не сохранён). */
  async cleanup() {
    const used = attachmentNames(this.data);
    for (const n of await this.db.fileNames()) if (!used.has(n) && (await this.db.file(n)).at < Date.now() - 86400000) await this.db.delFile(n);
  }
}

// ---- курсы ЦБ РФ. Сам cbr.ru браузеру не отвечает (нет разрешения для страниц), поэтому зеркало с теми же курсами.

const cache = new Map();
/** { rate, date } | { problem, notListed? } */
export async function cbrRate(currency, base, date, get = (u) => fetch(u, { signal: AbortSignal.timeout(15000), credentials: 'omit' })) {
  let day = cache.get(date);
  if (!day) {
    // В выходные отдельного файла может не быть: действует последний установленный курс.
    const d = new Date(Math.min(Date.parse(date + 'T00:00:00Z'), Date.now() + 86400000));
    try {
      for (let i = 0; i < 12 && !day; i++, d.setUTCDate(d.getUTCDate() - 1)) {
        const iso = d.toISOString().slice(0, 10);
        const r = await get(`https://www.cbr-xml-daily.ru/archive/${iso.replaceAll('-', '/')}/daily_json.js`);
        if (r.status === 404) continue;
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        day = { date: iso, rub: Object.fromEntries(Object.values((await r.json()).Valute).map((v) => [v.CharCode, v.Value / v.Nominal])) };
      }
    } catch (e) { console.warn('Курс ЦБ:', e); }
    if (!day) return { problem: 'Нет связи с ЦБ РФ — проверьте интернет или введите курс вручную' };
    if (date < today()) cache.set(date, day);
  }
  const rub = (c) => (c === 'RUB' ? 1 : day.rub[c]);
  for (const c of [currency, base]) if (!rub(c)) return { notListed: c, problem: `ЦБ РФ не устанавливает курс для ${c} — посчитайте через USD или введите вручную` };
  return { rate: roundRate(rub(currency) / rub(base)), date: day.date };
}
