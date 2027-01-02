// Яндекс Диск из браузера: вход через PKCE (без секретного ключа) и файлы папки приложения.
// Одинаковый файл в веб-версиях «Командировок» и FinanceApp; основа — «Заметки».

export const enc = (o) => new TextEncoder().encode(JSON.stringify(o));
export const dec = (b) => JSON.parse(new TextDecoder().decode(b));

/** Понятная пользователю ошибка. */
export class SyncError extends Error {}
/** Нет связи. */
export class NetworkError extends Error {}

export async function http(method, url, { headers, body, timeout = 30000 } = {}) {
  try {
    const r = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(timeout), cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    const bytes = new Uint8Array(await r.arrayBuffer());
    return { code: r.status, bytes, json() { try { return dec(bytes) || {}; } catch { return {}; } } };
  } catch (e) {
    throw new NetworkError(e.message);
  }
}

// ---- Вход: OAuth с PKCE. Секретный ключ приложения в браузере не нужен и здесь его нет.

const b64url = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export class Auth {
  constructor(cfg, repo) { this.cfg = cfg; this.repo = repo; }

  /** Адрес страницы Яндекса, которая покажет код. Проверочная строка хранится до ввода кода: iPhone может перезапустить приложение. */
  async startUrl() {
    let v = this.repo.get('ya.verifier');
    if (!v) { v = b64url(crypto.getRandomValues(new Uint8Array(48))); await this.repo.set('ya.verifier', v); }
    const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))));
    return `${this.cfg.oauth}/authorize?` + new URLSearchParams({
      response_type: 'code', client_id: this.cfg.clientId, redirect_uri: 'https://oauth.yandex.ru/verification_code',
      code_challenge: challenge, code_challenge_method: 'S256', force_confirm: 'yes',
    });
  }

  async #token(form) {
    const r = await http('POST', `${this.cfg.oauth}/token`, { body: new URLSearchParams({ client_id: this.cfg.clientId, ...form }) });
    const o = r.json();
    if (r.code !== 200 || !o.access_token) return { error: o.error_description || o.error || `HTTP ${r.code}` };
    await this.repo.set('ya.access', o.access_token);
    if (o.refresh_token) await this.repo.set('ya.refresh', o.refresh_token);
    return { access: o.access_token };
  }

  async finish(code) {
    const r = await this.#token({ grant_type: 'authorization_code', code: code.trim(), code_verifier: this.repo.get('ya.verifier', '') });
    if (r.error) throw new SyncError(/expired|invalid/i.test(r.error) ? 'Яндекс не принял код. Откройте страницу ещё раз и введите новый код' : `Ошибка входа: ${r.error}`);
    await this.repo.set('ya.verifier', null);
  }

  async renew() {
    const t = this.repo.get('ya.refresh');
    return t ? (await this.#token({ grant_type: 'refresh_token', refresh_token: t })).access || null : null;
  }
}

export class YandexDisk {
  constructor(cfg, repo, auth, sharedRoot = null) {
    this.cfg = cfg; this.repo = repo; this.auth = auth; this.sharedRoot = sharedRoot;
  }

  warehouse(folder) {
    if (!/^Enoteka-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(folder)) throw new SyncError("Введите имя папки Enoteka с Яндекс Диска");
    return new YandexDisk(this.cfg, this.repo, this.auth, `disk:/${folder}/`);
  }

  async createWarehouseFolder() {
    if (!this.sharedRoot) throw new SyncError("Имя папки склада не задано");
    await this.#mkdir(await this.#full(""));
  }

  async #call(method, path, q = {}) {
    let token = this.repo.get('ya.access');
    if (!token) throw new SyncError('Войдите в Яндекс в настройках');
    const url = `${this.cfg.api}/v1/disk${path}?${new URLSearchParams(q)}`;
    for (let attempt = 0; ; attempt++) {
      const r = await http(method, url, { headers: { Authorization: `OAuth ${token}` } });
      if (r.code !== 401 || attempt) return r;
      token = await this.auth.renew();
      if (!token) throw new SyncError('Вход в Яндекс устарел — войдите заново в настройках');
    }
  }

  #fail(r, what) {
    const o = r.json();
    if (o.error === 'DiskAPIDisabledForOverdraftUserError') throw new SyncError('Яндекс Диск переполнен — пока места не хватает, Яндекс закрывает доступ к Диску для приложений');
    if (r.code === 403) throw new SyncError(`Яндекс не дал доступ к Диску (${what})${o.message ? ': ' + o.message : '. Войдите заново'}`);
    if (r.code === 507) throw new SyncError('На Яндекс Диске не хватает места');
    throw new SyncError(`Яндекс Диск ответил ${r.code} (${what})${o.message ? ': ' + o.message : ''}`);
  }

  async #root() {
    if (this.sharedRoot) return this.sharedRoot;
    let root = this.repo.get('ya.root');
    if (root) return root;
    const r = await this.#call('GET', '/resources', { path: 'app:/', fields: 'path' });
    if (r.code === 200 || r.code === 404) root = 'app:/';
    else if (r.code === 403 && r.json().error !== 'DiskAPIDisabledForOverdraftUserError') root = this.cfg.diskRoot;
    else this.#fail(r, 'проверка доступа');
    await this.repo.set('ya.root', root);
    return root;
  }

  async #full(path) { const p = ((await this.#root()) + path).replace(/\/+$/, ''); return p.endsWith(':') ? p + '/' : p; }

  /** Файлы папки: имя → { md5, created }. */
  async list(dir) {
    const out = new Map();
    for (let offset = 0; ;) {
      const r = await this.#call('GET', '/resources', {
        path: await this.#full(dir), limit: 1000, offset,
        fields: '_embedded.items.name,_embedded.items.md5,_embedded.items.created,_embedded.items.type,_embedded.total',
      });
      if (r.code === 404) return out;
      if (r.code !== 200) this.#fail(r, 'список файлов');
      const page = r.json()._embedded;
      // Обрывок ответа нельзя принять за пустую папку: иначе файлы посчитаются удалёнными.
      if (!page || !Array.isArray(page.items)) throw new SyncError('Яндекс Диск прислал непонятный список файлов');
      for (const f of page.items) if (f.type === 'file') out.set(f.name, { md5: f.md5 || '', created: Date.parse(f.created) || 0 });
      offset += page.items.length;
      if (!page.items.length || offset >= (page.total ?? offset)) return out;
    }
  }

  /** Версия файла (md5); null — файла нет. */
  async version(path) {
    const r = await this.#call('GET', '/resources', { path: await this.#full(path), fields: 'md5,modified,size' });
    if (r.code === 404) return null;
    if (r.code !== 200) this.#fail(r, 'проверка файла');
    const o = r.json();
    return o.md5 || [o.modified, o.size].filter((x) => x != null).join('|') || 'exists';
  }

  async #mkdir(p) {
    const r = await this.#call('PUT', '/resources', { path: p });
    if (r.code !== 201 && r.code !== 409) this.#fail(r, 'создание папки');
  }

  async upload(path, bytes, overwrite = true, retried = false) {
    const r = await this.#call('GET', '/resources/upload', { path: await this.#full(path), overwrite });
    if (r.code === 409 && !retried && !this.sharedRoot) {
      const root = await this.#root();
      if (root !== 'app:/') await this.#mkdir(root.replace(/\/$/, ''));
      if (path.includes('/')) await this.#mkdir(await this.#full(path.slice(0, path.lastIndexOf('/'))));
      return this.upload(path, bytes, overwrite, true);
    }
    if (r.code !== 200) this.#fail(r, 'подготовка выгрузки');
    const put = await http('PUT', r.json().href, { body: bytes, timeout: 120000 });
    if (put.code < 200 || put.code > 299) this.#fail(put, 'выгрузка');
  }

  async download(path) {
    const r = await this.#call('GET', '/resources/download', { path: await this.#full(path) });
    if (r.code === 404) throw new SyncError(`На Диске нет файла ${path}`);
    if (r.code !== 200) this.#fail(r, 'подготовка загрузки');
    const g = await http('GET', r.json().href, { timeout: 120000 });
    if (g.code < 200 || g.code > 299) this.#fail(g, 'загрузка');
    return g.bytes;
  }

  async delete(path) {
    const r = await this.#call('DELETE', '/resources', { path: await this.#full(path), permanently: true });
    if ((r.code < 200 || r.code > 299) && r.code !== 404) this.#fail(r, 'удаление');
  }

  async login() {
    const r = await this.#call('GET', '', { fields: 'user' });
    const u = r.code === 200 ? r.json().user : null;
    return u?.login || u?.display_name || null;
  }
}


/** Вход через Яндекс и настройки синхронизации для общего каркаса (shell.js). run — обмен данными программы. */
export class Yandex {
  constructor(cfg, db, run) {
    this.db = db; this.exchange = run; this.name = 'Яндекс Диск'; this.configured = !!cfg.clientId;
    const c = { oauth: cfg.mock || 'https://oauth.yandex.ru', api: cfg.mock || 'https://cloud-api.yandex.net', clientId: cfg.clientId, diskRoot: cfg.diskRoot };
    this.auth = new Auth(c, db);
    this.disk = new YandexDisk(c, db, this.auth);
  }
  get signedIn() { return !!this.db.get('ya.access'); }
  get login() { return this.db.get('ya.login'); }
  async run(progress) {
    await this.exchange(this.disk, progress);
    if (!this.login) await this.db.set('ya.login', await this.disk.login().catch(() => null));
  }
  async signOut() {
    for (const k of [...this.db.map.keys()]) if (k.startsWith('ya.') || k.startsWith('sync.')) await this.db.set(k, null);
  }
}
