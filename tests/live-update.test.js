import { describe, expect, it, vi } from 'vitest';
import {
  checkInterfaceUpdate, compareVersions, takeUpdateNotice,
} from '../src/lib/liveUpdate.ts';

function makeStorage() {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

function manifestResponse(version = '3.3.0', bundleId = '3.3.0-abcdef0123') {
  return {
    ok: true,
    status: 200,
    json: async () => ({ version, bundleId, checksum: 'a'.repeat(64), size: 1234, minShell: '1.0.0' }),
  };
}

describe('compareVersions', () => {
  it('按数字段比较版本号并忽略 v 前缀', () => {
    expect(compareVersions('1.1.0', '1.0.0')).toBe(1);
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.0.0', '1.0.1')).toBe(-1);
    expect(compareVersions('1.2', '1.2.0')).toBe(0);
    expect(compareVersions('1.10.0', '1.9.9')).toBe(1);
  });
});

describe('checkInterfaceUpdate（主机前端热更新）', () => {
  it('首次检查记录基线 bundleId，不刷新页面', async () => {
    const storage = makeStorage();
    const session = makeStorage();
    const reload = vi.fn();
    const fetchFn = vi.fn(async () => manifestResponse());
    const r = await checkInterfaceUpdate({ env: { fetchFn, storage, session, reload } });
    expect(r.status).toBe('up-to-date');
    expect(r.version).toBe('3.3.0');
    expect(storage.map.get('nexus_live_bundle_v1')).toBe('3.3.0-abcdef0123');
    expect(reload).not.toHaveBeenCalled();
  });

  it('bundleId 相同则不刷新', async () => {
    const storage = makeStorage();
    storage.setItem('nexus_live_bundle_v1', '3.3.0-abcdef0123');
    const session = makeStorage();
    const reload = vi.fn();
    const r = await checkInterfaceUpdate({
      env: { fetchFn: async () => manifestResponse(), storage, session, reload },
    });
    expect(r.status).toBe('up-to-date');
    expect(reload).not.toHaveBeenCalled();
  });

  it('bundleId 变化时更新记录、写入提示并刷新页面', async () => {
    const storage = makeStorage();
    storage.setItem('nexus_live_bundle_v1', '3.2.0-old');
    const session = makeStorage();
    const reload = vi.fn();
    const r = await checkInterfaceUpdate({
      env: { fetchFn: async () => manifestResponse('3.3.0', '3.3.0-newbundle'), storage, session, reload },
    });
    expect(r.status).toBe('updated');
    expect(r.version).toBe('3.3.0');
    expect(storage.map.get('nexus_live_bundle_v1')).toBe('3.3.0-newbundle');
    expect(storage.map.get('nexus_live_notice_v1')).toBe('3.3.0');
    expect(session.map.get('nexus_live_reload_guard_v1')).toBe('3.3.0-newbundle');
    expect(reload).toHaveBeenCalledTimes(1);

    const notice = takeUpdateNotice({ storage });
    expect(notice).toBe('3.3.0');
    expect(takeUpdateNotice({ storage })).toBeNull();
  });

  it('刷新守卫阻止同一 bundle 循环刷新', async () => {
    const storage = makeStorage();
    storage.setItem('nexus_live_bundle_v1', '3.2.0-old');
    const session = makeStorage();
    session.setItem('nexus_live_reload_guard_v1', '3.3.0-newbundle');
    const reload = vi.fn();
    const r = await checkInterfaceUpdate({
      env: { fetchFn: async () => manifestResponse('3.3.0', '3.3.0-newbundle'), storage, session, reload },
    });
    expect(r.status).toBe('up-to-date');
    expect(reload).not.toHaveBeenCalled();
  });

  it('接口异常时返回 error 状态且不刷新', async () => {
    const storage = makeStorage();
    const session = makeStorage();
    const reload = vi.fn();
    const r = await checkInterfaceUpdate({
      env: {
        fetchFn: async () => ({ ok: false, status: 503, json: async () => ({}) }),
        storage, session, reload,
      },
    });
    expect(r.status).toBe('error');
    expect(r.message).toContain('503');
    expect(reload).not.toHaveBeenCalled();
  });

  it('返回内容缺少 bundleId 时判定无效', async () => {
    const storage = makeStorage();
    const session = makeStorage();
    const r = await checkInterfaceUpdate({
      env: {
        fetchFn: async () => ({ ok: true, status: 200, json: async () => ({ version: '3.3.0' }) }),
        storage, session, reload: vi.fn(),
      },
    });
    expect(r.status).toBe('error');
    expect(r.message).toContain('无效');
  });
});
