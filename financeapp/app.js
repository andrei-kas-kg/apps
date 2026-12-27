// FinanceApp в браузере: экраны. Правила — model.js. Устройство экранов — как в версии для Mac (desktop/).
import cfg from './config.js';
import * as M from './model.js';
import { block, start } from './shell.js';
import { amount, ask, button, check, chips, date, dialog, field, h, icon, iconButton, pick, save, select, tell, text, toast } from './ui.js';
import { Yandex } from './yandex.js';

let shell, store, month = M.monthOf(M.nowSeconds()), query = '', income = false;
const only = () => shell.db.get('expensesOnly', false);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const monthTitle = (m) => cap(new Date(m + '-01T00:00:00Z').toLocaleDateString('ru', { month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(' г.', ''));
const color = (c) => (c?.color != null ? '#' + (c.color >>> 0).toString(16).padStart(8, '0').slice(2) : null);
const badge = (c) => h('span', { class: 'badge', style: color(c) ? `background:${color(c)}38` : '' }, c?.icon || '•');
const monthPicker = () => h('div', { class: 'month' }, iconButton('back', 'Предыдущий месяц', () => { month = M.addMonths(month, -1); shell.render(true); }), h('b', null, monthTitle(month)), iconButton('next', 'Следующий месяц', () => { month = M.addMonths(month, 1); shell.render(true); }));
const sum = (title, k) => h('div', null, h('small', null, title), h('b', null, M.money(k)));
const fab = () => h('button', { class: 'fab', type: 'button', onclick: () => editOperation() }, icon('plus'), 'Операция');

// ---- операции

function operations() {
  const d = store.data, q = query.trim(), mine = M.inMonth(d, month);
  const cats = new Map(d.categories.map((c) => [c.uid, c])), accs = new Map(d.accounts.map((a) => [a.uid, a.name]));
  // Поиск — по всем операциям, а не только по открытому месяцу.
  const shown = (q ? M.search(d, q) : mine).filter((o) => !only() || o.type !== 'INCOME').sort((a, b) => b.at - a.at || (a.uid < b.uid ? -1 : 1));
  const days = new Map(), bal = M.balances(d), LIMIT = 500;
  for (const o of shown.slice(0, LIMIT)) { const k = M.dayOf(o.at); days.set(k, [...(days.get(k) || []), o]); }
  const row = (o) => {
    const c = cats.get(o.parts[0]?.category);
    return h('button', { type: 'button', class: 'row', onclick: () => editOperation(o) }, badge(o.type === 'TRANSFER' ? { icon: '⇄' } : c),
      h('span', { class: 'grow' }, h('span', null, o.type === 'TRANSFER' ? 'Перевод' : o.payee || c?.name || 'Без категории'),
        h('small', null, [M.timeOf(o.at), o.type === 'TRANSFER' ? null : o.parts.length > 1 ? 'Несколько категорий' : c?.name || 'Без категории', o.toAccount ? `${accs.get(o.account) || ''} → ${accs.get(o.toAccount) || ''}` : accs.get(o.account), o.comment].filter(Boolean).join(' · '))),
      h('span', { class: 'num ' + (o.type === 'INCOME' ? 'good' : '') }, o.type === 'EXPENSE' ? M.money(-o.kopecks) : (o.type === 'INCOME' ? '+' : '') + M.money(o.kopecks)));
  };
  const year = M.dayOf(M.nowSeconds()).slice(0, 4);
  return {
    title: 'Операции', wide: true, fab: fab(),
    body: [
      h('div', { class: 'toolbar' }, monthPicker(), text(query, (v) => { query = v; shell.render(); }, { type: 'search', class: 'search', placeholder: 'Поиск по всем операциям', 'data-key': 'q', 'aria-label': 'Поиск' })),
      h('div', { class: 'sums' }, q ? sum(`Найдено: ${shown.length}, расходы`, M.total(shown, 'EXPENSE')) : [sum('Расходы', M.total(mine, 'EXPENSE')), !only() && [sum('Доходы', M.total(mine, 'INCOME')), sum('Общий баланс', d.accounts.filter((a) => a.inTotal && !a.archived).reduce((a, x) => a + bal.get(x.uid), 0))]]),
      !shown.length && h('div', { class: 'empty' }, q ? 'Ничего не найдено' : 'В этом месяце операций нет'),
      [...days].map(([day, ops]) => [h('div', { class: 'daytitle' }, h('span', null, new Date(day + 'T00:00:00Z').toLocaleDateString('ru', { day: 'numeric', month: 'long', weekday: 'long', timeZone: 'UTC', ...(day.startsWith(year) ? {} : { year: 'numeric' }) })), h('span', { class: 'num' }, M.money(M.total(ops, 'EXPENSE')))), h('div', { class: 'rows' }, ops.map(row))]),
      shown.length > LIMIT && h('p', { class: 'hint' }, `Показаны последние ${LIMIT}. Уточните поиск, чтобы увидеть остальные.`),
    ],
  };
}

function analytics() {
  const d = store.data, type = income && !only() ? 'INCOME' : 'EXPENSE', ops = M.inMonth(d, month), rows = M.byCategory(d, ops, type), all = rows.reduce((a, r) => a + r.kopecks, 0);
  const months = M.months(d, month, 12, type), max = Math.max(1, ...months.map((m) => m[1])), payees = type === 'EXPENSE' ? M.topPayees(ops) : [];
  const line = (r, sub) => h('div', { class: 'kv' + (sub ? ' sub' : '') }, h('span', null, [!sub && r.category?.icon, r.category?.name || 'Без категории'].filter(Boolean).join(' ')), h('span', { class: 'num' }, `${M.money(r.kopecks)} · ${Math.round(r.kopecks * 100 / all)}%`));
  const short = (k) => { const r = Math.floor(k / 100); return !k ? '' : r < 1000 ? r : (r / 1000).toFixed(r < 100000 ? 1 : 0).replace(/\.0$/, '').replace('.', ',') + ' т'; };
  return {
    title: 'Аналитика', fab: fab(),
    body: [
      h('div', { class: 'toolbar' }, monthPicker(), !only() && chips([[false, 'Расходы'], [true, 'Доходы']], income, (v) => { income = v; shell.render(); })),
      h('div', { class: 'sums' }, sum(type === 'INCOME' ? 'Доходы за месяц' : 'Расходы за месяц', all)),
      rows.length ? block(null, rows.map((r) => h('div', { class: 'cat' }, line(r), h('div', { class: 'bar' }, h('i', { style: `width:${r.kopecks * 100 / all}%;background:${color(r.category) || 'var(--muted)'}` })), r.children.map((c) => line(c, true))))) : h('div', { class: 'empty' }, 'В этом месяце операций нет'),
      block('По месяцам', h('div', { class: 'bars' }, months.map(([m, k]) => h('button', { type: 'button', class: m === month ? 'on' : '', title: `${monthTitle(m)}: ${M.money(k)}`, 'aria-label': `${monthTitle(m)}: ${M.money(k)}`, onclick: () => { month = m; shell.render(); } }, h('span', null, short(k)), h('i', { style: `height:${Math.max(2, 130 * k / max)}px` }), h('span', null, new Date(m + '-01T00:00:00Z').toLocaleDateString('ru', { month: 'short', timeZone: 'UTC' }).replace('.', '')))))),
      payees.length > 0 && block('Больше всего потрачено', payees.map((p) => h('div', { class: 'titled' }, h('span', null, p.name), h('span', { class: 'num' }, M.money(p.sum))))),
    ],
  };
}

function books() {
  const d = store.data, bal = M.balances(d);
  const row = (title, value, onclick) => h('button', { type: 'button', class: 'row', onclick }, h('span', { class: 'grow' }, h('span', { style: 'white-space:pre' }, title)), value != null && h('span', { class: 'num' }, value));
  const head = (title, add) => h('div', { class: 'titled' }, h('h2', null, title), button('Добавить', add, 'link'));
  const kinds = [['EXPENSE', 'Категории расходов'], ...(only() ? [] : [['INCOME', 'Категории доходов']])];
  return {
    title: 'Счета и категории', wide: true,
    body: h('div', { class: 'cols' },
      h('div', null, head('Счета', () => editAccount()), h('div', { class: 'rows' }, [...d.accounts].sort((a, b) => a.archived - b.archived || a.name.localeCompare(b.name, 'ru')).map((a) => row(a.name + (a.archived ? ' (архив)' : ''), only() ? null : M.money(bal.get(a.uid)), () => editAccount(a))))),
      kinds.map(([kind, title]) => h('div', null, head(title, () => editCategory(null, kind)), h('div', { class: 'rows' }, M.categoryOptions(d, kind).map(([uid, n]) => row(n, null, () => editCategory(d.categories.find((c) => c.uid === uid)))),
        d.categories.filter((c) => c.kind === kind && c.archived).sort((a, b) => a.name.localeCompare(b.name, 'ru')).map((c) => row(`${c.name} (архив)`, null, () => editCategory(c))))))),
  };
}
const saveButtons = (close, ok) => [button('Отмена', close), button('Сохранить', ok, 'primary')];
function editAccount(a) {
  let name = a?.name || '', archived = !!a?.archived;
  dialog({
    title: a ? 'Счёт' : 'Новый счёт', build: () => [field('Название', text(name, (v) => { name = v; }, { 'data-focus': !a })), a && check('В архиве', 'Не предлагать в новых операциях', archived, (v) => { archived = v; })],
    actions: (close) => saveButtons(close, () => { if (!name.trim()) return toast('Введите название'); store.save('accounts', [{ ...(a || { type: 'DEBIT_CARD' }), name: name.trim(), archived }]); close(); }),
  });
}
function editCategory(c, kind = c?.kind) {
  let name = c?.name || '', archived = !!c?.archived, parent = c?.parent ?? null;
  const d = store.data, tops = d.categories.filter((x) => x.kind === kind && !x.parent && !x.archived && x.uid !== c?.uid).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  const hasChildren = c && d.categories.some((x) => x.parent === c.uid);
  dialog({
    title: c ? 'Категория' : 'Новая категория',
    build: () => [field('Название', text(name, (v) => { name = v; }, { 'data-focus': !c })),
      !hasChildren && field('Входит в', select([[null, 'Отдельная категория'], ...tops.map((t) => [t.uid, t.name])], parent, (v) => { parent = v; })), // дерево двухуровневое
      c && check('В архиве', 'Не предлагать в новых операциях', archived, (v) => { archived = v; })],
    actions: (close) => saveButtons(close, () => { if (!name.trim()) return toast('Введите название'); const top = tops.find((t) => t.uid === parent); store.save('categories', [{ ...(c || { kind }), name: name.trim(), archived, parent, icon: c?.icon ?? top?.icon ?? null, color: c?.color ?? top?.color ?? null }]); close(); }),
  });
}

// ---- операция

function editOperation(op) {
  const d = store.data, isNew = !op, accounts = d.accounts.filter((a) => !a.archived || a.uid === op?.account || a.uid === op?.toAccount).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  if (!accounts.length) return tell('Нет счетов', 'Добавьте счёт в разделе «Счета».');
  const last = shell.db.get('lastAccount'), at = op?.at ?? M.nowSeconds();
  const f = {
    kind: { INCOME: 'INCOME', TRANSFER: 'OWN' }[op?.type] || 'EXPENSE', amount: op ? M.toInput(op.kopecks) : '', account: op?.account ?? (accounts.some((a) => a.uid === last) ? last : accounts[0].uid), to: op?.toAccount ?? null,
    payee: op?.payee || '', comment: op?.comment || '', tags: (op?.tags || []).join(', '), day: M.dayOf(at), time: M.timeOf(at), category: op?.parts[0]?.category ?? null,
    parts: op?.parts.length > 1 ? op.parts.map((p) => ({ amount: M.toInput(p.kopecks), category: p.category, comment: p.comment || '' })) : [],
  };
  let chosen = f.category != null;
  const type = () => ({ INCOME: 'INCOME', OWN: 'TRANSFER' }[f.kind] || 'EXPENSE'), pos = (s) => { const v = M.parseMoney(s); return v > 0 ? v : null; };
  const left = () => (pos(f.amount) || 0) - f.parts.reduce((a, p) => a + (pos(p.amount) || 0), 0);
  const problem = () => {
    if (!pos(f.amount)) return 'Введите сумму больше нуля';
    if (M.toSeconds(f.day, f.time) == null) return 'Проверьте дату и время';
    if (f.kind === 'OWN' && (!f.to || f.to === f.account)) return 'Выберите другой счёт для перевода';
    if (f.parts.some((p) => !pos(p.amount))) return 'В каждой части нужна сумма больше нуля';
    if (f.parts.some((p) => !p.category)) return 'Выберите категорию в каждой части';
    if (f.parts.length && left()) return left() > 0 ? `Не распределено: ${M.money(left())}` : `Превышение: ${M.money(-left())}`;
  };
  const box = dialog({
    title: isNew ? 'Новая операция' : 'Операция',
    build: (redraw) => {
      const own = f.kind === 'OWN', options = M.categoryOptions(store.data, type()), known = (c) => (c && !options.some((o) => o[0] === c) ? [[c, store.data.categories.find((x) => x.uid === c)?.name || 'Без категории']] : []);
      const category = select([[null, 'Без категории'], ...known(f.category), ...options], f.category, (v) => { f.category = v; chosen = true; });
      return [
        chips([['EXPENSE', 'Расход'], ['INCOME', 'Доход'], ['PERSON', 'Перевод человеку'], ['OWN', 'Между счетами']], f.kind, (k) => { if (k === f.kind) return; f.kind = k; f.parts = []; f.category = k === 'PERSON' ? store.transfers() : null; chosen = k === 'PERSON'; if (k !== 'OWN') f.to = null; redraw(); }),
        h('div', { class: 'pair' }, field('Сумма, ₽', amount(f.amount, (v) => { f.amount = v; }, { 'data-focus': isNew, 'data-key': 'sum' })), field(own ? 'Со счёта' : 'Счёт', select(accounts.map((a) => [a.uid, a.name]), f.account, (v) => { f.account = v; if (own) redraw(); }))),
        own ? field('На счёт', select([[null, 'Выберите счёт'], ...accounts.filter((a) => a.uid !== f.account).map((a) => [a.uid, a.name])], f.to, (v) => { f.to = v; }))
          : [field({ INCOME: 'От кого', PERSON: 'Кому' }[f.kind] || 'Получатель', text(f.payee, (v) => { f.payee = v; if (!chosen && !f.parts.length) { f.category = M.suggestCategory(store.data, v, type()); const i = [[null], ...known(f.category), ...options].findIndex((o) => o[0] === f.category); category.selectedIndex = Math.max(0, i); } })),
            f.parts.length ? [
              f.parts.map((p, i) => h('div', { class: 'part' }, field(`Часть ${i + 1}, ₽`, amount(p.amount, (v) => { p.amount = v; }, { onchange: redraw })), field('Категория', select([[null, 'Выберите'], ...known(p.category), ...options], p.category, (v) => { p.category = v; })), iconButton('close', 'Убрать часть', () => { f.parts.splice(i, 1); if (f.parts.length === 1) { f.category = f.parts[0].category; f.parts = []; } redraw(); }))),
              h('div', { class: 'btns' }, button('Добавить часть', () => { f.parts.push({ amount: left() > 0 ? M.toInput(left()) : '', category: null, comment: '' }); redraw(); }), button('Остаток в последнюю', () => { const p = f.parts.at(-1), v = (pos(p.amount) || 0) + left(); if (v > 0) p.amount = M.toInput(v); redraw(); })),
              h('small', null, `После сохранения получится отдельных операций: ${f.parts.length}`),
            ] : [field('Категория', category), f.kind !== 'PERSON' && button('Разделить на несколько операций', () => { f.parts = [{ amount: f.amount, category: f.category, comment: '' }, { amount: '', category: null, comment: '' }]; redraw(); })]],
        h('div', { class: 'pair' }, field('Дата', date(f.day, (v) => { f.day = v; })), field('Время', h('input', { type: 'time', value: f.time, oninput: (e) => { f.time = e.target.value; } }))),
        field('Комментарий', text(f.comment, (v) => { f.comment = v; })), field('Теги через запятую', text(f.tags, (v) => { f.tags = v; })),
      ];
    },
    actions: (close) => [
      op && button('Удалить', async () => { if (await ask('Удалить операцию?', 'Она удалится и на других устройствах.', 'Удалить', true)) { close(); store.deleteOperation(op.uid); } }, 'danger left'),
      ...saveButtons(close, () => {
        const p = problem();
        if (p) return toast(p);
        const kopecks = pos(f.amount), own = f.kind === 'OWN', trim = (s) => s.trim() || null;
        // Секунды исходной операции сохраняются, если время не меняли.
        const when = op && f.day === M.dayOf(op.at) && f.time === M.timeOf(op.at) ? op.at : M.toSeconds(f.day, f.time);
        const base = { ...(op || { uid: '', source: 'MANUAL' }), type: type(), at: when, account: f.account, kopecks, toAccount: own ? f.to : null, payee: own ? null : trim(f.payee), comment: trim(f.comment), tags: [...new Set(f.tags.split(',').map((t) => t.trim()).filter(Boolean))].sort(), parts: own ? [] : [{ category: f.category, kopecks, comment: op?.parts.length === 1 ? op.parts[0].comment ?? null : null }] };
        store.save('operations', f.parts.length ? f.parts.map((x, i) => ({ ...base, uid: i ? '' : base.uid, kopecks: pos(x.amount), parts: [{ category: x.category, kopecks: pos(x.amount), comment: null }], comment: [base.comment, trim(x.comment)].filter(Boolean).join('; ') || null })) : [base]);
        shell.db.set('lastAccount', f.account).catch(() => {}); if (isNew) { month = M.monthOf(when); shell.render(); } box.close();
      })],
  });
}

// ---- копия данных — файл того же формата, что и на Диске

async function exportData() { save(`financeapp-${M.dayOf(M.nowSeconds())}.json.gz`, await M.pack(store.data), 'application/gzip'); }
async function importData() {
  const [f] = await pick('.gz,application/gzip');
  if (!f) return;
  try {
    const d = await M.unpack(await f.arrayBuffer());
    if (!await ask('Объединить данные из файла со своими?', `В файле операций: ${d.operations.length}. У каждой записи останется более поздняя правка.`, 'Объединить')) return;
    await store.replace(M.merge(store.data, d)); store.onchange(); toast('Данные загружены');
  } catch (e) { tell('Не удалось загрузить', e.message); }
}

start({
  key: 'financeapp', title: 'FinanceApp', cfg,
  hello: 'Операции, счета и категории будут храниться в папке «Приложения» на вашем Яндекс Диске и станут общими с телефоном и Mac. Войдите в тот же аккаунт, что и там.',
  tabs: [{ id: 'ops', title: 'Операции', icon: 'list', view: operations }, { id: 'stats', title: 'Аналитика', icon: 'chart', view: analytics }, { id: 'books', title: 'Счета', icon: 'folder', view: books }],
  async init(s) {
    shell = s; store = new M.Store(s.db);
    if (!s.db.get('data')) await store.replace(store.data);
    store.onchange = () => { shell.render(); shell.sync.changed(); };
  },
  provider: (db) => new Yandex({ ...cfg, diskRoot: 'disk:/FinanceApp/' }, db, (disk, progress) => M.syncFinance(store, disk, progress)),
  settings: () => block('Вид', check('Показывать только расходы', 'Без доходов и остатков по счетам', only(), async (v) => { await shell.db.set('expensesOnly', v || null); shell.render(); }), h('p', { class: 'hint' }, 'Сообщения банков, карты, бюджеты и регулярные платежи настраиваются на телефоне. Сюда приходят готовые операции.')),
  exportData, importData,
});
