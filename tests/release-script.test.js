import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createZipBuffer, collectReleaseFiles, writeReleaseZip } from '../scripts/make-release-zip.mjs';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDirs = [];

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-zip-test-'));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function parseZip(buffer) {
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) throw new Error('EOCD not found');

  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  expect(eocdOffset).toBe(cdOffset + cdSize);

  const entries = [];
  let ptr = cdOffset;
  for (let i = 0; i < entryCount; i += 1) {
    expect(buffer.readUInt32LE(ptr)).toBe(0x02014b50);
    const flag = buffer.readUInt16LE(ptr + 8);
    const method = buffer.readUInt16LE(ptr + 10);
    const crc = buffer.readUInt32LE(ptr + 16);
    const compSize = buffer.readUInt32LE(ptr + 20);
    const uncompSize = buffer.readUInt32LE(ptr + 24);
    const nameLen = buffer.readUInt16LE(ptr + 28);
    const extraLen = buffer.readUInt16LE(ptr + 30);
    const commentLen = buffer.readUInt16LE(ptr + 32);
    const localOffset = buffer.readUInt32LE(ptr + 42);
    const name = buffer.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');

    expect(buffer.readUInt32LE(localOffset)).toBe(0x04034b50);
    const localNameLen = buffer.readUInt16LE(localOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = buffer.subarray(dataStart, dataStart + compSize);
    const data = method === 8 ? zlib.inflateRawSync(compressed) : Buffer.from(compressed);
    expect(data.length).toBe(uncompSize);

    entries.push({ name, flag, method, crc, data });
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

describe('make-release-zip', () => {
  it('creates a byte-accurate UTF-8 ZIP verified by parser and Windows Expand-Archive', () => {
    const batContent = Buffer.from('@echo off\r\nchcp 65001 >nul\r\necho 中文测试\r\n', 'utf8');
    const pngBytes = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe, 0x80, 0x7f]),
    ]);
    const zipBuffer = createZipBuffer([
      { name: 'AI群聊系统/启动群聊系统.bat', data: batContent },
      { name: 'AI群聊系统/public/icons/icon-192.png', data: pngBytes },
    ]);

    const parsed = parseZip(zipBuffer);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].name).toBe('AI群聊系统/启动群聊系统.bat');
    expect(parsed[0].flag & 0x0800).toBe(0x0800);
    expect(parsed[0].data.equals(batContent)).toBe(true);
    expect(parsed[1].data.equals(pngBytes)).toBe(true);

    const dir = makeTempDir();
    const zipPath = path.join(dir, 'sample.zip');
    fs.writeFileSync(zipPath, zipBuffer);

    if (process.platform === 'win32') {
      const extractDir = path.join(dir, 'extracted');
      execFileSync('powershell.exe', [
        '-NoProfile',
        '-Command',
        `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${extractDir}' -Force`,
      ], { stdio: 'pipe' });
      const extractedBat = path.join(extractDir, 'AI群聊系统', '启动群聊系统.bat');
      expect(fs.existsSync(extractedBat)).toBe(true);
      expect(fs.readFileSync(extractedBat).equals(batContent)).toBe(true);
      const extractedPng = path.join(extractDir, 'AI群聊系统', 'public', 'icons', 'icon-192.png');
      expect(fs.readFileSync(extractedPng).equals(pngBytes)).toBe(true);
    }
  });

  it('collects whitelisted project files and writes release zip via writeReleaseZip', () => {
    const collected = collectReleaseFiles(PROJECT_ROOT);
    expect(collected.length).toBeGreaterThan(0);
    const names = collected.map((e) => e.name);
    expect(names).toContain('AI群聊系统/package.json');
    expect(names).toContain('AI群聊系统/public/icons/icon-192.png');
    expect(names).toContain('AI群聊系统/启动群聊系统.bat');
    expect(names.some((n) => n.includes('/node_modules/') || n.includes('/data/'))).toBe(false);

    const outFile = path.join(makeTempDir(), 'nested', 'out.zip');
    const result = writeReleaseZip({ rootDir: PROJECT_ROOT, outFile });
    expect(result.fileCount).toBe(collected.length);
    expect(result.sizeBytes).toBeGreaterThan(0);
    const written = fs.readFileSync(outFile);
    expect(parseZip(written)).toHaveLength(collected.length);
  });
});
