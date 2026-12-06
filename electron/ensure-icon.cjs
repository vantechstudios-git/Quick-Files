const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}
function mix(a, b, t) {
  return a + (b - a) * clamp(t, 0, 1);
}
function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function sdRoundBox(px, py, cx, cy, hx, hy, r) {
  const ax = Math.abs(px - cx) - (hx - r);
  const ay = Math.abs(py - cy) - (hy - r);
  const ox = Math.max(ax, 0);
  const oy = Math.max(ay, 0);
  return Math.min(Math.max(ax, ay), 0) + Math.hypot(ox, oy) - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function smin(a, b, k) {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return mix(b, a, h) - k * h * (1 - h);
}

function sdFolder(px, py) {
  const tab = sdRoundBox(px, py, 66, 65, 48, 27, 20);
  const shoulder = sdSegment(px, py, 96, 56, 126, 78) - 16;
  const body = sdRoundBox(px, py, 128, 141, 110, 79, 24);
  return smin(smin(tab, shoulder, 6), body, 6);
}

function sdQ(px, py) {
  const ring = Math.abs(Math.hypot(px - 90, py - 142) - 27.5) - 8.5;
  const tail = sdSegment(px, py, 108, 160, 125, 177) - 8.2;
  return Math.min(ring, tail);
}

function sdF(px, py) {
  const stem = sdRoundBox(px, py, 153.5, 142, 8.5, 36, 8);
  const top = sdRoundBox(px, py, 171.5, 114.2, 26.5, 8.2, 8);
  const mid = sdRoundBox(px, py, 166.5, 141.8, 21.5, 7.8, 7.5);
  return Math.min(stem, top, mid);
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function renderIconPng(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const scale = 256 / size;
  const aa = Math.max(0.7, 0.85 * scale);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5) * scale;
      const py = (y + 0.5) * scale;
      const dFolder = sdFolder(px, py);

      const dBorder = Math.abs(dFolder) - 5.5;
      const borderAlpha = 1 - smoothstep(-aa, aa, dBorder);
      const bodyAlpha = 1 - smoothstep(-aa, aa, dFolder - 5.5);
      const rimGlow = Math.exp(-Math.max(0, dBorder) * 0.16) * 0.28;

      const gradT = clamp((px - 24 + (py - 38)) / 390, 0, 1);
      let r = mix(20, 6, gradT);
      let g = mix(15, 5, gradT);
      let b = mix(34, 10, gradT);

      if (dFolder < -6 && px > 28 && px < 228) {
        const dCrease = Math.abs(py - 84) - 1.6;
        const creaseA = (1 - smoothstep(-aa * 0.8, aa * 0.8, dCrease)) * 0.28;
        r = mix(r, 168, creaseA);
        g = mix(g, 85, creaseA);
        b = mix(b, 247, creaseA);
      }

      const dQF = Math.min(sdQ(px, py), sdF(px, py));
      const qfGlow = dFolder < -4 ? Math.exp(-Math.max(0, dQF) * 0.14) * 0.42 : 0;
      const qfAlpha = 1 - smoothstep(-aa * 0.85, aa * 0.85, dQF);

      const txtT = clamp((py - 106) / 72, 0, 1);
      const tr = mix(235, 152, txtT);
      const tg = mix(214, 60, txtT);
      const tb = mix(255, 240, txtT);

      if (qfGlow > 0) {
        r = mix(r, 168, qfGlow);
        g = mix(g, 85, qfGlow);
        b = mix(b, 247, qfGlow);
      }
      if (qfAlpha > 0) {
        r = mix(r, tr, qfAlpha);
        g = mix(g, tg, qfAlpha);
        b = mix(b, tb, qfAlpha);
      }

      const br = mix(192, 126, gradT);
      const bg = mix(132, 34, gradT);
      const bb = mix(252, 206, gradT);

      let outR = r;
      let outG = g;
      let outB = b;
      let outA = Math.max(bodyAlpha, borderAlpha);

      if (borderAlpha > 0) {
        const w = borderAlpha / Math.max(outA, 1e-5);
        outR = mix(outR, br, w);
        outG = mix(outG, bg, w);
        outB = mix(outB, bb, w);
      }
      if (outA < 1 && rimGlow > 0) {
        outR = mix(168, outR, outA);
        outG = mix(85, outG, outA);
        outB = mix(247, outB, outA);
        outA = clamp(outA + rimGlow * (1 - outA), 0, 1);
      }

      const idx = (y * size + x) * 4;
      rgba[idx] = Math.round(clamp(outR, 0, 255));
      rgba[idx + 1] = Math.round(clamp(outG, 0, 255));
      rgba[idx + 2] = Math.round(clamp(outB, 0, 255));
      rgba[idx + 3] = Math.round(clamp(outA * 255, 0, 255));
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const rawScan = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) {
    rawScan[y * (1 + size * 4)] = 0;
    rgba.copy(rawScan, y * (1 + size * 4) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const idat = zlib.deflateSync(rawScan, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildIcoFromPngs(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);

  const dirEntries = [];
  let offset = 6 + frames.length * 16;

  for (const { size, png } of frames) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...frames.map((f) => f.png)]);
}

function ensureIcons() {
  const assetsDir = path.join(__dirname, 'assets');
  const publicDir = path.join(__dirname, '..', 'public');
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.mkdirSync(publicDir, { recursive: true });

  const sizes = [256, 128, 64, 48, 32, 16];
  const frames = sizes.map((size) => ({ size, png: renderIconPng(size) }));

  const iconPngPath = path.join(assetsDir, 'icon.png');
  const iconIcoPath = path.join(assetsDir, 'icon.ico');
  const publicPngPath = path.join(publicDir, 'qf-logo.png');

  fs.writeFileSync(iconPngPath, frames[0].png);
  fs.writeFileSync(publicPngPath, frames[0].png);
  fs.writeFileSync(iconIcoPath, buildIcoFromPngs(frames));
}

ensureIcons();
