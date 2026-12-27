// Отчёты: PDF (pdfmake, документы — страницами) и Excel. Разделы те же, что в report/PdfReport.kt и report/XlsxReport.kt.
import * as M from './model.js';
import { h } from './ui.js';
import { writeZip } from './zip.js';

const MAP = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
export const translit = (s) => [...s].map((c) => {
  const t = MAP[c.toLowerCase()];
  if (t != null) return c !== c.toLowerCase() && t ? t[0].toUpperCase() + t.slice(1) : t;
  return /[a-z0-9]/i.test(c) ? c : /[\s_-]/.test(c) ? '-' : /[.,]/.test(c) ? '.' : '';
}).join('').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '');

/** КАТЕГОРИЯ_КОММЕНТАРИЙ_ДАТА_СУММА.расширение, латиницей. */
export function docName(store, e, k) {
  const a = e.attachments[k], amount = `${Math.floor(e.amount / 100)}.${String(e.amount % 100).padStart(2, '0')}${e.currency.toUpperCase()}`;
  const base = [translit(store.category(e.categoryUid)), translit(e.comment.trim().slice(0, 10)), M.fmtDate(e.date), amount].filter(Boolean).join('_');
  return `${base}${e.attachments.length > 1 ? `_${k + 1}` : ''}.${isPdf(a) ? 'pdf' : M.fileName(a).split('.').pop().toLowerCase()}`;
}
export const isPdf = (a) => a.mimeType === 'application/pdf' || /\.pdf$/i.test(a.file);
export const reportName = (trips, period) => translit(period ? `Komandirovki ${period[0]} ${period[1]}` : `Otchet ${trips[0].destination || trips[0].title} ${trips[0].startDate}`);

const loaded = {};
const load = (src) => loaded[src] ??= new Promise((ok, no) => document.head.append(h('script', { src, onload: ok, onerror: () => { delete loaded[src]; no(new Error('Не загрузились файлы для отчёта — проверьте интернет')); } })));

// ---- PDF

export async function pdfReport(store, trips, { period, attachments = true, filesInsteadOfPhotos = false } = {}, version = '') {
  await load('vendor/pdfmake.min.js');
  await load('vendor/vfs_roboto.js');
  const s = store.data.settings, base = store.base, money = M.money, body = [];
  const small = (text) => ({ text, fontSize: 7.5, color: '#555', margin: [0, 2, 0, 2] });
  const h2 = (text) => ({ text, bold: true, fontSize: 11, margin: [0, 10, 0, 6] });
  const right = (t) => ({ text: t, alignment: 'right' });
  const table = (head, rows, widths, rightCols = [], footer) => ({
    fontSize: 8, margin: [0, 0, 0, 4], layout: { hLineWidth: (i) => (i ? 0.5 : 0), vLineWidth: () => 0, hLineColor: () => '#999', fillColor: (i) => (i ? null : '#e8eef8'), paddingLeft: () => 3, paddingRight: () => 3, paddingTop: () => 3, paddingBottom: () => 3 },
    table: { headerRows: 1, dontBreakRows: true, widths: widths.map((w) => `${w}%`), body: [head.map((t) => ({ text: t, bold: true })), ...rows, ...(footer ? [footer.map((t) => ({ text: t, bold: true }))] : [])].map((r) => r.map((c, i) => (rightCols.includes(i) ? { ...(c.text != null ? c : { text: c }), alignment: 'right' } : c))) },
  });
  const header = (title, first) => [
    { text: title, bold: true, fontSize: 15, margin: [0, 0, 0, 8], ...(first ? {} : { pageBreak: 'before' }) },
    { text: `Сотрудник: ${s.fullName.trim() || '—'}`, bold: true }, s.position.trim() && `Должность: ${s.position}`, s.department.trim() && `Подразделение: ${s.department}`, { text: ' ', fontSize: 6 },
  ].filter(Boolean);
  const kv = (k, v, o) => ({ columns: [{ text: k, width: '*' }, { ...right(v), width: 'auto' }], margin: [0, 0, 0, 4], ...o });
  const rate = (x) => (x.currency === base ? '' : M.formatRate(x.rate));

  if (period) {
    body.push(...header('Сводный отчёт по командировкам', true), { text: `Период: ${M.range(...period)}`, bold: true }, small(`Командировок: ${trips.length}. Незавершённые посчитаны на ${M.fmtDate(M.today())}.`));
    const r = trips.map((t) => M.totals(t)), sum = (k) => r.reduce((a, x) => a + x[k], 0);
    body.push(trips.length ? table(['№', 'Командировка', 'Период', 'Дн.', 'Получено', 'Расходы', 'Суточные', 'Остаток'],
      trips.map((t, i) => [`${i + 1}`, `${[t.destination, t.title].filter((x) => x.trim()).join(', ')} (${t.type === 'FOREIGN' ? 'загран' : 'по стране'})`, r[i].completed ? M.range(t.startDate, t.endDate) : `с ${M.fmtDate(t.startDate)}, не завершена`, `${r[i].days}`, money(r[i].issued), money(r[i].expenses), money(r[i].perDiem), money(r[i].balance)]),
      [4, 28, 17, 6, 11, 11, 11, 12], [3, 4, 5, 6, 7], ['', 'Итого', '', `${sum('days')}`, money(sum('issued')), money(sum('expenses')), money(sum('perDiem')), '']) : 'За выбранный период командировок нет.',
    small('Остаток = получено − расходы − суточные; больше нуля — к возврату, меньше — к получению.'));
  }
  for (const [ti, t] of (period ? [] : trips).entries()) {
    const r = M.totals(t);
    const copies = (e) => e.attachments.map((a) => attachments && a.inReport && !(filesInsteadOfPhotos && !isPdf(a) && e.attachments.some((x) => isPdf(x) && x.inReport)));
    body.push(...header('Авансовый отчёт по командировке', !ti), { text: `Место назначения: ${t.destination.trim() || '—'}`, bold: true }, ...(t.title.trim() ? [`Цель: ${t.title}`] : []), `Тип: ${t.type === 'FOREIGN' ? 'Загранкомандировка' : 'По стране'}`,
      `Период: ${M.periodText(t)}, ${r.days} дн.`, { text: r.completed ? 'Расчёт: за весь период командировки' : `Расчёт на ${M.fmtDate(r.asOf)} (командировка не завершена, суточные — по эту дату)`, bold: true }, ...(t.comment.trim() ? [`Комментарий: ${t.comment}`] : []));
    body.push(h2('1. Получено под отчёт'), t.advances.length ? table(['№', 'Дата', 'Сумма', 'Вал.', 'Курс', `Сумма, ${base}`, 'Комментарий'],
      t.advances.map((a, i) => [`${i + 1}`, M.fmtDate(a.date), money(a.amount), a.currency, rate(a), money(M.convert(a.amount, a.rate)), a.comment]), [5, 12, 15, 7, 9, 15, 37], [2, 4, 5], ['', 'Итого', '', '', '', money(r.issued), '']) : small('Нет поступлений'));
    body.push(h2('2. Расходы по документам'), t.expenses.length ? table(['№', 'Дата', 'Тип', 'Сумма', 'Вал.', 'Курс', `Сумма, ${base}`, 'Комментарий', 'Док.', 'Ориг.'],
      t.expenses.map((e, i) => [`${i + 1}`, M.fmtDate(e.date), store.category(e.categoryUid) || '—', money(e.amount), e.currency, rate(e), money(M.convert(e.amount, e.rate)), e.comment, `${e.attachments.length}`, M.originals(e) ? `${M.originals(e)}` : '—']),
      [5, 11, 12, 12, 6, 7, 13, 21, 6, 7], [3, 5, 6], ['', 'Итого', '', '', '', '', money(r.expenses), '', '', '']) : small('Нет расходов'));
    const orig = t.expenses.reduce((a, e) => a + M.originals(e), 0);
    if (orig) body.push(small(`Оригиналов к сдаче: ${orig} (столбец «Ориг.» — сколько бумажных документов по расходу).`));
    const docs = t.expenses.flatMap((e, i) => [...(e.hasOriginal ? [[`${i + 1}`, 'Бумажный чек (без фото)', 'сдаётся', '—']] : []),
      ...e.attachments.map((a, k) => [`${i + 1}`, docName(store, e, k), a.hasOriginal ? 'сдаётся' : '—', copies(e)[k] ? 'в приложении' : '—'])]);
    if (docs.length) body.push({ text: 'Документы к расходам', bold: true, margin: [0, 6, 0, 6] }, table(['№ расх.', 'Документ', 'Оригинал', 'Копия'], docs, [9, 57, 15, 19]));
    body.push(h2('3. Суточные'), ...(r.lines.length ? r.lines.map((l) => kv(`${l.title}: ${l.days} дн. × ${money(l.rate)}`, M.moneyC(l.sum, base))) : [small('Командировка не началась на дату расчёта')]), kv('Итого суточных', M.moneyC(r.perDiem, base), { bold: true }));
    const name = s.fullName.trim() || '_______________';
    body.push({ unbreakable: true, stack: [h2('4. Расчёт'), kv('Получено под отчёт', M.moneyC(r.issued, base)), kv('Расходы по документам', '− ' + M.moneyC(r.expenses, base)), kv('Суточные', '− ' + M.moneyC(r.perDiem, base)),
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 523, y2: 0, lineWidth: 0.5, lineColor: '#999' }], margin: [0, 2, 0, 4] },
      kv(r.balance > 0 ? 'Остаток: вернуть в кассу' : r.balance < 0 ? 'Перерасход: получить из кассы' : 'Остаток', M.moneyC(Math.abs(r.balance), base), { bold: true, fontSize: 12 }),
      small(`Формула: получено − расходы − суточные = ${M.moneyC(r.balance, base)}`),
      { text: `Подотчётное лицо  _______________  /${name}/`, margin: [0, 26, 0, 14] }, { text: 'Отчёт проверил     _______________  /_______________/', margin: [0, 0, 0, 14] }, 'Дата  «___» ____________ 20___ г.'] });
    for (const [i, e] of t.expenses.entries()) for (const [k, a] of e.attachments.entries()) if (copies(e)[k]) body.push(...await pages(store, a, `Приложение к расходу №${i + 1}: ${docName(store, e, k)}`));
  }
  const pdf = window.pdfMake.createPdf({
    pageSize: 'A4', pageMargins: [36, 36, 36, 40], defaultStyle: { font: 'Roboto', fontSize: 9, lineHeight: 1.15 }, info: { title: 'Отчёт по командировке' }, content: body,
    footer: (n) => ({ margin: [36, 8, 36, 0], fontSize: 7.5, color: '#555', columns: [`Сформировано ${M.fmtDate(M.today())}\nПодготовлено при помощи приложения «Учёт командировочных расходов» версия ${version} (веб)`, { text: `Стр. ${n}`, alignment: 'right', width: 60 }] }),
  });
  return pdf.getBlob();
}

/** Документ — страницами отчёта: фото целиком, PDF — по страницам. */
async function pages(store, a, caption) {
  const page = (image, w, hh, first) => {
    const wide = w > hh * 1.15;
    return [{ text: first ? caption : ' ', bold: true, pageBreak: 'before', pageOrientation: wide ? 'landscape' : 'portrait', margin: [0, 0, 0, 8] }, { image, fit: wide ? [770, 480] : [523, 720], alignment: 'center' }];
  };
  try {
    const f = await store.db.file(M.fileName(a));
    if (!f) throw new Error('файл ещё не загружен с Диска');
    if (!isPdf(a)) {
      const url = URL.createObjectURL(new Blob([f.bytes], { type: f.type }));
      try {
        const img = new Image(); img.src = url; await img.decode();
        const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = h('canvas', { width: img.naturalWidth * k, height: img.naturalHeight * k });
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        return page(c.toDataURL('image/jpeg', 0.85), c.width, c.height, true);
      } finally { URL.revokeObjectURL(url); }
    }
    await load('vendor/pdf.min.js');
    const lib = window.pdfjsLib;
    lib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
    const doc = await lib.getDocument({ data: new Uint8Array(f.bytes.slice(0)), isEvalSupported: false }).promise, out = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const p = await doc.getPage(n), one = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: Math.min(3, 2000 / Math.max(one.width, one.height)) });
      const c = h('canvas', { width: v.width, height: v.height });
      await p.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
      out.push(...page(c.toDataURL('image/jpeg', 0.88), v.width, v.height, n === 1));
    }
    await doc.destroy();
    return out;
  } catch (e) {
    console.warn('Документ', e);
    return [{ text: caption, bold: true, pageBreak: 'before', pageOrientation: 'portrait' }, `Не удалось встроить документ: ${e.message}`];
  }
}

// ---- Excel

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
const BOLD = 1, HEAD = 2, MONEY = 3, MONEYB = 4, RATE = 5, TITLE = 6;
const S = (v, st = 0) => ({ v: String(v), st }), N = (v, st = 0) => ({ n: v, st }), m = (minor, st = MONEY) => N(minor / 100, st), E = null;

export function xlsxReport(store, trips, { period } = {}) {
  const s = store.data.settings, base = store.base, date = M.fmtDate, r = trips.map((t) => M.totals(t)), sum = (k) => r.reduce((a, x) => a + x[k], 0);
  const name = (t) => `${t.destination.trim() || t.title} (${date(t.startDate)})`, head = (l) => l.map((x) => S(x, HEAD));
  const summary = [[S(period ? 'Сводный отчёт по командировкам' : 'Отчёт по командировке', TITLE)], ...(period ? [[S(`Период: ${M.range(...period)}`, BOLD)]] : []), [S(`Сотрудник: ${s.fullName.trim() || '—'}`, BOLD)],
    ...(s.position.trim() ? [[S(`Должность: ${s.position}`)]] : []), ...(s.department.trim() ? [[S(`Подразделение: ${s.department}`)]] : []), [S(`Валюта отчёта: ${base}`)], [],
    head(['№', 'Место назначения', 'Цель', 'Тип', 'Начало', 'Окончание', 'Дней', 'Получено', 'Расходы', 'Суточные', 'Остаток', ...(period ? [] : ['Результат'])]),
    ...trips.map((t, i) => [N(i + 1), S(t.destination), S(t.title), S(t.type === 'FOREIGN' ? 'Загранкомандировка' : 'По стране'), S(date(t.startDate)), S(r[i].completed ? date(t.endDate) : 'не завершена'), N(r[i].days), m(r[i].issued), m(r[i].expenses), m(r[i].perDiem), m(r[i].balance),
      period ? E : S(r[i].balance > 0 ? 'Вернуть в кассу' : r[i].balance < 0 ? 'Получить из кассы' : 'Закрыто')]),
    [E, S('Итого', BOLD), E, E, E, E, E, m(sum('issued'), MONEYB), m(sum('expenses'), MONEYB), m(sum('perDiem'), MONEYB), period ? E : m(sum('balance'), MONEYB)],
    ...(r.some((x) => !x.completed) ? [[], [S(`Незавершённые командировки посчитаны на ${date(M.today())}: суточные начислены по эту дату.`)]] : []), [], [S('Остаток = получено − расходы − суточные. Положительный — к возврату, отрицательный — к получению.')]];
  const each = (f) => trips.flatMap((t) => t.expenses.flatMap((e) => f(t, e)));
  const expenses = [head(['Командировка', 'Дата', 'Тип расхода', 'Сумма', 'Валюта', 'Курс', `Сумма, ${base}`, 'Комментарий', 'Док.', 'Оригиналов']),
    ...each((t, e) => [[S(name(t)), S(date(e.date)), S(store.category(e.categoryUid)), m(e.amount), S(e.currency), N(e.rate, RATE), m(M.convert(e.amount, e.rate)), S(e.comment), N(e.attachments.length), N(M.originals(e))]]),
    [E, E, S('Итого', BOLD), E, E, E, m(sum('expenses'), MONEYB)]];
  const advances = [head(['Командировка', 'Дата', 'Сумма', 'Валюта', 'Курс', `Сумма, ${base}`, 'Комментарий']),
    ...trips.flatMap((t) => t.advances.map((a) => [S(name(t)), S(date(a.date)), m(a.amount), S(a.currency), N(a.rate, RATE), m(M.convert(a.amount, a.rate)), S(a.comment)])), [E, S('Итого', BOLD), E, E, E, m(sum('issued'), MONEYB)]];
  const perDiem = [head(['Командировка', 'Строка', 'Дней', 'Суточные в день', `Сумма, ${base}`]), ...trips.flatMap((t, i) => r[i].lines.map((l) => [S(name(t)), S(l.title), N(l.days), m(l.rate), m(l.sum)])), [E, S('Итого', BOLD), E, E, m(sum('perDiem'), MONEYB)]];
  const docs = [head(['Командировка', 'Дата', 'Тип расхода', 'Сумма', 'Валюта', 'Комментарий', 'Документ', 'Оригинал', 'Копия в отчёте']), ...each((t, e) => {
    const row = (doc, orig, copy) => [S(name(t)), S(date(e.date)), S(store.category(e.categoryUid)), m(e.amount), S(e.currency), S(e.comment), S(doc), S(orig ? 'есть' : 'нет'), S(copy)];
    return [...(e.hasOriginal ? [row('Бумажный чек (без фото)', true, '—')] : []), ...e.attachments.map((a) => row(a.displayName, a.hasOriginal, a.inReport ? 'да' : 'нет'))];
  })];
  return workbook([['Сводка', [5, 30, 22, 24, 12, 12, 7, 14, 14, 14, 14, 22], summary], ['Расходы', [28, 12, 16, 13, 7, 10, 14, 40, 8, 10], expenses], ['Получено', [28, 12, 13, 7, 10, 14, 40], advances], ['Суточные', [28, 28, 8, 13, 14], perDiem], ['Документы', [28, 12, 16, 13, 7, 40, 40, 12, 14], docs]]);
}

function workbook(sheets) {
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006', CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const sheet = ([, widths, rows]) => `${X}<worksheet xmlns="${NS}"><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.map((row, ri) => `<row r="${ri + 1}">${row.map((c, ci) => {
    if (!c) return '';
    const ref = String.fromCharCode(65 + ci) + (ri + 1);
    return c.v != null ? `<c r="${ref}" t="inlineStr" s="${c.st}"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>` : `<c r="${ref}" s="${c.st}"><v>${c.n}</v></c>`;
  }).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const font = (sz, b) => `<font>${b ? '<b/>' : ''}<sz val="${sz}"/><name val="Calibri"/></font>`, xf = (num, f, fill = 0, border = 0, extra = '') => `<xf numFmtId="${num}" fontId="${f}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${extra || '/'}>`;
  const styles = `${X}<styleSheet xmlns="${NS}"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="0.0000######"/></numFmts><fonts count="3">${font(11)}${font(11, 1)}${font(14, 1)}</fonts>`
    + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE3EBF7"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF8EA9DB"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="7">'
    + xf(0, 0) + xf(0, 1) + xf(0, 1, 2, 1, ' applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf').replace(/\/xf>$/, '/xf>') + xf(164, 0) + xf(164, 1) + xf(165, 0) + xf(0, 2)
    + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  return writeZip([
    ['[Content_Types].xml', `${X}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${CT}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${CT}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${X}<workbook xmlns="${NS}" xmlns:r="${R}"><sheets>${sheets.map(([n], i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${P}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', styles], ...sheets.map((x, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheet(x)]),
  ]);
}
