// Google Диск: вход без сервера и обмен через скрытую папку приложения — ту же, что у программы на телефоне (DriveSync.kt).
import { fingerprint, merge, normalize, photoNames } from './model.js';
import { button, check, h } from './ui.js';

const DB = 'enoteka.json', SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
export class NetworkError extends Error {}
export class SyncError extends Error {}
const EXPIRED = 'Нужно снова войти в Google: доступ из браузера действует час';

export class Drive {
  constructor(base, token) { this.base = base; this.token = token; }
  async call(method, path, { body, type, raw } = {}) {
    let r;
    try { r = await fetch(this.base + path, { method, body, headers: { Authorization: 'Bearer ' + this.token(), ...(type ? { 'Content-Type': type } : {}) }, signal: AbortSignal.timeout(60000), cache: 'no-store' }); } catch { throw new NetworkError('Нет связи с Google Диском'); }
    if (r.status === 401) throw new SyncError(EXPIRED);
    if (r.status === 403) throw new SyncError('Google не дал доступ к папке приложения. Войдите снова и разрешите доступ');
    if (!r.ok) throw new SyncError(`Google Диск ответил ошибкой ${r.status}`);
    return raw ? r.arrayBuffer() : r.status === 204 ? null : r.json();
  }
  async list() {
    const out = [];
    for (let page = ''; ;) {
      const o = await this.call('GET', `/drive/v3/files?spaces=appDataFolder&pageSize=1000&fields=${encodeURIComponent('nextPageToken,files(id,name,modifiedTime,md5Checksum)')}${page && '&pageToken=' + encodeURIComponent(page)}`);
      out.push(...(o.files || []).map((f) => ({ ...f, at: Date.parse(f.modifiedTime) || 0 })));
      if (!(page = o.nextPageToken || '')) return out;
    }
  }
  download(id) { return this.call('GET', `/drive/v3/files/${encodeURIComponent(id)}?alt=media`, { raw: true }); }
  create(name, type, bytes) {
    const b = 'enoteka_' + crypto.randomUUID();
    return this.call('POST', '/upload/drive/v3/files?uploadType=multipart', { type: `multipart/related; boundary=${b}`, body: new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: ['appDataFolder'] })}\r\n--${b}\r\nContent-Type: ${type}\r\n\r\n`, bytes, `\r\n--${b}--`]) });
  }
  update(id, type, bytes) { return this.call('PATCH', `/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media`, { type, body: new Blob([bytes]) }); }
  delete(id) { return this.call('DELETE', `/drive/v3/files/${encodeURIComponent(id)}`); }
}

export async function syncDrive(store, drive, progress) {
  const { db } = store, state = (l) => l.filter((f) => f.name === DB).map((f) => `${f.id}|${f.modifiedTime}|${f.md5Checksum || ''}`).sort().join();
  progress('Проверяю Google Диск…');
  let files = await drive.list(), done = false;
  for (let i = 0; i < 4 && !done; i++) {
    const copies = files.filter((f) => f.name === DB).sort((a, b) => a.at - b.at);
    let remote = null;
    for (const f of copies) {
      let s;
      try { s = normalize(JSON.parse(new TextDecoder().decode(await drive.download(f.id)))); } catch (e) { if (e instanceof SyntaxError) throw new SyncError('Данные на Google Диске повреждены — запись остановлена'); throw e; }
      remote = remote ? merge(remote, s) : s;
    }
    if (remote) { const m = merge(store.data, remote); if (fingerprint(m) !== fingerprint(store.data)) await store.replace(m); }
    // Фото — раньше данных: другое устройство не увидит карточку со ссылкой на файл, которого ещё нет.
    const there = new Set(files.map((f) => f.name));
    let n = 0;
    for (const name of photoNames(store.data)) if (!there.has(name)) { const f = await db.file(name); if (f) { progress(`Отправляю фото: ${++n}`); await drive.create(name, 'image/jpeg', f.bytes); } }
    if (remote && copies.length === 1 && fingerprint(remote) === fingerprint(store.data)) { done = true; break; }
    const now = await drive.list();
    if (state(now) !== state(files)) { files = now; continue; } // другое устройство успело записать своё — объединяем заново
    progress('Отправляю данные…');
    const bytes = new TextEncoder().encode(JSON.stringify(store.data)), primary = copies.at(-1);
    if (primary) await drive.update(primary.id, 'application/json', bytes); else await drive.create(DB, 'application/json', bytes);
    for (const f of copies.slice(0, -1)) await drive.delete(f.id).catch(() => {});
    done = true;
  }
  if (!done) throw new SyncError('Другое устройство тоже отправляет изменения. Повторите синхронизацию');
  const need = photoNames(store.data), have = new Set(await db.fileNames());
  let n = 0;
  for (const f of files) if (need.has(f.name) && !have.has(f.name)) { progress(`Загружаю фото: ${++n}`); await db.putFile({ name: f.name, type: 'image/jpeg', bytes: await drive.download(f.id), at: Date.now() }); have.add(f.name); }
  for (const f of files) if (f.name !== DB && !need.has(f.name) && f.at < Date.now() - 2 * 864e5) await drive.delete(f.id).catch(() => {});
}

export class Google {
  name = 'Google Диск';
  constructor(cfg, db, run) {
    this.cfg = cfg; this.db = db; this.job = run; this.configured = !!cfg.clientId; this.message = '';
    this.drive = new Drive(cfg.mock || 'https://www.googleapis.com', () => { if (!this.canAuto) throw new SyncError(EXPIRED); return db.get('g.token'); });
  }
  /** Возврат со страницы Google: ответ приходит в адресе после «#». Вызывается один раз при запуске. */
  async accept() {
    const p = new URLSearchParams(location.hash.slice(1));
    if (!p.has('state')) return;
    history.replaceState(null, '', location.pathname);
    const state = this.db.get('g.state');
    await this.db.set('g.state', null);
    if (!state || p.get('state') !== state) return;
    if (!p.get('access_token')) { this.message = 'Вход не завершён: Google не дал доступ'; return; }
    if (!(p.get('scope') || '').split(' ').includes(SCOPE)) { this.message = 'Не разрешён доступ к папке приложения. Войдите снова и отметьте его'; return; }
    await this.db.set('g.token', p.get('access_token')); await this.db.set('g.until', Date.now() + (Number(p.get('expires_in')) - 60) * 1000); await this.db.set('g.on', true);
    this.fresh = true;
  }
  get signedIn() { return !!this.db.get('g.on'); }
  get canAuto() { return this.db.get('g.until', 0) > Date.now(); }
  get login() { return this.db.get('g.login', ''); }
  async signIn() {
    const state = crypto.randomUUID(), q = { client_id: this.cfg.clientId, redirect_uri: location.origin + location.pathname, response_type: 'token', scope: SCOPE, state, ...(this.login ? { login_hint: this.login } : { prompt: 'select_account' }) };
    await this.db.set('g.state', state);
    location.assign((this.cfg.mock ? this.cfg.mock + '/auth' : 'https://accounts.google.com/o/oauth2/v2/auth') + '?' + new URLSearchParams(q));
  }
  async run(progress) {
    if (!this.canAuto) throw new SyncError(EXPIRED);
    if (!this.login) { const o = await this.drive.call('GET', '/drive/v3/about?fields=user(emailAddress)'); await this.db.set('g.login', o.user?.emailAddress || ''); }
    await this.job(this.drive, progress);
  }
  async signOut() { for (const k of ['g.token', 'g.until', 'g.on', 'g.login']) await this.db.set(k, null); }
  settings(shell) {
    const { sync } = shell, go = (t, cls = 'primary') => button(t, () => this.signIn(), cls);
    if (!this.configured) return h('p', { class: 'hint' }, 'Синхронизация с Google Диском в веб-версии пока не подключена: данные хранятся только в этом браузере. Сохраняйте копию ниже.');
    if (!this.signedIn) return [h('p', { class: 'hint' }, 'Карточки, документы и фото станут общими с телефоном. Войдите в тот же аккаунт Google, что и там.'), this.message && h('p', { class: 'err' }, this.message), go('Войти через Google')];
    return [h('p', null, `Google Диск: ${this.login || 'вход выполнен'}`), h('p', { class: 'hint' + (sync.error || !this.canAuto ? ' err' : '') }, this.canAuto ? sync.text() : EXPIRED), this.message && h('p', { class: 'err' }, this.message),
      check('Автоматически', 'При открытии и после изменений, пока действует вход', this.db.get('sync.auto') !== 'off', async (on) => { await this.db.set('sync.auto', on ? null : 'off'); if (on) sync.auto(true); }),
      h('div', { class: 'btns' }, this.canAuto ? button('Синхронизировать', () => sync.now(), 'primary', { disabled: sync.running }) : go('Войти снова'), button('Выйти', async () => { await this.signOut(); sync.error = null; shell.render(); }))];
  }
}
