// Обмен с Яндекс Диском: enoteka.json и файлы photos/. Порядок тот же, что в приложении для телефона (sync/SyncManager.kt).
import { fingerprint, merge, normalize, photoNames } from './model.js';
import { SyncError } from './yandex.js';

const DATA = 'enoteka.json', DIR = 'photos';

export async function syncEnoteka(store, disk, progress) {
  const { db } = store;
  const mark = async (remote, data) => { await db.set('sync.remote', remote); await db.set('sync.local', fingerprint(data)); };
  for (let attempt = 0; attempt < 3; attempt++) {
    progress('Проверяю Яндекс Диск…');
    const ver = await disk.version(DATA);
    let upload = !ver || fingerprint(store.data) !== db.get('sync.local');
    if (ver && ver !== db.get('sync.remote')) {
      progress('Загружаю данные…');
      let remote;
      try { remote = normalize(JSON.parse(new TextDecoder().decode(await disk.download(DATA)))); } catch (e) { throw e instanceof SyntaxError ? new SyncError('Данные на Яндекс Диске повреждены — запись остановлена') : e; }
      // Без пауз между чтением своих данных и записью: правка, сделанная во время загрузки, не пропадёт.
      const merged = merge(store.data, remote);
      upload = fingerprint(merged) !== fingerprint(remote);
      await store.replace(merged);
    }
    const data = store.data, needed = [...photoNames(data)], mine = new Set(await db.fileNames()), missing = needed.filter((n) => !mine.has(n));
    if (!upload && !missing.length) return mark(ver, data);
    const there = await disk.list(DIR), get = missing.filter((n) => there.has(n)), send = needed.filter((n) => mine.has(n) && !there.has(n));
    for (const [i, name] of get.entries()) {
      progress(`Загружаю фото: ${i + 1} из ${get.length}`);
      await db.putFile({ name, type: 'image/jpeg', bytes: (await disk.download(`${DIR}/${name}`)).slice().buffer, at: Date.now() });
    }
    if (!upload) return mark(ver, data);
    // Сначала фото, потом данные: ссылок на файлы, которых ещё нет, на Диске не бывает.
    for (const [i, name] of send.entries()) {
      progress(`Отправляю фото: ${i + 1} из ${send.length}`);
      await disk.upload(`${DIR}/${name}`, new Uint8Array((await db.file(name)).bytes));
    }
    if (await disk.version(DATA) !== ver) continue; // другое устройство успело записать своё — объединяем заново
    progress('Отправляю данные…');
    await disk.upload(DATA, new TextEncoder().encode(JSON.stringify(data)));
    await mark(await disk.version(DATA), data);
    const keep = new Set(needed), old = Date.now() - 2 * 864e5;
    for (const [name, f] of there) if (!keep.has(name) && f.created && f.created < old) await disk.delete(`${DIR}/${name}`);
    return;
  }
  throw new SyncError('Другое устройство тоже отправляет изменения. Повторите синхронизацию');
}
