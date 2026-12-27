// Каркас веб-версии: разделы, оформление, одна рабочая вкладка, синхронизация, работа без сети, обновление.
// Одинаковый файл в веб-версиях «Командировок», FinanceApp и «Домашней энотеки».
import { Db } from './db.js';
import { add, ask, button, check, chips, dialog, field, h, icon, setTranslator, text, toast } from './ui.js';

export const NetworkMessage = 'Нет связи — синхронизация повторится позже';
const DEBOUNCE = 5000;

/**
 * app: { key, title, cfg, hello, tabs: [{ id, title, icon, view }], init(shell), provider(db) → синхронизация, settings(shell) → блоки,
 *        exportData(), importData(), flush?(), tr? }
 * view(shell) → { title, actions, back, body, fab }
 */
export async function start(app) {
  const root = document.getElementById('app');
  const T = app.tr || ((s) => s);
  setTranslator(T);
  if (!('locks' in navigator) || !window.indexedDB) return void root.replaceChildren(message(T('Браузер устарел'), T('Обновите браузер: в этой версии приложение работать не может.')));

  // Данные открыты только в одной вкладке: копия в другой затёрла бы правки.
  let db;
  const blocked = () => {
    if (db) db.closed = true;
    document.querySelectorAll('dialog').forEach((d) => d.remove());
    root.className = '';
    root.replaceChildren(message(T('Приложение открыто в другой вкладке'), T('Данные можно менять только в одной вкладке.'), button(T('Продолжить здесь'), () => location.replace('?here'), 'primary')));
  };
  const takeOver = location.search === '?here';
  if (takeOver) history.replaceState(null, '', location.pathname);
  const mine = await new Promise((ok) => {
    navigator.locks.request(`${app.key}-tab`, takeOver ? { steal: true } : { ifAvailable: true }, (lock) => {
      ok(!!lock);
      return lock && new Promise(() => {}); // до закрытия вкладки
    }).catch(blocked); // работу перехватила другая вкладка
  });
  if (!mine) return blocked();
  if (takeOver) await new Promise((ok) => setTimeout(ok, 500)); // прежняя вкладка дописывает последнее

  try {
    db = await Db.open(app.key);
  } catch (e) {
    console.error(e);
    return void root.replaceChildren(message(T('Не удалось открыть хранилище данных'), T('Если страница открыта в режиме частного доступа, откройте её в обычной вкладке.')));
  }
  db.onError = () => { if (!db.closed) toast(T('Не удалось сохранить: на устройстве не хватает места')); };
  navigator.storage?.persist?.().catch(() => {});

  const shell = {
    db, app, T, page: null, params: null,
    /** Перейти к разделу или странице внутри него: view(shell). */
    open(view, tab) { shell.page = view; if (tab) shell.tab = tab; shell.render(true); },
    go(id) { shell.tab = id; shell.page = null; shell.render(true); },
    render,
    sync: null,
  };
  shell.tab = app.tabs[0].id;
  applyTheme(db.get('theme', 'SYSTEM'));
  await app.init(shell);
  const sync = shell.sync = makeSync(shell);

  function render(top = false) {
    if (db.closed) return;
    const tabs = [...app.tabs.filter((t) => !t.hidden?.()), { id: 'settings', title: T('Настройки'), icon: 'gear', view: settings }];
    if (!tabs.some((t) => t.id === shell.tab)) shell.tab = tabs[0].id;
    const cur = tabs.find((t) => t.id === shell.tab);
    const v = (shell.page || cur.view)(shell);
    const old = root.querySelector('.scroll')?.scrollTop || 0;
    const key = document.activeElement?.dataset?.key, sel = key && [document.activeElement.selectionStart, document.activeElement.selectionEnd];
    const status = h('button', { class: 'status' + (sync?.error && !sync.running ? ' err' : ''), type: 'button', onclick: () => (sync.provider.signedIn ? sync.now() : shell.go('settings')) },
      h('b', null, sync?.provider.signedIn ? sync.provider.login || T('Вход выполнен') : T('Синхронизация')), h('small', null, sync?.text()));
    root.className = 'app';
    root.replaceChildren(
      h('nav', null, h('div', { class: 'brand' }, app.title),
        tabs.map((t) => h('button', { type: 'button', class: t.id === shell.tab ? 'on' : '', 'aria-current': t.id === shell.tab ? 'page' : null, onclick: () => shell.go(t.id) }, icon(t.icon), h('span', null, T(t.title)))),
        h('div', { class: 'grow' }), status),
      h('main', null,
        h('header', null, v.back && h('button', { class: 'ib', type: 'button', 'aria-label': T('Назад'), onclick: v.back }, icon('back')), h('h1', null, v.title), v.actions),
        banner, h('div', { class: 'scroll' }, h('div', { class: 'page' + (v.wide ? ' wide' : '') }, v.body)), v.fab && h('div', { class: 'fabs' }, v.fab)));
    const scroll = root.querySelector('.scroll');
    if (!top) scroll.scrollTop = old;
    if (key && !top) { const el = root.querySelector(`[data-key="${key}"]`); if (el) { el.focus(); try { el.setSelectionRange(...sel); } catch { /* не текстовое поле */ } } }
  }

  // ---- настройки

  function settings() {
    const p = sync.provider;
    const theme = db.get('theme', 'SYSTEM');
    return {
      title: T('Настройки'),
      body: [
        block(T('Синхронизация'), p.settings ? p.settings(shell) : yandexSettings(shell)),
        app.settings?.(shell),
        block(T('Оформление'), chips([['SYSTEM', T('Как в системе')], ['LIGHT', T('Светлое')], ['DARK', T('Тёмное')], ['SEPIA', T('Сепия')]], theme, async (t) => { applyTheme(t); await db.set('theme', t); render(); })),
        block(T('Копия данных'),
          h('p', { class: 'hint' }, T('Данные хранятся в этом браузере. Если очистить данные сайтов, они пропадут — включите синхронизацию или сохраняйте копию.')),
          h('div', { class: 'btns' }, button(T('Сохранить копию'), () => app.exportData(shell)), button(T('Загрузить копию'), () => app.importData(shell)))),
        !matchMedia('(display-mode: standalone)').matches && !navigator.standalone && block(T('На экран устройства'), h('p', { class: 'hint' }, T('iPhone: «Поделиться» → «На экран Домой». Android и компьютер: меню браузера → «Установить приложение». После этого приложение открывается как обычная программа и работает без интернета.'))),
        block(T('О приложении'), h('p', null, `${app.title} ${app.cfg.version} (${T('веб')})`), h('p', { class: 'hint' }, offlineText()),
          button(T('Что нового'), () => dialog({ title: T('Что нового'), guard: false, build: () => changes(app.cfg.changelog) }))),
      ],
    };
  }

  const banner = h('div', { class: 'banner', hidden: true });
  let offline = 'wait';
  const offlineText = () => T({ wait: 'Готовлю работу без интернета…', ready: 'Работает и без интернета', fail: 'Работа без интернета не подготовлена: файлы не загрузились' }[offline]);

  async function serviceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const had = !!navigator.serviceWorker.controller;
    let updating = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) location.reload(); });
    const reg = await navigator.serviceWorker.register('sw.js');
    const offer = (w) => {
      banner.hidden = false;
      banner.replaceChildren(h('span', null, T('Есть новая версия')), button(T('Обновить'), () => { updating = true; w.postMessage('update'); }, 'primary'));
    };
    const watch = (w) => w?.addEventListener('statechange', () => { if (w.state === 'installed' && had) offer(w); });
    if (reg.waiting && had) offer(reg.waiting);
    watch(reg.installing);
    reg.addEventListener('updatefound', () => watch(reg.installing));
    const ready = async () => {
      const sw = (await navigator.serviceWorker.ready).active;
      const answer = await new Promise((ok) => {
        const ch = new MessageChannel();
        ch.port1.onmessage = (e) => ok(e.data);
        setTimeout(() => ok({ error: 'нет ответа' }), 60000);
        sw.postMessage('check', [ch.port2]);
      });
      offline = answer.error ? 'fail' : 'ready';
      if (shell.tab === 'settings' && !document.querySelector('dialog')) render();
    };
    ready();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }

  render(true);
  await app.ready?.(shell);
  setTimeout(() => serviceWorker().catch((e) => { offline = 'fail'; console.warn(e); }), 500);
  sync.auto();
  document.addEventListener('visibilitychange', () => (document.hidden ? sync.flush() : sync.auto()));
  addEventListener('online', () => sync.auto(true));
  return shell;
}

export const block = (title, ...kids) => h('section', { class: 'block' }, title && h('h2', null, title), kids);
const message = (title, line, action) => h('div', { class: 'message' }, h('h1', null, title), h('p', null, line), action);
const changes = (md) => md.split('\n## ').slice(1, 9).map((p) => { const [t, ...l] = p.split('\n'); return [h('h3', null, t), h('ul', null, l.filter((x) => /^- /.test(x)).map((x) => h('li', null, x.slice(2).replaceAll('**', ''))))]; });

function applyTheme(t) {
  const dark = t === 'DARK' || (t === 'SYSTEM' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = t === 'SEPIA' ? 'SEPIA' : dark ? 'DARK' : 'LIGHT';
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  if (!applyTheme.watch) { applyTheme.watch = true; matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (applyTheme.cur === 'SYSTEM') applyTheme('SYSTEM'); }); }
  applyTheme.cur = t;
}

// ---- синхронизация

function makeSync(shell) {
  const { db, T, app } = shell;
  const provider = app.provider(db);
  let timer = null, lastAuto = 0, again = false;
  const s = {
    provider, running: false, error: null, progress: '',
    text() {
      if (!provider.configured) return T('Данные только в этом браузере');
      if (!provider.signedIn) return T('Не включена: данные только в этом браузере');
      if (s.running) return s.progress || T('Синхронизация…');
      if (s.error) return s.error;
      const at = db.get('sync.at', 0);
      return at ? T('Синхронизировано') + ' ' + new Date(at).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : T('Ещё не синхронизировалось');
    },
    async now() {
      clearTimeout(timer); timer = null;
      if (!provider.signedIn || db.closed) return false;
      if (s.running) { again = true; return false; }
      s.running = true; s.error = null; s.progress = '';
      shell.render();
      try {
        await provider.run((p) => { s.progress = T(p || ''); const el = document.querySelector('nav .status small'); if (el) el.textContent = s.text(); });
        await db.set('sync.at', Date.now());
      } catch (e) {
        console.warn('Синхронизация:', e);
        s.error = e.name === 'NetworkError' || e.constructor?.name === 'NetworkError' ? T(NetworkMessage) : e.message;
      }
      s.running = false;
      shell.render();
      if (again) { again = false; s.changed(); }
      return !s.error;
    },
    get on() { return provider.signedIn && provider.canAuto !== false && db.get('sync.auto', true) !== 'off'; },
    /** Данные изменили: отправляем после паузы. */
    changed() { if (s.on) { clearTimeout(timer); timer = setTimeout(() => s.now(), DEBOUNCE); } },
    /** Приложение открыли или вернулась связь: не чаще раза в минуту. */
    auto(force) { if (s.on && navigator.onLine && (force || Date.now() - lastAuto > 60000)) { lastAuto = Date.now(); s.now(); } },
    /** Приложение сворачивают: правки отправляем сразу. */
    flush() { if (timer) s.now(); },
  };
  return s;
}

function yandexSettings(shell) {
  const { db, sync, T, app } = shell, p = sync.provider;
  if (!p.configured) return h('p', { class: 'hint' }, T('В этой сборке синхронизация недоступна.'));
  if (!p.signedIn) return [h('p', { class: 'hint' }, app.hello), button(T('Войти через Яндекс'), () => login(shell), 'primary')];
  return [
    h('p', null, `${p.name}: ${p.login || T('вход выполнен')}`),
    h('p', { class: 'hint' + (sync.error ? ' err' : '') }, sync.text()),
    check(T('Автоматически'), T('При открытии и после изменений'), db.get('sync.auto') !== 'off', async (on) => { await db.set('sync.auto', on ? null : 'off'); if (on) sync.auto(true); }),
    h('div', { class: 'btns' }, button(T('Синхронизировать'), () => sync.now(), 'primary', { disabled: sync.running }),
      button(T('Выйти'), async () => { if (await ask(T('Выйти из Яндекса?'), T('Данные в этом браузере и на Диске останутся, синхронизация прекратится.'), T('Выйти'))) { await p.signOut(); sync.error = null; shell.render(); } })),
  ];
}

async function login(shell) {
  const p = shell.sync.provider, url = await p.auth.startUrl();
  let code = '', error = '', busy = false;
  const d = dialog({
    title: 'Войти через Яндекс', guard: false,
    build: () => [
      h('p', null, '1. Откройте страницу Яндекса, войдите в свой аккаунт и разрешите доступ.'),
      // Обычная ссылка с готовым адресом: так страница открывается и в установленном приложении на iPhone.
      h('a', { class: 'btn wide', href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Открыть страницу Яндекса'),
      h('p', null, '2. Яндекс покажет код. Вернитесь сюда и введите его:'),
      text(code, (v) => { code = v; }, { placeholder: 'Код со страницы Яндекса', 'data-key': 'code', inputMode: 'numeric', onkeydown: (e) => { if (e.key === 'Enter') finish(); } }),
      error && h('p', { class: 'err' }, error),
    ],
    actions: (close) => [button('Отмена', close), button(busy ? 'Вхожу…' : 'Войти', finish, 'primary', { disabled: busy })],
  });
  async function finish() {
    if (!code.trim() || busy) return;
    busy = true; error = ''; d.redraw();
    try {
      await p.auth.finish(code);
      d.close(); shell.sync.error = null;
      shell.sync.now();
    } catch (e) { error = e.name === 'NetworkError' || e.constructor.name === 'NetworkError' ? 'Нет связи с Яндексом, проверьте интернет' : e.message; busy = false; d.redraw(); }
  }
}

export { field, add };
