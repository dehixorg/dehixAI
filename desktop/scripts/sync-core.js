'use strict';
// Copies the shared analysis code into desktop/core so the installer can ship it, and draws the app icon.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.join(__dirname, '..');
const src = path.join(root, '..', 'cli', 'lib');
const dest = path.join(root, 'core');
fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(dest, { recursive: true });
for (const f of fs.readdirSync(src)) if (f.endsWith('.js')) fs.copyFileSync(path.join(src, f), path.join(dest, f));
console.log(`core: copied ${fs.readdirSync(dest).length} files`);

// 512x512 PNG icon drawn with plain code (a lens ring on a dark rounded square), so no binary file is committed.
function icon(size = 512) {
  const px = Buffer.alloc(size * size * 4);
  const c = size / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const rr = size * 0.18; // rounded-square mask
    const dx = Math.max(Math.abs(x - c) - (c - rr), 0), dy = Math.max(Math.abs(y - c) - (c - rr), 0);
    if (Math.hypot(dx, dy) > rr) { px[i + 3] = 0; continue; }
    const d = Math.hypot(x - c * 0.92, y - c * 0.92);
    const ring = d > size * 0.2 && d < size * 0.29;
    const handle = Math.abs((x - c) - (y - c)) < size * 0.035 && x > c * 1.12 && x < c * 1.62 && y > c * 1.12 && y < c * 1.62;
    const on = ring || handle;
    px[i] = on ? 94 : 24; px[i + 1] = on ? 234 : 30; px[i + 2] = on ? 212 : 46; px[i + 3] = 255;
  }
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let k = n; for (let j = 0; j < 8; j++) k = k & 1 ? 0xedb88320 ^ (k >>> 1) : k >>> 1; return k >>> 0; });
  const crc = b => { let k = 0xffffffff; for (const v of b) k = crcTable[(k ^ v) & 255] ^ (k >>> 8); return (k ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cr]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
fs.mkdirSync(path.join(root, 'build'), { recursive: true });
fs.writeFileSync(path.join(root, 'build', 'icon.png'), icon());
console.log('icon: build/icon.png');
