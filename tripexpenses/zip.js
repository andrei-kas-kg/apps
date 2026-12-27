// ZIP без сторонних библиотек: запись без сжатия (для Excel и копии данных), чтение — и сжатых архивов программ.
const table = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(b) { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** files: [имя, Uint8Array | строка][] → Uint8Array[] (для Blob). */
export function writeZip(files) {
  const out = [], dir = [];
  let pos = 0, dirSize = 0;
  const d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), day = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const [name, body] of files) {
    const n = new TextEncoder().encode(name), b = typeof body === 'string' ? new TextEncoder().encode(body) : body, crc = crc32(b);
    const head = (central) => {
      const h = new DataView(new ArrayBuffer(central ? 46 : 30)), o = central ? 2 : 0;
      h.setUint32(0, central ? 0x02014b50 : 0x04034b50, true);
      if (central) h.setUint16(4, 20, true);
      h.setUint16(4 + o, 20, true); h.setUint16(6 + o, 0x800, true); h.setUint16(10 + o, time, true); h.setUint16(12 + o, day, true);
      h.setUint32(14 + o, crc, true); h.setUint32(18 + o, b.length, true); h.setUint32(22 + o, b.length, true); h.setUint16(26 + o, n.length, true);
      if (central) h.setUint32(42, pos, true);
      return new Uint8Array(h.buffer);
    };
    dir.push(head(true), n); dirSize += 46 + n.length;
    out.push(head(false), n, b); pos += 30 + n.length + b.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, dirSize, true); end.setUint32(16, pos, true);
  return [...out, ...dir, new Uint8Array(end.buffer)];
}

/** Архив → Map(имя → Uint8Array). */
export async function readZip(buffer) {
  const b = new Uint8Array(buffer), v = new DataView(buffer), files = new Map();
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Это не архив .zip или он повреждён');
  let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0; i--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nameLen = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nameLen));
    const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = b.slice(from, from + size);
    if (!name.endsWith('/')) files.set(name, method === 0 ? raw : new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()));
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return files;
}
