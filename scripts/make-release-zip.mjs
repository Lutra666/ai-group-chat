import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createZipBuffer, crc32 } from '../server/zip.js';

export { crc32, createZipBuffer };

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
