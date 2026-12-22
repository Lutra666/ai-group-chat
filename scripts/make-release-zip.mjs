import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGE_ROOT = 'AI群聊系统';

const FILE_WHITELIST = [
  'package.json',
  'package-lock.json',
  '.npmrc',
  'vite.config.ts',
  'tsconfig.json',
  'index.html',
  'README.md',
  'CHANGELOG.md',
  '启动群聊系统.bat',
  '接入其他电脑智能体.bat',
];

const DIR_WHITELIST = [
  'src',
  'server',
  'connector',
  'scripts',
  'public',
  'tests',
  'mcp',
  'skills',
  'deploy',
  'docs',
];

const EXCLUDED_SEGMENTS = new Set([
  'node_modules',
  '.git',
  'data',
  'dist',
  'release-dist',
  'release',
  'packs',
  'screenshots',
  '.design-qa',
]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date(2024, 0, 1, 0, 0, 0)) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime = ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | ((date.getSeconds() >> 1) & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) | (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

export function createZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const { dosTime, dosDate } = dosDateTime();

  for (const entry of entries) {
    const name = String(entry.name).replace(/\\/g, '/');
    const nameBuffer = Buffer.from(name, 'utf8');
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const compressed = zlib.deflateRawSync(data);
    const crc = crc32(data);
    const flag = 0x0800;
    const method = 8;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(flag, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuffer.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuffer, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(flag, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuffer.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuffer);
    offset += localHeader.length + nameBuffer.length + compressed.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirectory, eocd]);
}

function shouldSkipRelative(relPath) {
  const normalized = relPath.split(path.sep).join('/');
  const segments = normalized.split('/');
  if (segments.some((seg) => EXCLUDED_SEGMENTS.has(seg))) return true;
  const base = segments[segments.length - 1] || '';
  if (base.endsWith('.log') || base.includes('.bak-')) return true;
  return false;
}

export function collectReleaseFiles(rootDir) {
  const entries = [];
  const pushFile = (absPath, relPath) => {
    if (shouldSkipRelative(relPath)) return;
    const posixRel = relPath.split(path.sep).join('/');
    entries.push({
      name: `${PACKAGE_ROOT}/${posixRel}`,
      data: fs.readFileSync(absPath),
    });
  };

  const walk = (absDir, relDir) => {
    if (!fs.existsSync(absDir)) return;
    const items = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const item of items) {
      const absPath = path.join(absDir, item.name);
      const relPath = relDir ? path.join(relDir, item.name) : item.name;
      if (shouldSkipRelative(relPath)) continue;
      if (item.isDirectory()) {
        walk(absPath, relPath);
      } else if (item.isFile()) {
        pushFile(absPath, relPath);
      }
    }
  };

  for (const file of FILE_WHITELIST) {
    const absPath = path.join(rootDir, file);
    if (fs.existsSync(absPath) && fs.statSync(absPath).isFile()) {
      pushFile(absPath, file);
    }
  }

  for (const dir of DIR_WHITELIST) {
    walk(path.join(rootDir, dir), dir);
  }

  return entries;
}

export function writeReleaseZip({ rootDir = ROOT_DIR, outFile } = {}) {
  const target = outFile || path.join(rootDir, 'release', 'NEXUS-windows-x64.zip');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const entries = collectReleaseFiles(rootDir);
  const zipBuffer = createZipBuffer(entries);
  fs.writeFileSync(target, zipBuffer);
  return { outFile: target, fileCount: entries.length, sizeBytes: zipBuffer.length };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outFile = outIdx !== -1 && args[outIdx + 1]
    ? path.resolve(args[outIdx + 1])
    : path.join(ROOT_DIR, 'release', 'NEXUS-windows-x64.zip');
  const result = writeReleaseZip({ rootDir: ROOT_DIR, outFile });
  const sizeMb = (result.sizeBytes / (1024 * 1024)).toFixed(2);
  console.log(`Release ZIP: ${result.outFile}`);
  console.log(`Files: ${result.fileCount}, Size: ${sizeMb} MB (${result.sizeBytes} bytes)`);
}
