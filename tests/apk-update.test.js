import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkApkUpdate, clearPendingApk, downloadApkUpdate, getNativeShellVersion,
  installApkUpdate, isNativeApkUpdateSupported, loadPendingApk, pendingApkSizeMb,
} from '../src/lib/apkUpdate.ts';

function installFakeWindow({ version = '1.0.0', installResult = 'started', autoComplete = true } = {}) {
  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  const bridge = {
    getAppVersion: vi.fn(() => version),
    downloadApkUpdate: vi.fn((url, fileName, sha256) => {
      if (!autoComplete) return;
      setTimeout(() => {
        if (typeof window.__nexusApkUpdate === 'function') {
          window.__nexusApkUpdate(JSON.stringify({
            ok: true,
            path: `C:/cache/updates/${fileName}`,
            size: 49780,
            sha256: sha256 || 'x'.repeat(64),
          }));
        }
      }, 5);
    }),
    installApk: vi.fn(() => installResult),
  };
  globalThis.window = {
    AndroidBridge: bridge,
    localStorage,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    location: { origin: 'http://127.0.0.1:8787' },
  };
  return { bridge, store };
}

function apkInfoResponse(info) {
  return { ok: true, status: 200, json: async () => info };
}

afterEach(() => {
  delete globalThis.window;
  vi.restoreAllMocks();
});

describe('apkUpdate（安卓 App 应用内自更新）', () => {
  it('无 AndroidBridge 时判为不支持', async () => {
    delete globalThis.window;
    expect(isNativeApkUpdateSupported()).toBe(false);
    const r = await checkApkUpdate();
    expect(r.status).toBe('unsupported');
  });

  it('读取原生壳版本并检测到主机新版 APK', async () => {
    installFakeWindow({ version: '1.0.0' });
    expect(getNativeShellVersion()).toBe('1.0.0');
    vi.stubGlobal('fetch', vi.fn(async () => apkInfoResponse({
      available: true,
      version: '1.1.0',
      size: 49780,
      sha256: 'a'.repeat(64),
      filename: 'NEXUS-Android-v1.1.0.apk',
    })));
    const r = await checkApkUpdate();
    expect(r.status).toBe('available');
    expect(r.version).toBe('1.1.0');
    expect(r.shellVersion).toBe('1.0.0');
    expect(r.filename).toBe('NEXUS-Android-v1.1.0.apk');
    expect(pendingApkSizeMb(r.size)).toBe('0.05 MB');
  });

  it('主机版本不高于壳版本时判定已是最新并清理过期待安装记录', async () => {
    const { store } = installFakeWindow({ version: '1.1.0' });
    store.set('nexus_apk_pending_v1', JSON.stringify({ version: '1.0.0', path: '/old.apk', downloadedAt: 1 }));
    vi.stubGlobal('fetch', vi.fn(async () => apkInfoResponse({
      available: true, version: '1.1.0', filename: 'NEXUS-Android-v1.1.0.apk',
    })));
    const r = await checkApkUpdate();
    expect(r.status).toBe('up-to-date');
    expect(loadPendingApk()).toBeNull();
  });

  it('主机未内置 APK 时返回 unavailable', async () => {
    installFakeWindow({ version: '1.1.0' });
    vi.stubGlobal('fetch', vi.fn(async () => apkInfoResponse({ available: false })));
    const r = await checkApkUpdate();
    expect(r.status).toBe('unavailable');
  });

  it('下载回调成功保存 pending，安装返回 started', async () => {
    const { bridge } = installFakeWindow({ version: '1.0.0' });
    const dl = await downloadApkUpdate({
      version: '1.1.0',
      filename: 'NEXUS-Android-v1.1.0.apk',
      sha256: 'a'.repeat(64),
      url: 'http://127.0.0.1:8787/api/app/apk',
    });
    expect(dl.ok).toBe(true);
    expect(dl.pending?.version).toBe('1.1.0');
    expect(dl.pending?.path).toContain('NEXUS-Android-v1.1.0.apk');
    expect(bridge.downloadApkUpdate).toHaveBeenCalledWith(
      'http://127.0.0.1:8787/api/app/apk',
      'NEXUS-Android-v1.1.0.apk',
      'a'.repeat(64),
    );
    expect(loadPendingApk()?.version).toBe('1.1.0');

    const inst = installApkUpdate(dl.pending);
    expect(inst).toEqual({ ok: true, needPermission: false });
    expect(bridge.installApk).toHaveBeenCalledWith(dl.pending.path);
    clearPendingApk();
    expect(loadPendingApk()).toBeNull();
  });

  it('安装需要未知来源权限时返回 needPermission，文件缺失时清理 pending', () => {
    installFakeWindow({ version: '1.0.0', installResult: 'need_permission' });
    const pending = { version: '1.1.0', path: 'C:/cache/updates/NEXUS-Android-v1.1.0.apk', downloadedAt: 1 };
    expect(installApkUpdate(pending)).toEqual({ ok: true, needPermission: true });

    installFakeWindow({ installResult: 'missing:安装包不存在' });
    const r = installApkUpdate(pending);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('失效');
    expect(loadPendingApk()).toBeNull();
  });
});
