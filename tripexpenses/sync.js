// Обмен с Яндекс Диском: trip-expenses.json и файлы attachments/. Порядок — docs/EXPORT_FORMAT.md, как в sync/SyncManager.kt.
import { attachmentNames, fingerprint, forExport, merge, normalize, pristine } from './model.js';
import { dec, enc, SyncError } from './yandex.js';

const DATA = 'trip-expenses.json', LEGACY = 'trip-expenses.zip', DIR = 'attachments';
const type = (n) => (/\.pdf$/i.test(n) ? 'application/pdf' : /\.png$/i.test(n) ? 'image/png' : 'image/jpeg');

export async function syncTrips(store, disk, progress, version) {
  const { db } = store;
  for (let attempt = 0; attempt < 3; attempt++) {
    progress('Проверяю Яндекс Диск…');
    const ver = await disk.version(DATA);
    if (!ver && await disk.version(LEGACY)) throw new SyncError('На Диске данные старой версии. Откройте «Командировки» на телефоне или компьютере и синхронизируйте там — данные перейдут в новый вид');
    let upload = !ver || fingerprint(store.data) !== db.get('sync.local');
    if (ver && ver !== db.get('sync.remote')) {
      progress('Загружаю данные…');
      const raw = dec(await disk.download(DATA));
      const remote = normalize(raw);
      if (!(raw.formatVersion >= 4)) throw new SyncError('Данные на Диске записаны старой версией программы. Обновите её и синхронизируйте там');
      // Без пауз между чтением своих данных и записью: правка, сделанная во время загрузки, не пропадёт.
      const merged = pristine(store.data) ? { ...remote, settings: { ...remote.settings, theme: 'SYSTEM' } } : merge(store.data, remote);
      upload = fingerprint(merged) !== fingerprint(remote);
      await store.replace(merged);
    }
    const data = store.data, needed = [...attachmentNames(data)];
    const mine = new Set(await db.fileNames());
    const missing = needed.filter((n) => !mine.has(n));
    if (!upload && !missing.length) { await mark(ver, data); return; }
    const there = await disk.list(DIR);

    const fetchable = missing.filter((n) => there.has(n));
    for (const [i, name] of fetchable.entries()) {
      progress(`Загружаю документы: ${i + 1} из ${fetchable.length}`);
      await db.putFile({ name, type: type(name), bytes: (await disk.download(`${DIR}/${name}`)).slice().buffer, at: Date.now() });
    }
    if (!upload) { await mark(ver, data); return; }

    // Сначала документы, потом данные: ссылок на несуществующие файлы на Диске не бывает.
    const send = needed.filter((n) => mine.has(n) && !there.has(n));
    for (const [i, name] of send.entries()) {
      progress(`Отправляю документы: ${i + 1} из ${send.length}`);
      await disk.upload(`${DIR}/${name}`, new Uint8Array((await db.file(name)).bytes));
    }
    // Другое устройство успело записать свои данные — объединяем заново.
    if (await disk.version(DATA) !== ver) continue;
    progress('Отправляю данные…');
    await disk.upload(DATA, enc(forExport(data, version)));
    await mark(await disk.version(DATA), data);
    const keep = new Set(needed), dayAgo = Date.now() - 86400000;
    for (const [name, f] of there) if (!keep.has(name) && f.created && f.created < dayAgo) await disk.delete(`${DIR}/${name}`);
    return;
  }
  throw new SyncError('Другое устройство тоже отправляет изменения. Повторите синхронизацию');

  async function mark(remote, data) { await db.set('sync.remote', remote); await db.set('sync.local', fingerprint(data)); }
}
