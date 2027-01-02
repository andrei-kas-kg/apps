// «Моя энотека» в браузере: экраны. Правила — model.js, обмен с Диском — sync.js.
import * as C from './catalog.js';
import cfg from './config.js';
import * as M from './model.js';
import { block, start } from './shell.js';
import { syncEnoteka } from './sync.js';
import { sharedWarehouses, showWarehouses } from './shared-ui.js';
import { ask, button, check, chips, dialog, field, h, icon, iconButton, pick, save, select, tell, text, toast, toJpeg } from './ui.js';
import { Yandex } from './yandex.js';
import { readZip, writeZip } from './zip.js';

let shell, store;
const f = { query: '', group: null, sort: 'NAME', asc: true, location: '' };
const when = (at) => new Date(at).toLocaleString('ru', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const total = (l) => l.reduce((a, d) => a + d.quantity, 0);

// ---- фото

const urls = new Map();
/** Картинка из хранилища; адрес запоминается, чтобы список не мигал при перерисовке. */
function image(name, cls) {
  const img = h('img', { class: cls, alt: '', decoding: 'async' });
  if (urls.has(name)) img.src = urls.get(name);
  else store.db.file(name).then((x) => { if (!x) return; if (!urls.has(name)) urls.set(name, URL.createObjectURL(new Blob([x.bytes], { type: 'image/jpeg' }))); img.src = urls.get(name); });
  return img;
}
const pic = (d) => (d.photos[0] ? image(d.photos[0], 'pic') : h('span', { class: 'pic' }, C.emoji(d.type)));

// ---- списки

function listView(stock) {
  const all = store.drinks, list = M.filter(stock ? all.filter((d) => d.quantity > 0) : all, f, store.place), locs = store.locations;
  const row = (d) => { const [a, b] = M.lines(d), place = store.place(d); return h('button', { type: 'button', class: 'row', onclick: () => editDrink(d.id) }, pic(d), h('span', { class: 'grow' }, h('span', null, M.title(d)), a && h('small', null, a), b && h('small', null, b), place && h('small', null, '📍 ' + place)), h('span', { class: 'qty' + (d.quantity > 0 ? '' : ' none') }, d.quantity > 0 ? `${d.quantity} ${M.unit(d)}` : 'нет')); };
  const grouped = shell.db.get('grouped', true) !== 'off', sections = grouped ? C.groups.map((g) => [g, list.filter((d) => C.group(d.type) === g)]).filter((g) => g[1].length) : [['', list]];
  return {
    title: stock ? 'В наличии' : 'Номенклатура', wide: true,
    fab: stock ? [h('button', { class: 'fab', type: 'button', onclick: () => editDoc('WRITEOFF') }, icon('minus'), 'Списание'), h('button', { class: 'fab', type: 'button', onclick: () => editDoc('RECEIPT') }, icon('plus'), 'Поступление')] : h('button', { class: 'fab', type: 'button', onclick: () => editDrink() }, icon('plus'), 'Карточка'),
    body: [
      h('div', { class: 'tools' }, text(f.query, (v) => { f.query = v; shell.render(); }, { type: 'search', placeholder: 'Найти в коллекции', 'data-key': 'q', 'aria-label': 'Поиск' }),
        locs.length > 0 && select([['', 'Все места'], ...places()], f.location, (v) => { f.location = v; shell.render(); }, { 'aria-label': 'Место хранения' }),
        select(M.SORTS.map(([k, t]) => [k, t]), f.sort, (v) => { f.sort = v; shell.render(); }, { 'aria-label': 'Сортировка' }), button(f.asc ? '↑' : '↓', () => { f.asc = !f.asc; shell.render(); }, '', { 'aria-label': f.asc ? 'По возрастанию' : 'По убыванию' })),
      stock && button('Общие склады', () => shell.sync.provider.signedIn ? showWarehouses(shell, store) : shell.go('settings')),
      chips([[null, 'Все'], ...C.groups.map((g) => [g, g])], f.group, (v) => { f.group = v; shell.render(); }),
      h('div', { class: 'titled' }, h('span', null, stock ? `${total(list)} шт. · ${list.length} поз. · ${M.fmtLiters(list.reduce((a, d) => a + (d.volumeMl || 0) * d.quantity, 0) / 1000)}` : `Позиций: ${list.length}`), button(grouped ? 'Без групп' : 'По группам', async () => { await shell.db.set('grouped', grouped ? 'off' : null); shell.render(); }, 'link')),
      !list.length && h('div', { class: 'empty' }, !all.length ? 'Коллекция пуста. Создайте карточку в разделе «Номенклатура» или нажмите «Поступление».' : stock && !f.query && !f.group && !f.location ? 'Сейчас ничего нет в наличии. Все позиции — в разделе «Номенклатура».' : 'Ничего не найдено'),
      sections.map(([g, l]) => l.length > 0 && [g && h('div', { class: 'daytitle' }, h('span', null, `${g} (${l.length})`), stock && h('span', null, `${total(l)} шт.`)), h('div', { class: 'rows' }, l.map(row))]),
    ],
  };
}
/** Места деревом: внутренние — с отступом. */
const places = () => { const l = store.locations, by = (a, b) => a.name.localeCompare(b.name, 'ru'); return l.filter((x) => !x.parentId).sort(by).flatMap((a) => [[a.id, a.name], ...l.filter((x) => x.parentId === a.id).sort(by).map((x) => [x.id, '\u00a0\u00a0\u00a0' + x.name])]); };

function docsView() {
  const docs = [...store.docs].sort((a, b) => b.at - a.at);
  return {
    title: 'Документы', fab: h('button', { class: 'fab', type: 'button', onclick: () => editDoc('RECEIPT') }, icon('plus'), 'Поступление'),
    body: [h('div', { class: 'btns' }, Object.entries(M.DOCS).map(([k, t]) => button(t, () => editDoc(k)))),
      docs.length ? h('div', { class: 'rows' }, docs.map((d) => h('button', { type: 'button', class: 'row', onclick: () => editDoc(d.kind, d) }, h('span', { class: 'pic' }, { RECEIPT: '＋', WRITEOFF: '−', INVENTORY: '✓' }[d.kind]),
        h('span', { class: 'grow' }, h('span', null, `${M.DOCS[d.kind]} · ${when(d.at)}`), h('small', null, [d.kind !== 'INVENTORY' && d.reason, d.note, `${d.lines.length} поз.${d.kind === 'INVENTORY' ? '' : `, ${d.lines.reduce((a, l) => a + l.qty, 0)} шт.`}`].filter(Boolean).join(' · ')), h('small', null, d.lines.map((l) => store.drink(l.drinkId)).filter(Boolean).map(M.title).join(', ')))))) : h('div', { class: 'empty' }, 'Документов пока нет. Поступления, списания и инвентаризации появятся здесь: их можно открыть, исправить или удалить.')],
  };
}

function reportView() {
  const r = M.report(store.drinks, store.place), n = (v) => M.fmtLiters(v).replace(' л', '');
  return {
    title: 'Отчёт по наличию',
    body: [h('div', { class: 'sums' }, [['Позиций', `${r.inStock} из ${r.positions}`], ['Бутылок', r.bottles], ['Литров', n(r.liters)]].map(([t, v]) => h('div', null, h('small', null, t), h('b', null, String(v))))),
      r.unknownVolume > 0 && h('p', { class: 'hint' }, `У ${r.unknownVolume} поз. объём не указан — в литры они не входят.`),
      h('div', { class: 'btns' }, button('Таблица CSV', () => save('enoteka.csv', M.csv([...store.drinks].sort((a, b) => M.title(a).localeCompare(M.title(b), 'ru')), store.place), 'text/csv')), button('Скопировать текстом', async () => { try { await navigator.clipboard.writeText(M.reportText(r)); toast('Отчёт скопирован'); } catch { save('enoteka.txt', M.reportText(r), 'text/plain'); } })),
      r.sections.map(([t, rows]) => block(t, h('table', { class: 'tbl' }, h('tr', null, ['', 'шт.', 'поз.', 'литров'].map((x) => h('th', null, x))), rows.map((g) => h('tr', null, [g.name, g.bottles, g.positions, n(g.liters)].map((x) => h('td', null, String(x)))))))),
      r.recent.length > 0 && block(`Движение за 30 дней: списано ${r.writtenOff}, добавлено ${r.added}`, r.recent.slice(0, 50).map((m) => move(m, M.title(m.drink)))),
      r.out.length > 0 && block(`Закончилось (${r.out.length})`, h('p', null, r.out.map(M.title).join(', ')))],
  };
}
const move = (m, title) => h('div', { class: 'titled' }, h('span', null, h('small', null, when(m.at)), ' ', [title, m.reason, m.note].filter(Boolean).join(' · ')), h('b', { class: m.delta > 0 ? 'good' : 'err' }, (m.delta > 0 ? '+' : '−') + Math.abs(m.delta)));

// ---- карточка

function editDrink(id, done) {
  const old = id && store.drink(id), [l1, l2] = store.defaults(), d = old ? structuredClone(old) : { ...M.newDrink(), location1: l1, location2: l2 };
  const s = Object.fromEntries(['abv', 'volumeMl', 'sugarGl', 'vintage', 'bottledYear'].map((k) => [k, d[k] == null ? '' : String(d[k]).replace('.', ',')])), year = new Date().getFullYear();
  const box = dialog({
    title: old ? 'Карточка' : 'Новый напиток',
    build: (redraw) => {
      const cat = C.category(d.type), known = C.find(d.type), wine = C.isWine(d.type);
      const group = (label, ...x) => h('div', { class: 'group' }, h('small', null, label), x);
      // Кнопка второй раз снимает выбор; своё значение — в поле рядом.
      const choice = (label, key, options, own) => group(label, chips([...options.map((o) => [o, o]), ...(d[key] && !options.includes(d[key]) ? [[d[key], d[key]]] : [])], d[key], (v) => { d[key] = d[key] === v ? '' : v; redraw(); }), own && h('input', { type: 'text', class: 'own', placeholder: own, 'aria-label': `${label}: ${own}`, onchange: (e) => { if (e.target.value.trim()) { d[key] = e.target.value.trim(); redraw(); } } }));
      const number = (label, key, options, show, hint) => group(label, options.length > 0 && chips(options.map((o) => [o, show(o)]), M.parseNum(s[key]), (v) => { s[key] = M.parseNum(s[key]) === v ? '' : String(v).replace('.', ','); redraw(); }), h('input', { type: 'text', inputMode: 'decimal', class: 'own', value: s[key], placeholder: hint, 'aria-label': label, oninput: (e) => { s[key] = e.target.value; }, onchange: redraw }));
      const list = (label, key, options, none) => field(label, select([['', none], ...[...new Set([...options, ...(d[key] ? [d[key]] : [])])].map((o) => [o, o])], d[key], (v) => { d[key] = v; redraw(); }));
      const top = store.locations.filter((l) => !l.parentId), inner = store.locations.filter((l) => l.parentId && l.parentId === d.location1);
      return [
        old && h('div', { class: 'titled' }, h('b', null, `В наличии: ${store.drink(id)?.quantity ?? 0} ${M.unit(d)}`), h('small', null, 'Остаток меняют документы')),
        h('div', { class: 'photos' }, d.photos.map((p, i) => h('div', { class: 'photo' }, h('button', { type: 'button', 'aria-label': 'Открыть фото', onclick: () => dialog({ title: M.title(d), wide: true, guard: false, build: () => h('div', { class: 'view' }, image(p)) }) }, image(p)), iconButton('close', 'Убрать фото', () => { d.photos.splice(i, 1); redraw(); })))),
        h('div', { class: 'btns' }, matchMedia('(pointer: coarse)').matches && button('Снять фото', () => photo(true)), button('Добавить фото', () => photo(false))),
        top.length > 0 && h('div', { class: 'pair' }, field('Место хранения', select([['', 'Не указано'], ...top.map((l) => [l.id, l.name])], d.location1, (v) => { d.location1 = v; d.location2 = ''; redraw(); })), inner.length > 0 && field('Внутри', select([['', 'Не указано'], ...inner.map((l) => [l.id, l.name])], d.location2, (v) => { d.location2 = v; }))),
        group('Тип', chips(C.popularTypes.map((t) => [t, C.shortName(t)]), d.type, (v) => { d.type = v; redraw(); }), select([['', 'Другой тип…'], ...[...new Set([...C.categories.map((c) => c.name), ...(d.type ? [d.type] : [])])].map((t) => [t, t])], d.type, (v) => { d.type = v; redraw(); }, { 'aria-label': 'Тип' })),
        known?.subtypes && choice(cat.subtypeLabel, 'subtype', known.subtypes, 'свой вариант'),
        field('Название', text(d.name, (v) => { d.name = v; }, { placeholder: 'Например, Chateau Lafleur' })),
        list('Страна', 'country', [...cat.countries, ...C.countries], 'Не указана'),
        wine && choice('Цвет', 'color', C.colors), wine && (known.sugarGl ? number('Сахар, г/дм³', 'sugarGl', known.sugarGl, String, 'свой') : choice('Сахар', 'sweetness', C.sweetness)),
        known?.aging && choice('Выдержка', 'aging', known.aging, 'своя'),
        number('Крепость, %', 'abv', cat.abv, M.fmtAbv, 'своя'), number('Объём, мл', 'volumeMl', cat.volumes, M.fmtVolume, 'свой'),
        h('div', { class: 'pair' }, wine && field('Год урожая', text(s.vintage, (v) => { s.vintage = v; }, { inputMode: 'numeric', placeholder: String(year - 3) })), field('Год розлива', text(s.bottledYear, (v) => { s.bottledYear = v; }, { inputMode: 'numeric', placeholder: String(year) }))),
        choice('Упаковка', 'packaging', C.packaging), d.packaging && field('Что ещё лежит в коробке', text(d.extras, (v) => { d.extras = v; })),
        old?.history.length > 0 && [h('h3', null, 'Движения'), [...old.history].sort((a, b) => b.at - a.at).slice(0, 30).map((m) => move(m))],
      ];
    },
    actions: (close) => [old && button('Удалить', async () => {
      if (store.drink(id)?.history.length) return tell('Нельзя удалить', 'По этой позиции есть движения. Сначала удалите или исправьте эти документы.');
      if (await ask('Удалить карточку?', 'Она удалится и на других устройствах.', 'Удалить', true)) { close(); store.deleteDrink(id); }
    }, 'danger left'), button('Отмена', close), button('Сохранить', () => {
      if (!d.type.trim() && !d.name.trim()) return toast('Выберите тип или введите название');
      for (const [k, t] of [['abv', 'Крепость'], ['volumeMl', 'Объём'], ['sugarGl', 'Сахар'], ['vintage', 'Год урожая'], ['bottledYear', 'Год розлива']]) { const v = M.parseNum(s[k]); if (s[k].trim() && (v == null || (k !== 'abv' && !Number.isInteger(v)) || (k === 'abv' && v > 100) || v > 100000)) return toast(`Проверьте поле «${t}»`); d[k] = v; }
      const c = C.find(d.type), wine = !!c?.wine;
      close(); const saved = store.saveDrink({ ...d, name: d.name.trim(), extras: d.packaging ? d.extras.trim() : '', subtype: c?.subtypes ? d.subtype : '', aging: c?.aging ? d.aging : '', color: wine ? d.color : '', sweetness: wine && !c.sugarGl ? d.sweetness : '', sugarGl: c?.sugarGl ? d.sugarGl : null, vintage: wine ? d.vintage : null });
      done?.(saved);
    }, 'primary')],
  });
  async function photo(camera) {
    for (const x of await pick('image/*', !camera, camera && 'environment')) try { const name = `p_${M.uuid()}.jpg`; await store.db.putFile({ name, type: 'image/jpeg', bytes: await toJpeg(x, 1600, 0.85), at: Date.now() }); d.photos.push(name); } catch (e) { console.warn(e); toast(`Не удалось добавить «${x.name}»`); }
    box.redraw();
  }
}

// ---- документ

function editDoc(kind, old) {
  const inv = kind === 'INVENTORY', off = kind === 'WRITEOFF', reasons = kind === 'RECEIPT' ? C.restockReasons : C.writeOffReasons;
  const doc = old ? structuredClone(old) : { id: '', kind, at: 0, reason: inv ? 'Инвентаризация' : reasons[0], note: '', lines: [], zeroMissing: false };
  const max = (id) => (off ? store.before(id, old?.id) : 9999);
  const addLine = (id, qty) => { if (!doc.lines.some((l) => l.drinkId === id)) doc.lines.push({ drinkId: id, qty }); };
  const box = dialog({
    title: M.DOCS[kind] + (old ? ' · исправление' : ''),
    build: (redraw) => [
      old && h('small', null, when(old.at)),
      !inv && h('div', { class: 'group' }, h('small', null, 'Причина'), chips([...reasons, ...(reasons.includes(doc.reason) ? [] : [doc.reason])].map((r) => [r, r]), doc.reason, (v) => { doc.reason = v; redraw(); }), h('input', { type: 'text', placeholder: 'Своя причина', 'aria-label': 'Своя причина', onchange: (e) => { if (e.target.value.trim()) { doc.reason = e.target.value.trim(); redraw(); } } })),
      field('Комментарий', text(doc.note, (v) => { doc.note = v; }, { placeholder: inv ? 'Например: плановая проверка, переезд…' : 'Необязательно' })),
      inv && [check('Обнулить позиции, которых нет в документе', doc.zeroMissing ? 'Всё, что есть в наличии, но не добавлено в документ, будет списано до нуля' : 'Меняются только позиции из документа', doc.zeroMissing, (v) => { doc.zeroMissing = v; redraw(); })],
      h('h3', null, `Позиции${doc.lines.length ? ` · ${doc.lines.length}` : ''}`),
      h('div', { class: 'rows' }, doc.lines.map((l, i) => {
        const d = store.drink(l.drinkId), was = store.before(l.drinkId, old?.id), set = (q) => { l.qty = Math.max(inv ? 0 : 1, Math.min(max(l.drinkId), q)); redraw(); };
        return h('div', { class: 'row' }, h('span', { class: 'grow' }, h('span', null, d ? M.title(d) : 'Удалённая карточка'), h('small', null, inv ? `Было: ${was}${l.qty === was ? ', без изменений' : `, разница: ${l.qty > was ? '+' : '−'}${Math.abs(l.qty - was)}`}` : `В наличии: ${was}`)),
          h('span', { class: 'step' }, iconButton('minus', 'Меньше', () => set(l.qty - 1)), h('input', { type: 'text', inputMode: 'numeric', value: l.qty, 'aria-label': 'Количество', onchange: (e) => set(parseInt(e.target.value, 10) || 0) }), iconButton('plus', 'Больше', () => set(l.qty + 1)), iconButton('close', 'Убрать', () => { doc.lines.splice(i, 1); redraw(); })));
      })),
      h('div', { class: 'btns' }, button('Добавить позицию', choose), kind === 'RECEIPT' && button('Новая карточка', () => editDrink(null, (id) => { addLine(id, 1); redraw(); })), inv && button('Добавить все', () => { for (const d of candidates()) addLine(d.id, store.before(d.id, old?.id)); redraw(); })),
    ],
    actions: (close) => [old && button('Удалить', async () => { if (await ask('Удалить документ?', 'Остатки вернутся к состоянию до этого документа.', 'Удалить', true)) { close(); store.deleteDoc(old.id); } }, 'danger left'), button('Отмена', close), button(old ? 'Сохранить' : 'Провести', () => {
      if (!doc.lines.length && !(inv && doc.zeroMissing)) return toast('Добавьте хотя бы одну позицию');
      if (off && doc.lines.some((l) => l.qty > max(l.drinkId))) return toast('Списать можно только то, что есть в наличии');
      close(); store.postDoc(doc);
    }, 'primary')],
  });
  function candidates() { const have = new Set(doc.lines.map((l) => l.drinkId)); return store.drinks.filter((d) => !have.has(d.id) && (!off || store.before(d.id, old?.id) > 0)).sort((a, b) => C.groups.indexOf(C.group(a.type)) - C.groups.indexOf(C.group(b.type)) || M.title(a).localeCompare(M.title(b), 'ru')); }
  function choose() {
    let q = '';
    const d = dialog({
      title: 'Добавить позицию', guard: false,
      build: (redraw) => { const l = M.filter(candidates(), { ...f, query: q, group: null, location: '' }, store.place); return [text(q, (v) => { q = v; redraw(); }, { placeholder: 'Поиск', 'data-focus': true, 'data-key': 'pick' }), l.length ? h('div', { class: 'rows' }, l.map((x) => h('button', { type: 'button', class: 'row', onclick: () => { addLine(x.id, inv ? store.before(x.id, old?.id) : 1); d.close(); box.redraw(); } }, pic(x), h('span', { class: 'grow' }, h('span', null, M.title(x)), h('small', null, M.lines(x)[0])), h('span', { class: 'num' }, x.quantity > 0 ? `${x.quantity} ${M.unit(x)}` : 'нет')))) : h('div', { class: 'empty' }, 'Подходящих карточек нет')]; },
    });
  }
}

// ---- места хранения

function placesBlock() {
  const l = store.locations;
  const row = (x) => h('button', { type: 'button', class: 'row', onclick: () => editPlace(x) }, h('span', { class: 'grow' }, h('span', { style: x.parentId ? 'padding-left:20px' : '' }, x.name), x.isDefault && h('small', { style: x.parentId ? 'padding-left:20px' : '' }, 'по умолчанию в новых карточках')));
  return block('Места хранения', store.linkedWarehouses.map((l) => button(l.name + ' · общий склад',
    () => shell.sync.provider.signedIn ? showWarehouses(shell, store, { initialFolder: l.sharedFolder }) : shell.go('settings'))), h('p', { class: 'hint' }, 'Например, дом, гараж, дача. Внутри — шкаф, балкон, полка.'), places().length > 0 && h('div', { class: 'rows' }, places().map(([id]) => row(l.find((x) => x.id === id)))), button('Добавить место', () => editPlace({ name: '', parentId: '', isDefault: false })));
}
function editPlace(x) {
  const p = { ...x }, top = store.locations.filter((l) => !l.parentId && l.id !== x.id);
  dialog({
    title: x.id ? 'Место хранения' : 'Новое место', build: () => [field('Название', text(p.name, (v) => { p.name = v; }, { 'data-focus': !x.id })), !x.id && top.length > 0 && field('Находится', select([['', 'Отдельное место'], ...top.map((l) => [l.id, `Внутри «${l.name}»`])], p.parentId, (v) => { p.parentId = v; })), check('По умолчанию', 'Подставлять в новые карточки', p.isDefault, (v) => { p.isDefault = v; })],
    actions: (close) => [x.id && !x.parentId && shell.sync.provider.signedIn && button('Открыть общий доступ', () => {
      close(); showWarehouses(shell, store, { initialSource: x.id });
    }), x.id && button('Удалить', async () => { if (await ask(`Удалить «${x.name}»?`, x.parentId ? '' : 'Вложенные места тоже будут удалены.', 'Удалить', true)) { close(); if (!store.deleteLocation(x.id)) toast('Нельзя удалить: место указано в карточках напитков'); } }, 'danger left'), button('Отмена', close), button('Сохранить', () => { if (!p.name.trim()) return toast('Введите название'); store.saveLocation({ ...p, name: p.name.trim() }); close(); }, 'primary')],
  });
}

// ---- копия

async function exportData() {
  const files = [['enoteka.json', JSON.stringify(store.data)]];
  for (const n of M.photoNames(store.data)) { const x = await store.db.file(n); if (x) files.push([`photos/${n}`, new Uint8Array(x.bytes)]); }
  save(`enoteka-${new Date().toISOString().slice(0, 10)}.zip`, new Blob(writeZip(files)), 'application/zip');
}
async function importData() {
  const [x] = await pick('.zip,application/zip');
  if (!x) return;
  try {
    const files = await readZip(await x.arrayBuffer()), json = files.get('enoteka.json');
    if (!json) throw new M.FormatError('В архиве нет enoteka.json');
    const d = M.normalize(JSON.parse(new TextDecoder().decode(json)));
    if (!await ask('Объединить данные из файла со своими?', `В файле карточек: ${d.drinks.filter((y) => !y.deleted).length}. У каждой записи останется более поздняя правка.`, 'Объединить')) return;
    for (const [n, b] of files) if (/^photos\/p_[\w-]+\.jpg$/.test(n)) await store.db.putFile({ name: n.slice(7), type: 'image/jpeg', bytes: b.slice().buffer, at: Date.now() });
    await store.replace(M.merge(store.data, d)); store.onchange(); toast('Данные загружены');
  } catch (e) { tell('Не удалось загрузить', e instanceof SyntaxError ? 'Файл повреждён' : e.message); }
}

start({
  key: 'enoteka', title: 'Моя энотека', cfg,
  hello: 'Карточки, документы и фото будут храниться в папке «Приложения» на вашем Яндекс Диске и станут общими с телефоном. Войдите в тот же аккаунт, что и там.',
  tabs: [{ id: 'stock', title: 'Наличие', icon: 'home', view: () => listView(true) }, { id: 'all', title: 'Карточки', icon: 'list', view: () => listView(false) }, { id: 'docs', title: 'Документы', icon: 'doc', view: docsView }, { id: 'report', title: 'Отчёт', icon: 'chart', view: reportView }],
  async init(s) {
    shell = s; store = new M.Store(s.db);
    store.onchange = () => { shell.render(); shell.sync.changed(); };
    store.cleanup().catch(console.warn);
  },
  provider: (db) => new Yandex({ ...cfg, diskRoot: 'disk:/Enoteka/' }, db, (disk, progress) => syncEnoteka(store, disk, progress)),
  settings: (s) => [placesBlock(), sharedWarehouses(s, store)], exportData, importData,
});
