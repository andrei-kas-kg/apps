// Данные на устройстве: IndexedDB. Настройки и данные — ключ → значение (копия в памяти), файлы — отдельно.
// Одинаковый файл в веб-версиях «Командировок», FinanceApp и «Домашней энотеки».

export class Db {
  static async open(name) {
    const idb = await new Promise((ok, fail) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('kv', { keyPath: 'key' }); r.result.createObjectStore('files', { keyPath: 'name' }); };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fail(r.error);
    });
    const db = new Db(idb);
    db.map = new Map((await db.#run('kv', 'readonly', (o) => o.getAll())).map((r) => [r.key, r.value]));
    return db;
  }
  constructor(idb) { this.idb = idb; this.map = new Map(); this.closed = false; this.onError = () => {}; }

  /** Запись считается сделанной, когда завершилась транзакция. */
  #run(store, mode, f) {
    return new Promise((ok, fail) => {
      // Приложение открыли в другой вкладке: эта больше не пишет, чтобы не затереть её правки.
      if (this.closed && mode === 'readwrite') return fail(new Error('Приложение открыто в другой вкладке'));
      const tx = this.idb.transaction(store, mode);
      const r = f(tx.objectStore(store));
      tx.oncomplete = () => ok(r.result);
      tx.onerror = tx.onabort = () => fail(tx.error || new Error('Не удалось записать данные'));
    });
  }
  get(key, def = null) { return this.map.get(key) ?? def; }
  async set(key, value) {
    if (value == null) this.map.delete(key); else this.map.set(key, value);
    try {
      await this.#run('kv', 'readwrite', (o) => (value == null ? o.delete(key) : o.put({ key, value })));
    } catch (e) { this.onError(e); throw e; }
  }
  /** { name, type, bytes: ArrayBuffer, at } */
  file(name) { return this.#run('files', 'readonly', (o) => o.get(name)); }
  fileNames() { return this.#run('files', 'readonly', (o) => o.getAllKeys()); }
  async putFile(f) { try { await this.#run('files', 'readwrite', (o) => o.put(f)); } catch (e) { this.onError(e); throw e; } }
  delFile(name) { return this.#run('files', 'readwrite', (o) => o.delete(name)); }
}

/** То же в памяти — для тестов. */
export class MemDb {
  map = new Map(); files = new Map();
  get(k, d = null) { return this.map.get(k) ?? d; }
  async set(k, v) { if (v == null) this.map.delete(k); else this.map.set(k, structuredClone(v)); }
  async file(n) { return this.files.get(n); }
  async fileNames() { return [...this.files.keys()]; }
  async putFile(f) { this.files.set(f.name, f); }
  async delFile(n) { this.files.delete(n); }
}

export const newUid = () => crypto.randomUUID().replaceAll('-', '');
