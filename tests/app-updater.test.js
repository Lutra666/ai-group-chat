import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAppUpdater } from '../server/appUpdater.js';
import { startServer } from '../server/index.js';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-updater-test-'));
const fakeDist = path.join(tmpRoot, 'dist');
const fakeAndroidDist = path.join(tmpRoot, 'android', 'dist');
const fakeApkBytes = Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.from('nexus-apk-fake-content-'.repeat(80))]);
const fakeApkSha = crypto.createHash('sha256').update(fakeApkBytes).digest('hex');

let srv = null;
let base = '';

beforeAll(async () => {
  fs.mkdirSync(path.join(fakeDist, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(fakeDist, 'index.html'), '<!doctype html><div id="root">NEXUS fake</div>');
  fs.writeFileSync(path.join(fakeDist, 'assets', 'app.js'), 'console.log("fake bundle");');
  fs.mkdirSync(fakeAndroidDist, { recursive: true });
  fs.writeFileSync(path.join(fakeAndroidDist, 'NEXUS-Android-v9.1.0.apk'), fakeApkBytes);
  fs.writeFileSync(path.join(fakeAndroidDist, 'nexus-android.json'), JSON.stringify({
    version: '9.1.0',
    versionCode: 91,
    filename: 'NEXUS-Android-v9.1.0.apk',
    size: fakeApkBytes.length,
    sha256: fakeApkSha,
  }));

  srv = await startServer({
    port: 0,
    host: '127.0.0.1',
    rootDir: tmpRoot,
    version: '9.0.0',
    minShell: '1.0.0',
    dbPath: path.join(tmpRoot, 'test.db'),
    discovery: false,
  });
  base = `http://127.0.0.1:${srv.port}`;
}, 30000);

afterAll(async () => {
  try { await srv?.close(); } catch { /* ignore */ }
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* ignore */ }
});

describe('createAppUpdater 单元行为', () => {
  it('打包 dist 生成带校验和的 bundle 清单', async () => {
    const updater = createAppUpdater({ rootDir: tmpRoot, version: '9.0.0', minShell: '1.2.0' });
    const manifest = await updater.getBundleManifest();
    expect(manifest.version).toBe('9.0.0');
    expect(manifest.minShell).toBe('1.2.0');
    expect(manifest.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(manifest.bundleId).toBe(`9.0.0-${manifest.checksum.slice(0, 10)}`);
    expect(manifest.size).toBeGreaterThan(0);

    const bundle = await updater.getBundle();
    expect(bundle.zip.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))).toBe(true);
    expect(crypto.createHash('sha256').update(bundle.zip).digest('hex')).toBe(manifest.checksum);
    // index.html 与 assets/app.js 都应包含在 zip 中
    const text = bundle.zip.toString('latin1');
    expect(text).toContain('index.html');
    expect(text).toContain('assets/app.js');
  });

  it('读取 APK 元数据并返回版本、大小与 SHA-256', async () => {
    const updater = createAppUpdater({ rootDir: tmpRoot, version: '9.0.0' });
    const info = await updater.getApkInfo();
    expect(info.available).toBe(true);
    expect(info.version).toBe('9.1.0');
    expect(info.filename).toBe('NEXUS-Android-v9.1.0.apk');
    expect(info.size).toBe(fakeApkBytes.length);
    expect(info.sha256).toBe(fakeApkSha);
  });

  it('缺少 dist 时 getBundle 抛错，缺失 APK 时 available=false', async () => {
    const emptyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-updater-empty-'));
    try {
      const updater = createAppUpdater({ rootDir: emptyRoot, version: '1.0.0' });
      await expect(updater.getBundle()).rejects.toThrow('renderer_missing');
      expect((await updater.getApkInfo()).available).toBe(false);
    } finally {
      fs.rmSync(emptyRoot, { recursive: true, force: true });
    }
  });
});

describe('主机更新接口（/api/app/*）', () => {
  it('/api/health 包含 package 版本号', async () => {
    const res = await fetch(`${base}/api/health`);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.version).toBe('9.0.0');
  });

  it('GET /api/app/bundle 返回清单，/api/app/bundle.zip 返回校验一致的 ZIP', async () => {
    const manifestRes = await fetch(`${base}/api/app/bundle`);
    expect(manifestRes.status).toBe(200);
    expect(manifestRes.headers.get('cache-control')).toContain('no-store');
    const manifest = await manifestRes.json();
    expect(manifest.version).toBe('9.0.0');
    expect(manifest.bundleId).toBe(`9.0.0-${manifest.checksum.slice(0, 10)}`);

    const zipRes = await fetch(`${base}/api/app/bundle.zip`);
    expect(zipRes.status).toBe(200);
    expect(zipRes.headers.get('content-type')).toContain('application/zip');
    const zipBuf = Buffer.from(await zipRes.arrayBuffer());
    expect(zipBuf.length).toBe(manifest.size);
    expect(crypto.createHash('sha256').update(zipBuf).digest('hex')).toBe(manifest.checksum);
  });

  it('GET /api/app/apk/info 与 /api/app/apk 返回内置 APK 信息与字节流', async () => {
    const info = await (await fetch(`${base}/api/app/apk/info`)).json();
    expect(info).toMatchObject({
      available: true,
      version: '9.1.0',
      filename: 'NEXUS-Android-v9.1.0.apk',
      size: fakeApkBytes.length,
      sha256: fakeApkSha,
    });
    const apkRes = await fetch(`${base}/api/app/apk`);
    expect(apkRes.status).toBe(200);
    expect(apkRes.headers.get('content-type')).toContain('android.package-archive');
    const bytes = Buffer.from(await apkRes.arrayBuffer());
    expect(bytes.equals(fakeApkBytes)).toBe(true);

    const legacy = await fetch(`${base}/api/download/android-apk`);
    expect(legacy.status).toBe(200);
    expect((await legacy.arrayBuffer()).byteLength).toBe(fakeApkBytes.length);
  });

  it('缺少前端构建产物时 bundle 接口返回 503', async () => {
    const emptyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-updater-503-'));
    let emptySrv = null;
    try {
      emptySrv = await startServer({
        port: 0,
        host: '127.0.0.1',
        rootDir: emptyRoot,
        version: '1.0.0',
        dbPath: path.join(emptyRoot, 'test.db'),
        discovery: false,
      });
      const res = await fetch(`http://127.0.0.1:${emptySrv.port}/api/app/bundle`);
      expect(res.status).toBe(503);
      const apkInfo = await (await fetch(`http://127.0.0.1:${emptySrv.port}/api/app/apk/info`)).json();
      expect(apkInfo.available).toBe(false);
      const apkRes = await fetch(`http://127.0.0.1:${emptySrv.port}/api/app/apk`);
      expect(apkRes.status).toBe(404);
    } finally {
      try { await emptySrv?.close(); } catch { /* ignore */ }
      try { fs.rmSync(emptyRoot, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  }, 30000);
});
