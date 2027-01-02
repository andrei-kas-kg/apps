// Правила «Энотеки»: остатки, документы, отчёт, объединение. Те же, что в Models.kt, Repository.kt и Report.kt.
import * as C from './catalog.js';
import { md5 } from './md5.js';

export const VERSION = 4;
export class FormatError extends Error {}
export const uuid = () => crypto.randomUUID();

const DRINK = { type: '', aging: '', sugarGl: null, location1: '', location2: '', subtype: '', name: '', abv: null, color: '', sweetness: '', country: '', volumeMl: null, quantity: 1, vintage: null, bottledYear: null, packaging: '', extras: '', photos: [], history: [], createdAt: 0, updatedAt: 0, deleted: false };
const DOC = { kind: 'RECEIPT', at: 0, reason: '', note: '', lines: [], zeroMissing: false, updatedAt: 0, deleted: false };
const LOC = { name: '', parentId: '', isDefault: false, updatedAt: 0, deleted: false, sharedFolder: null };
const formatVersion = (locations) => locations.some((l) => l.sharedFolder) ? VERSION : 3;
const inWarehouse = (d, id, locations) => d.location1 === id || locations.some((l) => l.id === d.location2 && l.parentId === id);
const MOVE = { at: 0, delta: 0, reason: '', note: '', docId: '' };
export const newDrink = () => ({ id: uuid(), ...DRINK, quantity: 0, createdAt: Date.now() });

export function normalize(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.drinks)) throw new FormatError('Это не данные «Энотеки»');
  if (d.version > VERSION) throw new FormatError('Данные записаны более новой версией — обновите приложение');
  return {
    version: formatVersion(d.locations || []),
    drinks: d.drinks.map((x) => ({ ...DRINK, ...x, type: x.type === 'Игристое' ? 'Игристое вино' : x.type || '', history: (x.history || []).map((m) => ({ ...MOVE, ...m })) })),
    docs: (d.docs || []).map((x) => ({ ...DOC, ...x })), locations: (d.locations || []).map((x) => ({ ...LOC, ...x })),
  };
}
export function fingerprint(d) {
  const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).filter((k) => v[k] != null).sort().map((k) => [k, canon(v[k])])) : v);
  const by = (l) => [...l].sort((a, b) => (a.id < b.id ? -1 : 1));
  return md5(new TextEncoder().encode(JSON.stringify(canon({ drinks: by(d.drinks), docs: by(d.docs), locations: by(d.locations) }))));
}
/** Побеждает более поздняя правка записи; при равном времени остаётся своя. */
export function merge(local, remote) {
  const join = (a, b, newer = (l, r) => r.updatedAt > l.updatedAt) => {
    const merged = new Map(a.map((x) => [x.id, x]));
    for (const r of b) if (!merged.has(r.id) || newer(merged.get(r.id), r)) merged.set(r.id, r);
    return [...merged.values()];
  };
  const locations = join(local.locations, remote.locations, (l, r) => {
    if (!!l.sharedFolder !== !!r.sharedFolder) return !!r.sharedFolder;
    return r.updatedAt > l.updatedAt;
  });
  return { version: formatVersion(locations), drinks: join(local.drinks, remote.drinks), docs: join(local.docs, remote.docs).sort((a, b) => a.at - b.at), locations };
}
export const photoNames = (d) => new Set(d.drinks.filter((x) => !x.deleted).flatMap((x) => x.photos));

// ---- подписи

const num = (v, n) => String(Number(v.toFixed(n))).replace('.', ',');
export const fmtAbv = (v) => num(v, 2) + '%';
export const fmtVolume = (ml) => (ml < 250 ? `${ml} мл` : `${num(ml / 1000, 3)} л`);
export const fmtLiters = (v) => `${num(v, 2)} л`;
const join = (l, s = ' · ') => l.filter((x) => x != null && String(x).trim()).join(s);
export const title = (d) => (d.name.trim() ? (d.vintage && !d.name.includes(d.vintage) ? `${d.name} ${d.vintage}` : d.name) : join([d.type, d.subtype], ' ') || 'Без названия');
export function lines(d) {
  let kind = d.type === 'Вино' ? join([d.color, d.sweetness.toLowerCase()], ' ') : join([C.shortName(d.type), d.subtype, d.aging, d.color, d.sweetness]);
  if (kind) kind = kind[0].toUpperCase() + kind.slice(1);
  return [join([kind, d.country]), join([d.volumeMl && fmtVolume(d.volumeMl), d.abv != null && d.abv !== '' ? fmtAbv(d.abv) : null, d.sugarGl != null ? `сахар ${d.sugarGl} г/дм³` : null, d.bottledYear ? `розлив ${d.bottledYear}` : null, d.extras ? `+ ${d.extras}` : null])];
}
export const unit = (d) => ({ 'В коробке': 'кор.', 'Подарочный набор': 'наб.' })[d.packaging] || 'бут.';
export const DOCS = { RECEIPT: 'Поступление', WRITEOFF: 'Списание', INVENTORY: 'Инвентаризация' };
/** Дробное число из поля: «13,5»; пусто или не число — null. */
export const parseNum = (s) => { const t = String(s).trim().replace(',', '.'); return /^\d+(\.\d*)?$/.test(t) ? Number(t) : null; };

// ---- список

export const SORTS = [['NAME', 'Название', (d) => low(d.name)], ['TYPE', 'Тип', (d) => low(d.type)], ['ABV', 'Крепость', (d) => d.abv], ['COLOR', 'Цвет', (d) => low(d.color)], ['SWEETNESS', 'Сладость', (d) => low(d.sweetness)], ['COUNTRY', 'Страна', (d) => low(d.country)], ['VOLUME', 'Объём', (d) => d.volumeMl], ['VINTAGE', 'Год урожая', (d) => d.vintage], ['BOTTLED', 'Год розлива', (d) => d.bottledYear], ['QUANTITY', 'Количество', (d) => d.quantity], ['ADDED', 'Дата добавления', (d) => d.createdAt]];
const low = (s) => s.trim().toLowerCase() || null;
const compare = (sel, asc) => (a, b) => { const x = sel(a), y = sel(b); if (x == null || y == null) return (x == null) - (y == null); const c = typeof x === 'string' ? x.localeCompare(y, 'ru') : x - y; return asc ? c : -c; };
export function filter(list, f, place) {
  const q = f.query.trim().toLowerCase(), sel = SORTS.find((s) => s[0] === f.sort)[2], main = compare(sel, f.asc), name = compare(SORTS[0][2], true);
  return list.filter((d) => (!f.group || C.group(d.type) === f.group) && (!f.location || d.location1 === f.location || d.location2 === f.location)
    && (!q || [d.name, d.type, d.subtype, d.aging, d.country, d.color, d.sweetness, d.extras, d.packaging, place(d)].some((s) => s.toLowerCase().includes(q)))).sort((a, b) => main(a, b) || name(a, b));
}

// ---- отчёт

export function report(all, place) {
  const stock = all.filter((d) => d.quantity > 0), since = Date.now() - 30 * 864e5, sum = (l, f) => l.reduce((a, d) => a + f(d), 0), liters = (d) => (d.volumeMl || 0) * d.quantity / 1000;
  const by = (list, key) => { const m = new Map(); for (const d of list) { const k = key(d).trim() || 'Не указано'; m.set(k, [...(m.get(k) || []), d]); } return [...m].map(([name, l]) => ({ name, positions: l.length, bottles: sum(l, (d) => d.quantity), liters: sum(l, liters) })).sort((a, b) => b.bottles - a.bottles); };
  const recent = all.flatMap((d) => d.history.filter((m) => m.at >= since).map((m) => ({ drink: d, ...m }))).sort((a, b) => b.at - a.at), moved = recent.filter((m) => m.reason !== 'Корректировка');
  return {
    positions: all.length, inStock: stock.length, bottles: sum(stock, (d) => d.quantity), liters: sum(stock, liters), unknownVolume: stock.filter((d) => d.volumeMl == null).length,
    sections: [['По типу', by(stock, (d) => d.type)], ['По стране', by(stock, (d) => d.country)], ['Вино по цвету', by(stock.filter((d) => C.isWine(d.type) && d.color.trim()), (d) => d.color)], ['Коробки и наборы', by(stock.filter((d) => d.packaging.trim()), (d) => d.packaging)], ['По месту хранения', by(stock, place)]].filter((s) => s[1].length),
    out: all.filter((d) => d.quantity <= 0).sort((a, b) => title(a).localeCompare(title(b), 'ru')), recent,
    writtenOff: sum(moved.filter((m) => m.delta < 0), (m) => -m.delta), added: sum(moved.filter((m) => m.delta > 0), (m) => m.delta),
  };
}
export function reportText(r) {
  const s = ['Домашняя энотека — наличие', `Позиций в наличии: ${r.inStock} из ${r.positions}`, `Бутылок/наборов: ${r.bottles}`, `Общий объём: ${fmtLiters(r.liters)}${r.unknownVolume ? ` (у ${r.unknownVolume} поз. объём не указан)` : ''}`];
  for (const [t, rows] of r.sections) s.push('', t, ...rows.map((g) => `• ${g.name}: ${g.bottles} шт., ${g.positions} поз., ${fmtLiters(g.liters)}`));
  if (r.writtenOff || r.added) s.push('', `За 30 дней: списано ${r.writtenOff}, добавлено ${r.added}`);
  if (r.out.length) s.push('', 'Закончилось:', ...r.out.map((d) => '• ' + title(d)));
  return s.join('\n') + '\n';
}
export function csv(list, place) {
  const cell = (v) => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '\ufeff' + [['Тип', 'Подтип', 'Выдержка', 'Название', 'Крепость, %', 'Цвет', 'Сладость', 'Сахар, г/дм³', 'Страна', 'Объём, мл', 'Количество', 'Год урожая', 'Год розлива', 'Упаковка', 'В комплекте', 'Место хранения'],
    ...list.map((d) => [d.type, d.subtype, d.aging, d.name, d.abv == null ? '' : String(d.abv).replace('.', ','), d.color, d.sweetness, d.sugarGl, d.country, d.volumeMl, d.quantity, d.vintage, d.bottledYear, d.packaging, d.extras, place(d)])].map((r) => r.map(cell).join(';')).join('\n') + '\n';
}

// ---- хранилище

export class Store {
  onchange = () => {};
  #sharing = null;
  constructor(db) { this.db = db; this.data = db.get('data') ? normalize(db.get('data')) : { version: 3, drinks: [], docs: [], locations: [] }; }
  replace(d) { this.data = d; return this.db.set('data', d); }
  #edit(part) { this.replace({ ...this.data, ...part }).catch(() => {}); this.onchange(); }
  #put(key, x) { const l = this.data[key]; return l.some((o) => o.id === x.id) ? l.map((o) => (o.id === x.id ? x : o)) : [...l, x]; }
  /** Время новой правки записи — всегда позже прежней, даже если часы устройств расходятся. */
  #at(x) { return Math.max(Date.now(), (x?.updatedAt || 0) + 1); }
  get linkedWarehouses() { return this.data.locations.filter((l) => !l.deleted && l.sharedFolder); }
  #sharedRoots() { return new Set(this.data.locations.filter((l) => l.sharedFolder || l.id === this.#sharing).map((l) => l.id)); }
  #archivedDrinks(roots = this.#sharedRoots()) {
    const children = new Set(this.data.locations.filter((l) => roots.has(l.parentId)).map((l) => l.id));
    return this.data.drinks.filter((d) => roots.has(d.location1) || children.has(d.location2));
  }
  #archivedDocs(drinks = this.#archivedDrinks()) {
    const ids = new Set(drinks.map((d) => d.id));
    const archived = new Set(drinks.flatMap((d) => d.history).map((m) => m.docId).filter(Boolean));
    for (const doc of this.data.docs) if (doc.lines.some((line) => ids.has(line.drinkId))) archived.add(doc.id);
    return archived;
  }
  get drinks() {
    const archived = new Set(this.#archivedDrinks().map((d) => d.id));
    return this.data.drinks.filter((d) => !d.deleted && !archived.has(d.id));
  }
  get docs() {
    const archived = this.#archivedDocs();
    return this.data.docs.filter((d) => !d.deleted && !archived.has(d.id));
  }
  get locations() {
    const roots = this.#sharedRoots();
    return this.data.locations.filter((l) => !l.deleted && !roots.has(l.id) && !roots.has(l.parentId));
  }
  drink(id) { return this.drinks.find((d) => d.id === id); }

  async makeShared(id, publish) {
    if (this.#sharing) throw new FormatError('Дождитесь подключения склада');
    const source = this.data.locations.find((l) => l.id === id && !l.deleted && !l.parentId);
    if (!source) throw new FormatError('Склад не найден');
    if (source.sharedFolder) return publish(source, []);
    this.#sharing = id;
    try {
      const positions = this.data.drinks.filter((d) => !d.deleted && inWarehouse(d, id, this.data.locations))
        .map((d) => ({ id: d.id, name: title(d), qty: d.quantity }));
      const warehouse = await publish(source, positions);
      const location = { ...source, sharedFolder: warehouse.folder, isDefault: false, updatedAt: this.#at(source) };
      const updated = { ...this.data, version: VERSION, locations: this.#put('locations', location) };
      await this.db.set('data', updated);
      this.data = updated;
      return warehouse;
    } finally {
      this.#sharing = null;
      this.onchange();
    }
  }
  place = (d) => [d.location1, d.location2].map((id) => this.locations.find((l) => l.id === id)?.name).filter(Boolean).join(' · ');
  defaults() { const l = this.locations, l1 = l.find((x) => !x.parentId && x.isDefault)?.id || ''; return [l1, l.find((x) => x.parentId && x.isDefault && (!l1 || x.parentId === l1))?.id || '']; }

  /** Остаток и история меняются только документами — здесь берутся текущие. */
  saveDrink(d) {
    const now = this.data.drinks.find((x) => x.id === d.id);
    const roots = this.#sharedRoots();
    if (roots.has(d.location1) || this.data.locations.some((l) => l.id === d.location2 && roots.has(l.parentId))
        || this.#archivedDrinks(roots).some((x) => x.id === d.id)) throw new FormatError('Откройте общий склад для изменения остатков');
    this.#edit({ drinks: this.#put('drinks', { ...d, ...(now ? { quantity: now.quantity, history: now.history } : {}), deleted: false, updatedAt: this.#at(now) }) }); return d.id; }
  deleteDrink(id) { const d = this.drink(id); if (!d || d.history.length) return false; this.#edit({ drinks: this.#put('drinks', { ...d, deleted: true, photos: [], updatedAt: this.#at(d) }) }); return true; }

  #revert(docId) { return this.data.drinks.map((d) => { const m = d.history.filter((x) => x.docId === docId); return m.length ? { ...d, quantity: Math.max(0, d.quantity - m.reduce((a, x) => a + x.delta, 0)), history: d.history.filter((x) => x.docId !== docId), updatedAt: this.#at(d) } : d; }); }
  /** Остаток без учёта документа, который сейчас правят. */
  before(id, docId) { const d = this.drink(id); return d ? d.quantity - d.history.reduce((a, m) => a + (docId && m.docId === docId ? m.delta : 0), 0) : 0; }
  postDoc(doc) {
    const old = this.data.docs.find((d) => d.id === doc.id), saved = { ...DOC, ...doc, note: doc.note.trim(), id: doc.id || uuid(), at: doc.at || Date.now(), deleted: false, updatedAt: this.#at(old) };
    const archived = this.#archivedDrinks();
    const archivedIds = new Set(archived.map((d) => d.id));
    if (this.#archivedDocs(archived).has(saved.id) || saved.lines.some((l) => archivedIds.has(l.drinkId))) {
      throw new FormatError('Откройте общий склад для изменения остатков');
    }
    const qty = new Map();
    for (const l of saved.lines) qty.set(l.drinkId, (qty.get(l.drinkId) || 0) + l.qty);
    const drinks = this.#revert(saved.id).map((d) => {
      if (d.deleted || archivedIds.has(d.id)) return d;
      const q = qty.get(d.id) ?? (saved.kind === 'INVENTORY' && saved.zeroMissing ? 0 : null);
      if (q == null) return d;
      const delta = saved.kind === 'RECEIPT' ? q : saved.kind === 'WRITEOFF' ? -Math.min(q, d.quantity) : q - d.quantity;
      return delta ? { ...d, quantity: d.quantity + delta, history: [...d.history, { at: saved.at, delta, reason: saved.reason, note: saved.note, docId: saved.id }], updatedAt: this.#at(d) } : d;
    });
    this.#edit({ drinks, docs: this.#put('docs', saved) });
  }
  deleteDoc(id) { const d = this.data.docs.find((x) => x.id === id); if (d && !this.#archivedDocs().has(id)) this.#edit({ drinks: this.#revert(id), docs: this.#put('docs', { ...d, deleted: true, updatedAt: this.#at(d) }) }); }

  saveLocation(l) {
    const roots = this.#sharedRoots();
    if (roots.has(l.id) || roots.has(l.parentId) || this.data.locations.some((x) => x.id === l.id && roots.has(x.parentId))) return;
    const old = this.data.locations.find((x) => x.id === l.id), saved = { ...LOC, ...l, id: l.id || uuid(), deleted: false, sharedFolder: null, updatedAt: this.#at(old) };
    let locations = this.#put('locations', saved);
    if (saved.isDefault) locations = locations.map((x) => (x.id !== saved.id && x.isDefault && !x.parentId === !saved.parentId ? { ...x, isDefault: false, updatedAt: this.#at(x) } : x)); // по умолчанию — одно место на уровень
    this.#edit({ locations });
  }
  deleteLocation(id) {
    if (!this.locations.some((l) => l.id === id)) return false;
    const ids = new Set([id, ...this.locations.filter((l) => l.parentId === id).map((l) => l.id)]);
    if (this.drinks.some((d) => ids.has(d.location1) || ids.has(d.location2))) return false;
    this.#edit({ locations: this.data.locations.map((l) => (ids.has(l.id) ? { ...l, deleted: true, updatedAt: this.#at(l) } : l)) }); return true;
  }
  /** Фото, на которые никто не ссылается, — старше суток, чтобы не задеть открытую карточку. */
  async cleanup() { const used = photoNames(this.data); for (const n of await this.db.fileNames()) if (!used.has(n) && (await this.db.file(n))?.at < Date.now() - 864e5) await this.db.delFile(n); }
}
