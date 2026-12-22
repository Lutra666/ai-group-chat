import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const iconsDir = path.join(rootDir, 'public', 'icons');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type 0 (None)
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const BG = [0x12, 0x16, 0x20];
const FG = [0xc4, 0xf3, 0x5b];

function drawIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const radius = size * 0.22;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const px = x + 0.5;
      const py = y + 0.5;

      // Rounded square corner transparency
      const cx = px < radius ? radius : px > size - radius ? size - radius : px;
      const cy = py < radius ? radius : py > size - radius ? size - radius : py;
      if ((px - cx) ** 2 + (py - cy) ** 2 > radius ** 2) {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
        continue;
      }

      const nx = px / size;
      const ny = py / size;

      // Bold geometric "N": left stem, right stem, thick diagonal
      const inTopBottom = ny >= 0.22 && ny <= 0.78;
      const inLeft = nx >= 0.24 && nx <= 0.36 && inTopBottom;
      const inRight = nx >= 0.64 && nx <= 0.76 && inTopBottom;
      const diagCenterX = 0.30 + ((ny - 0.22) / (0.78 - 0.22)) * 0.40;
      const inDiag = inTopBottom && Math.abs(nx - diagCenterX) <= 0.078;

      const isFg = inLeft || inRight || inDiag;
      const color = isFg ? FG : BG;
      // Subtle micro-grain on background for texture and non-trivial PNG payload
      const grain = isFg ? 0 : ((x * 31 + y * 17 + ((x * y) % 11)) % 13) - 6;
      rgba[idx] = Math.max(0, Math.min(255, color[0] + grain));
      rgba[idx + 1] = Math.max(0, Math.min(255, color[1] + grain));
      rgba[idx + 2] = Math.max(0, Math.min(255, color[2] + grain));
      rgba[idx + 3] = 255;
    }
  }

  return encodePNG(size, size, rgba);
}

fs.mkdirSync(iconsDir, { recursive: true });

for (const size of [192, 512]) {
  const outPath = path.join(iconsDir, `icon-${size}.png`);
  const png = drawIcon(size);
  fs.writeFileSync(outPath, png);
  console.log(`Generated ${outPath} (${png.length} bytes)`);
}
