#!/usr/bin/env node
// Draws the portal icons used by the web app manifest (needed for installable
// web push, especially on iPhone). No image libraries required.
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

const table = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
const crc32 = buffer => {
  let c = ~0;
  for (const byte of buffer) c = table[(c ^ byte) & 255] ^ (c >>> 8);
  return ~c >>> 0;
};
const chunk = (type, data) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const kind = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([kind, data])));
  return Buffer.concat([length, kind, data, crc]);
};

const BG = [19, 38, 60];
const GOLD = [200, 165, 85];

function pixel(x, y, size) {
  const u = x / size;
  const v = y / size;
  const radius = 0.18;
  const inside =
    (u > radius || v > radius || (u - radius) ** 2 + (v - radius) ** 2 < radius ** 2) &&
    (u < 1 - radius || v > radius || (u - (1 - radius)) ** 2 + (v - radius) ** 2 < radius ** 2) &&
    (u > radius || v < 1 - radius || (u - radius) ** 2 + (v - (1 - radius)) ** 2 < radius ** 2) &&
    (u < 1 - radius || v < 1 - radius || (u - (1 - radius)) ** 2 + (v - (1 - radius)) ** 2 < radius ** 2);
  if (!inside) return [0, 0, 0, 0];
  const stem = u > 0.435 && u < 0.565 && v > 0.2 && v < 0.82;
  const arms = v > 0.3 && v < 0.42 && u > 0.28 && u < 0.72;
  return (stem || arms ? [...GOLD, 255] : [...BG, 255]);
}

function png(size) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(size * stride);
  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y, size);
      const at = y * stride + 1 + x * 4;
      raw[at] = r;
      raw[at + 1] = g;
      raw[at + 2] = b;
      raw[at + 3] = a;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

for (const size of [192, 512]) {
  writeFileSync(new URL(`../icon-${size}.png`, import.meta.url), png(size));
  console.log(`icon-${size}.png written`);
}
