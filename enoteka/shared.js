// This file format is also read by Android's SharedWarehouses.
import { dec, enc, SyncError } from './yandex.js';

const MANIFEST = 'warehouse.json';
const EVENT = /^move-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.json$/;
const MAX_QTY = 2147483647;
const validQty = (n) => Number.isInteger(n) && n >= 0 && n <= MAX_QTY;

export function invitedFolder(text) {
  const matches = text.matchAll(/(?<![A-Za-z0-9_-])Enoteka-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?![A-Za-z0-9_-])/g);
  const folders = new Set(Array.from(matches, ([folder]) => folder));
  return folders.size === 1 ? [...folders][0] : null;
}

function apply(positions, movement) {
  const old = positions.get(movement.position);
  const qty = (old?.qty ?? 0) + movement.delta;
  if (!validQty(qty) || !movement.delta) return false;
  if (movement.name.trim()) {
    if (old || movement.position !== movement.id || movement.delta < 1) return false;
    positions.set(movement.position, { id: movement.position, name: movement.name, qty });
  } else {
    if (!old) return false;
    positions.set(old.id, { ...old, qty });
  }
  return true;
}

export async function createWarehouse(disk, name, positions = [], folder = 'Enoteka-' + crypto.randomUUID()) {
  const target = disk.warehouse(folder);
  await target.createWarehouseFolder();
  const ordered = (list) => [...list].sort((a, b) => a.id.localeCompare(b.id)).map(({ id, name, qty }) => ({ id, name, qty }));
  const manifest = { version: 1, name, positions: ordered(positions) };
  if (await target.version(MANIFEST) != null) {
    const saved = dec(await target.download(MANIFEST));
    if (saved.version !== manifest.version || saved.name !== name || JSON.stringify(ordered(saved.positions)) !== JSON.stringify(manifest.positions)) {
      throw new SyncError('Склад уже подготовлен с другими остатками. Проверьте данные перед подключением.');
    }
    return openWarehouse(disk, folder);
  }
  await target.upload(MANIFEST, enc(manifest), false);
  return { folder, name, positions: manifest.positions, history: [] };
}

export async function openWarehouse(disk, folder) {
  const target = disk.warehouse(folder);
  const manifest = dec(await target.download(MANIFEST));
  const invalid = () => new SyncError('Файл общего склада повреждён или записан более новой версией');
  if (manifest.version !== 1 || !manifest.name?.trim() || !Array.isArray(manifest.positions)) throw invalid();
  const positions = new Map(manifest.positions.map((p) => [p.id, p]));
  if (positions.size !== manifest.positions.length || [...positions.values()].some((p) => !p.name?.trim() || !validQty(p.qty))) throw invalid();
  const events = [];
  for (const [file, meta] of await target.list('')) {
    if (!EVENT.test(file)) continue;
    const movement = dec(await target.download(file));
    if (file !== `move-${movement.id}.json` || !Number.isInteger(movement.delta) || !movement.delta
        || Math.abs(movement.delta) > MAX_QTY || !meta.created || typeof movement.name !== 'string') throw invalid();
    events.push({ movement, at: meta.created });
  }
  events.sort((a, b) => a.at - b.at || Number(!a.movement.name) - Number(!b.movement.name)
    || Number(a.movement.delta < 0) - Number(b.movement.delta < 0) || a.movement.id.localeCompare(b.movement.id));
  const history = events.map((entry) => ({ ...entry, applied: apply(positions, entry.movement) })).reverse();
  return { folder, name: manifest.name, positions: [...positions.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru')), history };
}

export async function moveWarehouse(disk, folder, movement) {
  const current = await openWarehouse(disk, folder);
  if (current.history.some((entry) => entry.movement.id === movement.id)) return current;
  if (!apply(new Map(current.positions.map((p) => [p.id, p])), movement)) throw new SyncError('Остаток изменился. Обновите склад и проверьте количество');
  const file = `move-${movement.id}.json`;
  if (!EVENT.test(file)) throw new SyncError('Неверный номер движения');
  await disk.warehouse(folder).upload(file, enc(movement), false);
  return openWarehouse(disk, folder);
}
