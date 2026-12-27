// «Командировки» в браузере: экраны. Правила — model.js, обмен с Диском — sync.js.
import cfg from './config.js';
import CURRENCIES from './currencies.js';
import * as M from './model.js';
import { isPdf, pdfReport, reportName, xlsxReport } from './report.js';
import { block, start } from './shell.js';
import { syncTrips } from './sync.js';
import { amount, ask, button, check, chips, date, dialog, field, h, icon, iconButton, pick, save, select, tell, text, toast, toJpeg } from './ui.js';
import { Yandex } from './yandex.js';
import { readZip, writeZip } from './zip.js';

let shell, store;
const num = (t, cls = '') => h('span', { class: 'num ' + cls }, t);
const titleOf = (t) => t.destination.trim() || t.title.trim() || 'Без названия';
const DOCX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// ---- командировки

function tripsView() {
  const list = [...store.data.trips].sort((a, b) => (a.startDate < b.startDate ? 1 : -1));
  return {
    title: 'Командировки',
    actions: list.length ? button('Отчёт за период', periodReport, 'link') : null,
    fab: h('button', { class: 'fab', type: 'button', onclick: () => editTrip() }, icon('plus'), 'Командировка'),
    body: list.length ? list.map((t) => {
      const r = M.totals(t);
      return h('button', { type: 'button', class: 'block trip', onclick: () => shell.open(() => tripView(t.uid)) },
        h('div', { class: 'titled' }, h('b', null, titleOf(t)), num(M.moneyC(r.balance, store.base), r.balance < 0 ? 'err' : '')),
        t.destination.trim() && t.title.trim() && h('span', null, t.title), h('small', null, `${M.periodText(t)} · ${r.days} дн. · ${t.type === 'FOREIGN' ? 'загран' : 'по стране'}`));
    }) : h('div', { class: 'empty' }, 'Командировок пока нет. Добавьте первую кнопкой внизу или войдите в Яндекс в настройках, чтобы получить данные с других устройств.'),
  };
}

function tripView(uid) {
  const t = store.trip(uid);
  if (!t) { shell.page = null; return tripsView(); }
  const r = M.totals(t), base = store.base, kv = (k, v, cls = '') => h('div', { class: 'kv ' + cls }, h('span', null, k), num(v));
  const item = (key, x, title, note) => h('button', { type: 'button', class: 'row', onclick: () => editItem(uid, key, x) },
    h('span', { class: 'grow' }, h('span', null, title), h('small', null, [M.fmtDate(x.date), note].filter(Boolean).join(' · '))),
    h('span', { class: 'num' }, M.moneyC(M.convert(x.amount, x.rate), base), x.currency !== base && h('small', null, `${M.moneyC(x.amount, x.currency)} × ${M.formatRate(x.rate)}`)));
  return {
    title: titleOf(t), back: () => shell.open(null),
    actions: [iconButton('doc', 'Отчёт', () => reportDialog([t])), iconButton('edit', 'Изменить командировку', () => editTrip(t))],
    fab: h('button', { class: 'fab', type: 'button', onclick: () => editItem(uid, 'expenses') }, icon('plus'), 'Расход'),
    body: [
      block(null, t.title.trim() && t.destination.trim() && h('b', null, t.title), h('span', null, `${M.periodText(t)}, ${r.days} дн.`), t.comment && h('small', null, t.comment),
        kv('Получено', M.moneyC(r.issued, base)), kv('Расходы', '− ' + M.moneyC(r.expenses, base)), kv('Суточные', '− ' + M.moneyC(r.perDiem, base)), kv(...M.balanceText(r.balance, base).split(': '), 'total'),
        !r.completed && h('small', null, `Посчитано на ${M.fmtDate(r.asOf)}: командировка не завершена.`)),
      h('div', { class: 'titled' }, h('h2', null, 'Расходы'), button('Добавить', () => editItem(uid, 'expenses'), 'link')),
      t.expenses.length ? h('div', { class: 'rows' }, [...t.expenses].reverse().map((e) => item('expenses', e, store.category(e.categoryUid) || 'Без типа', [e.comment, e.attachments.length ? `документов: ${e.attachments.length}` : '', e.hasOriginal ? 'бумажный чек' : ''].filter(Boolean).join(' · ')))) : h('p', { class: 'hint' }, 'Расходов пока нет.'),
      r.byCategory.size > 1 && block('По типам', [...r.byCategory].sort((a, b) => b[1] - a[1]).map(([c, v]) => kv(store.category(c) || 'Без типа', M.moneyC(v, base)))),
      h('div', { class: 'titled' }, h('h2', null, 'Получено под отчёт'), button('Добавить', () => editItem(uid, 'advances'), 'link')),
      t.advances.length ? h('div', { class: 'rows' }, [...t.advances].reverse().map((a) => item('advances', a, a.comment || 'Поступление', ''))) : h('p', { class: 'hint' }, 'Поступлений пока нет.'),
      block('Суточные', r.lines.length ? r.lines.map((l) => kv(`${l.title}: ${l.days} дн. × ${M.money(l.rate)}`, M.moneyC(l.sum, base))) : h('small', null, 'Командировка ещё не началась.')),
      !t.completed && button('Завершить командировку', () => editTrip({ ...t, completed: true, endDate: t.endDate || (M.today() > t.startDate ? M.today() : t.startDate) }), 'wide'),
    ],
  };
}

// ---- правка командировки

function editTrip(trip) {
  const s = store.data.settings, base = store.base;
  let t = trip ? structuredClone(trip) : { uid: '', title: '', destination: '', type: 'DOMESTIC', startDate: M.today(), endDate: null, completed: false, perDiemRate: s.domesticRate, localRate: s.domesticRate, firstDayLocal: false, lastDayLocal: false, firstDaySkip: false, lastDaySkip: false, fixedRates: false, rates: [], comment: '' };
  let rate = M.toInput(t.perDiemRate) || '0', local = M.toInput(t.localRate ?? s.domesticRate) || '0', ratesDate = t.startDate, status = '', missed = [];
  const rates = t.rates.map((r) => ({ cur: r.currency, v: M.formatRate(r.rate) }));
  const foreign = () => t.type === 'FOREIGN';
  const mode = (d) => (t[d + 'DaySkip'] ? 'SKIP' : foreign() && t[d + 'DayLocal'] ? 'LOCAL' : 'NORMAL');
  const problem = () => {
    if (!t.destination.trim() && !t.title.trim()) return 'Укажите место назначения или цель';
    if (!t.startDate) return 'Укажите дату начала';
    if (t.endDate && t.endDate < t.startDate) return 'Окончание раньше начала';
    if (t.completed && !t.endDate) return 'У завершённой командировки нужна дата окончания';
    if (!(M.parseMoney(rate) >= 0) || (foreign() && !(M.parseMoney(local) >= 0))) return 'Проверьте суммы суточных';
    if (foreign() && t.fixedRates && rates.some((r) => !M.parseRate(r.v))) return 'Введите курс каждой валюты';
  };
  const d = dialog({
    title: trip ? 'Командировка' : 'Новая командировка',
    build: (redraw) => {
      const days = (day) => chips([['NORMAL', `Учитывать ${M.moneyShort(M.parseMoney(rate) || 0)}`], ...(foreign() ? [['LOCAL', `По стране ${M.moneyShort(M.parseMoney(local) || 0)}`]] : []), ['SKIP', 'Не учитывать']], mode(day),
        (m) => { t[day + 'DaySkip'] = m === 'SKIP'; t[day + 'DayLocal'] = m === 'LOCAL'; redraw(); });
      return [
        chips([['DOMESTIC', 'По стране'], ['FOREIGN', 'Загран']], t.type, (v) => { t.type = v; rate = M.toInput(v === 'FOREIGN' ? s.foreignRate : s.domesticRate); redraw(); }),
        field('Место назначения', text(t.destination, (v) => { t.destination = v; }, { 'data-focus': !trip })), field('Цель командировки', text(t.title, (v) => { t.title = v; })),
        h('div', { class: 'pair' }, field('Начало', date(t.startDate, (v) => { t.startDate = v; ratesDate = v || ratesDate; })), field('Окончание', date(t.endDate, (v) => { t.endDate = v || null; }))),
        check('Командировка завершена', t.completed ? 'Суточные начислены по дату окончания' : 'Суточные начисляются по сегодняшний день', t.completed, (on) => { t.completed = on; if (on && !t.endDate) t.endDate = M.today() > t.startDate ? M.today() : t.startDate; redraw(); }),
        h('h3', null, 'Суточные'),
        h('div', { class: 'pair' }, field(foreign() ? `Загран, ${base} в день` : `${base} в день`, amount(rate, (v) => { rate = v; })), foreign() && field(`По стране, ${base} в день`, amount(local, (v) => { local = v; }))),
        h('small', null, 'Первый день'), days('first'), h('small', null, 'Последний день — учитывается отдельно после завершения командировки'), days('last'),
        foreign() && [h('h3', null, 'Курс валют'), chips([[false, 'На дату каждой операции'], [true, 'Единый курс']], t.fixedRates, (v) => { t.fixedRates = v; redraw(); })],
        foreign() && t.fixedRates && [
          rates.map((r, i) => h('div', { class: 'rate-row' }, field(`${base} за 1 ${r.cur}`, amount(r.v, (v) => { r.v = v; })), missed.includes(r.cur) && button('Через USD', () => viaUsd(r.cur, ratesDate, (v) => { r.v = M.formatRate(v); redraw(); })), iconButton('close', `Убрать ${r.cur}`, () => { rates.splice(i, 1); redraw(); }))),
          h('div', { class: 'btns' }, button('Добавить валюту', () => pickCurrency((c) => { if (c !== base && !rates.some((r) => r.cur === c)) rates.push({ cur: c, v: '' }); redraw(); }))),
          rates.length > 0 && h('div', { class: 'rate-row' }, field('Курс ЦБ на дату', date(ratesDate, (v) => { ratesDate = v; })), button('Загрузить', async () => {
            const problems = []; missed = [];
            for (const r of rates) { const x = await M.cbrRate(r.cur, base, ratesDate || M.today()); if (x.rate) { r.v = M.formatRate(x.rate); status = `Курс ЦБ РФ на ${M.fmtDate(x.date)}`; } else { problems.push(x.problem); if (x.notListed) missed.push(r.cur); } }
            if (problems.length) status = problems.join('. ');
            redraw();
          })),
          status && h('small', null, status), h('small', null, 'При сохранении курс применится ко всем расходам и поступлениям командировки в этих валютах.')],
        field('Комментарий', text(t.comment, (v) => { t.comment = v; }, { rows: 2 })),
      ];
    },
    actions: (close) => [
      trip && store.trip(trip.uid) && button('Удалить', async () => { if (await ask('Удалить командировку?', `«${titleOf(t)}» со всеми расходами, поступлениями и документами будет удалена и на других устройствах.`, 'Удалить', true)) { close(); shell.page = null; store.deleteTrip(trip.uid); } }, 'danger left'),
      button('Отмена', close), button('Сохранить', () => {
        const p = problem();
        if (p) return toast(p);
        const f = foreign();
        const uid = store.saveTrip({ ...t, title: t.title.trim(), destination: t.destination.trim(), perDiemRate: M.parseMoney(rate), localRate: M.parseMoney(local) ?? s.domesticRate, firstDayLocal: f && t.firstDayLocal, lastDayLocal: f && t.lastDayLocal, fixedRates: f && t.fixedRates, rates: rates.filter((r) => M.parseRate(r.v)).map((r) => ({ currency: r.cur, rate: M.parseRate(r.v) })) });
        close(); shell.open(() => tripView(uid));
      }, 'primary')],
  });
  return d;
}

// ---- валюта и курс

function pickCurrency(done) {
  let q = '';
  const d = dialog({
    title: 'Валюта', guard: false,
    build: (redraw) => {
      const s = q.trim().toLowerCase(), hit = (x) => x.toLowerCase().startsWith(s) || x.toLowerCase().split(/[ (-]/).some((w) => w.startsWith(s));
      const list = CURRENCIES.map(([code, name, ...countries]) => ({ code, name, country: s ? countries.find(hit) : '', ok: !s || hit(code) || hit(name) || countries.some(hit) })).filter((x) => x.ok);
      return [text(q, (v) => { q = v; redraw(); }, { placeholder: 'Код, название или страна', 'data-focus': true, 'data-key': 'cur' }),
        h('div', { class: 'rows curlist' }, list.map((c) => h('button', { type: 'button', class: 'row', onclick: () => { d.close(); done(c.code); } }, h('b', null, c.code), h('span', { class: 'grow' }, h('span', null, c.name), c.country && h('small', null, c.country)))),
          /^[a-z]{3}$/.test(s) && !list.some((c) => c.code === s.toUpperCase()) && h('button', { type: 'button', class: 'row', onclick: () => { d.close(); done(s.toUpperCase()); } }, `Другая валюта: ${s.toUpperCase()}`))];
    },
  });
}

async function viaUsd(cur, day, done) {
  const usd = await M.cbrRate('USD', store.base, day || M.today());
  let units = '';
  dialog({
    title: `Курс ${cur} через USD`, guard: false,
    build: () => [h('p', null, usd.rate ? `1 USD = ${M.formatRate(usd.rate)} ${store.base} — курс ЦБ РФ на ${M.fmtDate(usd.date)}` : usd.problem), field(`Сколько ${cur} дают за 1 USD`, amount(units, (v) => { units = v; }, { 'data-focus': true }))],
    actions: (close) => [button('Отмена', close), button('Посчитать', () => { const u = M.parseRate(units); if (!u || !usd.rate) return toast('Введите число больше нуля'); close(); done(M.roundRate(usd.rate / u)); }, 'primary')],
  });
}

// ---- расход и поступление

function editItem(tripUid, key, item) {
  const trip = store.trip(tripUid), base = store.base, isExpense = key === 'expenses';
  const fixed = Object.fromEntries((trip.fixedRates ? trip.rates : []).map((r) => [r.currency, r.rate]));
  const cats = store.data.categories.filter((c) => !c.archived || c.uid === item?.categoryUid).sort((a, b) => a.sortOrder - b.sortOrder);
  const end = trip.completed && trip.endDate, now = M.today();
  const x = item ? structuredClone(item) : { uid: '', date: !isExpense ? now : now < trip.startDate ? trip.startDate : end && now > end ? end : now, amount: 0, currency: isExpense && trip.type === 'FOREIGN' ? [...trip.expenses].reverse().find((e) => e.currency !== base)?.currency || base : base, rate: 1, comment: '',
    ...(isExpense ? { categoryUid: cats[0]?.uid || '', hasOriginal: false, attachments: [] } : {}) };
  let sum = M.toInput(x.amount), rate = item ? M.formatRate(x.rate) : '', status = '', noRate = false, busy = false;
  const loadRate = async () => {
    status = ''; noRate = false;
    if (x.currency === base) return;
    if (fixed[x.currency]) { rate = M.formatRate(fixed[x.currency]); status = 'Единый курс командировки'; return d.redraw(); }
    const cur = x.currency, day = x.date;
    status = 'Загружаю курс ЦБ…'; d.redraw();
    const r = await M.cbrRate(cur, base, day);
    if (cur !== x.currency || day !== x.date || !d.el.isConnected) return;
    if (r.rate) { rate = M.formatRate(r.rate); status = `Курс ЦБ РФ на ${M.fmtDate(r.date)}`; } else { status = r.problem; noRate = !!r.notListed; }
    d.redraw();
  };
  const attach = async (capture) => {
    const files = await pick(capture ? 'image/*' : 'image/*,application/pdf', !capture, capture && 'environment');
    for (const f of files) {
      try {
        const pdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
        const bytes = pdf ? await f.arrayBuffer() : await toJpeg(f, 2400, 0.88);
        const name = `${crypto.randomUUID()}.${pdf ? 'pdf' : 'jpg'}`, type = pdf ? 'application/pdf' : 'image/jpeg';
        await store.db.putFile({ name, type, bytes, at: Date.now() });
        x.attachments.push({ id: 0, file: `attachments/${name}`, displayName: f.name || name, mimeType: type, hasOriginal: !pdf, inReport: true });
      } catch (e) { console.warn(e); toast(`Не удалось добавить «${f.name}»`); }
    }
    if (files.length) d.redraw();
  };
  const d = dialog({
    title: isExpense ? (item ? 'Расход' : 'Новый расход') : item ? 'Поступление' : 'Получено под отчёт',
    build: (redraw) => [
      h('div', { class: 'pair' }, field('Сумма', amount(sum, (v) => { sum = v; total(); }, { 'data-focus': !item, 'data-key': 'sum' })), field('Валюта', h('button', { type: 'button', class: 'btn', onclick: () => pickCurrency((c) => { x.currency = c; rate = ''; redraw(); loadRate(); }) }, x.currency))),
      x.currency !== base && [h('div', { class: 'rate-row' }, field(`Курс: ${base} за 1 ${x.currency}`, amount(rate, (v) => { rate = v; status = ''; total(); }, { 'data-key': 'rate' })), button('Курс ЦБ', loadRate)), status && h('small', null, status), noRate && button('Посчитать через USD', () => viaUsd(x.currency, x.date, (v) => { rate = M.formatRate(v); status = 'Посчитано через USD'; redraw(); })), h('b', { class: 'total' })],
      h('div', { class: 'pair' }, field('Дата', date(x.date, (v) => { x.date = v; }, { onchange: () => { if (x.date && x.currency !== base && !fixed[x.currency]) loadRate(); } })),
        isExpense && field('Тип расхода', select([...cats.map((c) => [c.uid, c.name]), ['+', 'Новый тип…']], x.categoryUid, (v) => { if (v !== '+') { x.categoryUid = v; return; } redraw(); askName('Новый тип расхода', '', (n) => { x.categoryUid = store.addCategory(n); if (!cats.some((c) => c.uid === x.categoryUid)) cats.push(store.data.categories.find((c) => c.uid === x.categoryUid)); redraw(); }); }))),
      field('Комментарий', text(x.comment, (v) => { x.comment = v; }, isExpense ? {} : { placeholder: 'Аванс из кассы, перевод на карту…' })),
      isExpense && [h('h3', null, 'Документы'), h('div', { class: 'docs' }, x.attachments.map((a, i) => docItem(a, () => { x.attachments.splice(i, 1); redraw(); }))),
        h('div', { class: 'btns' }, matchMedia('(pointer: coarse)').matches && button('Снять чек', () => attach(true)), button('Добавить фото или PDF', () => attach(false))),
        check('Бумажный чек без фото', 'Оригинал сдаётся, фотографировать не нужно', x.hasOriginal, (v) => { x.hasOriginal = v; })],
    ],
    actions: (close) => [
      item && button('Удалить', async () => { if (await ask(isExpense ? 'Удалить расход?' : 'Удалить поступление?', isExpense ? 'Расход и приложенные к нему документы будут удалены.' : '', 'Удалить', true)) { close(); store.deleteItem(tripUid, key, item.uid); } }, 'danger left'),
      button('Отмена', close), button('Сохранить', () => {
        const a = M.parseMoney(sum), r = x.currency === base ? 1 : M.parseRate(rate);
        if (!(a > 0)) return toast('Введите сумму больше нуля');
        if (!r) return toast('Введите курс');
        if (!x.date) return toast('Укажите дату');
        if (isExpense && !x.categoryUid) return toast('Выберите тип расхода');
        if (!store.trip(tripUid)) { close(); return toast('Эту командировку удалили на другом устройстве'); }
        if (busy) return; busy = true;
        store.saveItem(tripUid, key, { ...x, amount: a, rate: r, comment: x.comment.trim() }); close();
      }, 'primary')],
  });
  function total() { const el = d.el.querySelector('.total'), a = M.parseMoney(sum), r = M.parseRate(rate); if (el) el.textContent = a && r ? `= ${M.moneyC(M.convert(a, r), base)}` : ''; }
  total();
  if (!item && x.currency !== base) loadRate();
}

function docItem(a, remove) {
  const thumb = isPdf(a) ? h('span', { class: 'thumb' }, 'PDF') : h('img', { class: 'thumb', alt: '' });
  if (!isPdf(a)) fileUrl(a).then((u) => { if (u) thumb.src = u; });
  return h('div', { class: 'docitem' }, h('button', { type: 'button', 'aria-label': `Открыть ${a.displayName}`, onclick: () => viewDoc(a) }, thumb),
    h('div', { class: 'grow' }, h('small', { style: 'overflow-wrap:anywhere' }, a.displayName), check('Есть бумажный оригинал', null, a.hasOriginal, (v) => { a.hasOriginal = v; }), check('Приложить к отчёту', null, a.inReport, (v) => { a.inReport = v; })), iconButton('trash', 'Убрать документ', remove, 'danger'));
}
async function fileUrl(a) { const f = await store.db.file(M.fileName(a)); if (!f) return null; const u = URL.createObjectURL(new Blob([f.bytes], { type: f.type })); setTimeout(() => URL.revokeObjectURL(u), 600000); return u; }
async function viewDoc(a) {
  const u = await fileUrl(a);
  if (!u) return toast('Документ ещё не загружен с Диска');
  if (isPdf(a)) { const f = await store.db.file(M.fileName(a)); return save(a.displayName, f.bytes, f.type); }
  dialog({ title: a.displayName, wide: true, guard: false, build: () => h('div', { class: 'view' }, h('img', { src: u, alt: a.displayName })) });
}
function askName(title, value, done) {
  dialog({ title, guard: false, build: () => field('Название', text(value, (v) => { value = v; }, { 'data-focus': true })), actions: (close) => [button('Отмена', close), button('Сохранить', () => { if (!value.trim()) return toast('Введите название'); close(); done(value.trim()); }, 'primary')] }).el.classList.add('small');
}

// ---- отчёты

function reportDialog(trips, period) {
  const o = { period, attachments: true, filesInsteadOfPhotos: false };
  let busy = false;
  const name = reportName(trips, period);
  dialog({
    title: period ? 'Сводный отчёт' : 'Отчёт по командировке', guard: false,
    build: (redraw) => [
      h('p', null, period ? `${M.range(...period)}: командировок — ${trips.length}` : `${titleOf(trips[0])}, ${M.periodText(trips[0])}`),
      !period && check('Приложить документы', 'Фото и PDF с отметкой «Приложить к отчёту»', o.attachments, (v) => { o.attachments = v; redraw(); }),
      !period && o.attachments && check('Только PDF, если есть и PDF, и фото', null, o.filesInsteadOfPhotos, (v) => { o.filesInsteadOfPhotos = v; }),
      !store.data.settings.fullName.trim() && h('p', { class: 'hint' }, 'ФИО в отчёте не заполнено — его можно указать в настройках.'),
    ],
    actions: (close, redraw) => [button('Excel', () => { save(name + '.xlsx', new Blob(xlsxReport(store, trips, o)), DOCX); }),
      button(busy ? 'Готовлю…' : 'PDF', async () => {
        busy = true; redraw();
        try { save(name + '.pdf', await pdfReport(store, trips, o, cfg.version), 'application/pdf'); close(); } catch (e) { console.error(e); tell('Отчёт не получился', e.message); }
        busy = false; redraw();
      }, 'primary', { disabled: busy })],
  });
}
function periodReport() {
  const y = M.today().slice(0, 4);
  let from = `${y}-01-01`, to = M.today();
  dialog({
    title: 'Отчёт за период', guard: false, build: () => h('div', { class: 'pair' }, field('С', date(from, (v) => { from = v; })), field('По', date(to, (v) => { to = v; }))),
    actions: (close) => [button('Отмена', close), button('Далее', () => {
      if (!from || !to || from > to) return toast('Проверьте даты');
      // Командировка попадает в отчёт, если хотя бы частью приходится на период.
      close(); reportDialog(store.data.trips.filter((t) => t.startDate <= to && M.accrualEnd(t) >= from), [from, to]);
    }, 'primary')],
  });
}

// ---- настройки

function settings() {
  const s = store.data.settings;
  return [
    block('Данные для отчётов', h('div', null, h('p', null, s.fullName || 'ФИО не указано'), h('p', { class: 'hint' }, [s.position, s.department].filter(Boolean).join(', '))),
      h('p', { class: 'hint' }, `Суточные: по стране ${M.moneyC(s.domesticRate, s.baseCurrency)}, загран ${M.moneyC(s.foreignRate, s.baseCurrency)} в день`), button('Изменить', editSettings)),
    block('Типы расходов', h('div', { class: 'rows' }, [...store.data.categories].sort((a, b) => a.sortOrder - b.sortOrder).map((c) => h('button', { type: 'button', class: 'row', onclick: () => editCategory(c) }, h('span', { class: 'grow' }, h('span', null, c.name), c.archived && h('small', null, 'скрыт'))))), button('Добавить', () => askName('Новый тип расхода', '', (n) => store.addCategory(n)))),
  ];
}
function editSettings() {
  const s = { ...store.data.settings };
  let dom = M.toInput(s.domesticRate) || '0', fr = M.toInput(s.foreignRate) || '0';
  dialog({
    title: 'Данные для отчётов',
    build: (redraw) => [field('ФИО', text(s.fullName, (v) => { s.fullName = v; })), field('Должность', text(s.position, (v) => { s.position = v; })), field('Подразделение', text(s.department, (v) => { s.department = v; })),
      field('Основная валюта', h('button', { type: 'button', class: 'btn', onclick: () => pickCurrency((c) => { s.baseCurrency = c; redraw(); }) }, s.baseCurrency)),
      h('div', { class: 'pair' }, field('Суточные по стране', amount(dom, (v) => { dom = v; })), field('Суточные загран', amount(fr, (v) => { fr = v; }))), h('small', null, 'Суммы подставляются в новые командировки; в уже созданных не меняются.')],
    actions: (close) => [button('Отмена', close), button('Сохранить', () => {
      const a = M.parseMoney(dom), b = M.parseMoney(fr);
      if (!(a >= 0) || !(b >= 0)) return toast('Проверьте суммы суточных');
      store.saveSettings({ fullName: s.fullName.trim(), position: s.position.trim(), department: s.department.trim(), baseCurrency: s.baseCurrency, domesticRate: a, foreignRate: b }); close();
    }, 'primary')],
  });
}
function editCategory(c) {
  let name = c.name, archived = c.archived;
  const used = store.data.trips.some((t) => t.expenses.some((e) => e.categoryUid === c.uid));
  dialog({
    title: 'Тип расхода', build: () => [field('Название', text(name, (v) => { name = v; })), check('Скрыть', 'Не предлагать в новых расходах', archived, (v) => { archived = v; })],
    actions: (close) => [!used && button('Удалить', () => { close(); store.deleteCategory(c.uid); }, 'danger left'), button('Отмена', close), button('Сохранить', () => {
      const n = name.trim();
      if (!n) return toast('Введите название');
      if (store.data.categories.some((x) => x.uid !== c.uid && x.name.trim().toLowerCase() === n.toLowerCase())) return toast('Такой тип уже есть');
      store.saveCategory({ ...c, name: n, archived }); close();
    }, 'primary')],
  });
}

// ---- копия данных: тот же .zip, что «Выгрузить» и «Загрузить» в программах

async function exportData() {
  const files = [['data.json', JSON.stringify(M.forExport(store.data, cfg.version), null, 2)]];
  for (const n of M.attachmentNames(store.data)) { const f = await store.db.file(n); if (f) files.push([`attachments/${n}`, new Uint8Array(f.bytes)]); }
  save(`trip-expenses-${M.today()}.zip`, new Blob(writeZip(files)), 'application/zip');
}
async function importData() {
  const [f] = await pick('.zip,application/zip');
  if (!f) return;
  try {
    const files = await readZip(await f.arrayBuffer()), json = files.get('data.json');
    if (!json) throw new M.FormatError('В архиве нет data.json');
    const raw = JSON.parse(new TextDecoder().decode(json)), d = M.normalize(raw);
    if (!await ask('Объединить данные из файла со своими?', `В файле командировок: ${d.trips.length}. У каждой записи останется более поздняя правка.`, 'Объединить')) return;
    for (const [n, bytes] of files) if (n.startsWith('attachments/')) { const name = n.split('/').pop(); if (name) await store.db.putFile({ name, type: /\.pdf$/i.test(name) ? 'application/pdf' : /\.png$/i.test(name) ? 'image/png' : 'image/jpeg', bytes: bytes.slice().buffer, at: Date.now() }); }
    await store.replace(M.pristine(store.data) ? { ...d, settings: { ...d.settings, theme: 'SYSTEM' } } : M.merge(store.data, d));
    shell.sync.changed(); shell.render(); toast('Данные загружены');
  } catch (e) { console.warn(e); tell('Не удалось загрузить', e instanceof SyntaxError ? 'Файл повреждён' : e.message); }
}

start({
  key: 'tripexpenses', title: 'Командировки', cfg,
  hello: 'Командировки, расходы и документы будут храниться в папке «Приложения» на вашем Яндекс Диске и станут общими с телефоном и компьютером. Войдите в тот же аккаунт, что и там.',
  tabs: [{ id: 'trips', title: 'Командировки', icon: 'bag', view: tripsView }],
  async init(s) {
    shell = s; store = new M.Store(s.db);
    if (!s.db.get('data')) await store.replace(store.data);
    store.onchange = () => { shell.render(); shell.sync.changed(); };
    store.cleanup().catch(console.warn);
  },
  provider: (db) => new Yandex({ ...cfg, diskRoot: 'disk:/TripExpenses/' }, db, (disk, progress) => syncTrips(store, disk, progress, cfg.version)),
  settings, exportData, importData,
});
