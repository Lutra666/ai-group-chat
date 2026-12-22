import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn as realSpawn } from 'node:child_process';
import { createQoderAuthManager } from '../server/qoderAuth.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-qoder-auth-'));
const managers = [];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(cond, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (cond()) return true;
    await sleep(50);
  }
  return cond();
}

function trackManager(opts) {
  const m = createQoderAuthManager(opts);
  managers.push(m);
  return m;
}

afterAll(async () => {
  for (const m of managers) {
    try { m.dispose(); } catch {}
  }
  await sleep(300);
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
});

describe('QoderAuthManager（全部使用临时假脚本，不触发真实登录）', () => {
  it('解析完整授权 URL、防重复 spawn，并最终授权成功', async () => {
    const fakeScript = path.join(tmpDir, 'fake-login-ok.cjs');
    fs.writeFileSync(fakeScript, [
      'console.log("Please open the following URL in your browser to sign in:");',
      'console.log("  https://qoder.cn/device/selectAccounts?challenge=abc123&machine_id=test");',
      'console.log("Waiting for browser authorization...");',
      'setTimeout(() => process.exit(0), 800);',
    ].join('\n'));

    let spawnCount = 0;
    const m = trackManager({
      resolveScript: () => fakeScript,
      timeoutMs: 5000,
      spawnImpl: (...args) => { spawnCount += 1; return realSpawn(...args); },
    });

    const s0 = m.startLogin();
    expect(s0.status).toBe('waiting');
    expect(s0).not.toHaveProperty('pid');

    await sleep(250);
    const s1 = m.getStatus();
    expect(s1.status).toBe('waiting');
    expect(s1.authUrl).toContain('https://qoder.cn/device/selectAccounts?challenge=abc123');
    expect(s1.authUrl).toContain('machine_id=test');

    // 重复点击不应重启子进程
    const s2 = m.startLogin();
    expect(s2.startedAt).toBe(s0.startedAt);
    expect(spawnCount).toBe(1);

    const ok = await waitFor(() => m.getStatus().status === 'success', 1500);
    expect(ok).toBe(true);
    expect(m.getStatus().message).toContain('授权成功');
  });

  it('cancel() 终止挂起子进程并进入 cancelled，dispose 安全清理', async () => {
    const fakeScript = path.join(tmpDir, 'fake-login-hang.cjs');
    fs.writeFileSync(fakeScript, [
      'console.log("https://qoder.cn/device/selectAccounts?challenge=hang999&x=1");',
      'setInterval(() => {}, 1000);',
    ].join('\n'));

    let spawned = null;
    let closed = false;
    const m = trackManager({
      resolveScript: () => fakeScript,
      timeoutMs: 10000,
      spawnImpl: (...args) => {
        spawned = realSpawn(...args);
        spawned.once('close', () => { closed = true; });
        return spawned;
      },
    });

    m.startLogin();
    const gotUrl = await waitFor(() => !!m.getStatus().authUrl, 3000);
    expect(gotUrl).toBe(true);

    const cancelled = m.cancel('用户主动取消');
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.message).toBe('用户主动取消');

    const exited = await waitFor(() => closed, 4000);
    expect(exited).toBe(true);
    await sleep(100);
    expect(m.getStatus().status).toBe('cancelled');

    // 幂等取消
    m.cancel();
    expect(m.getStatus().status).toBe('cancelled');
    m.dispose();
  });

  it('失败退出时 message 脱敏 URL 与敏感 token，且找不到脚本时返回明确错误', async () => {
    const fakeScript = path.join(tmpDir, 'fake-login-fail.cjs');
    fs.writeFileSync(fakeScript, [
      'console.error("Error connecting https://qoder.cn/device?secretToken=abcdef");',
      'process.exit(2);',
    ].join('\n'));

    const m = trackManager({ resolveScript: () => fakeScript, timeoutMs: 5000 });
    m.startLogin();
    const failed = await waitFor(() => m.getStatus().status === 'error', 3000);
    expect(failed).toBe(true);
    expect(m.getStatus().message).not.toContain('abcdef');
    expect(m.getStatus().message.length).toBeLessThanOrEqual(120);

    const missing = trackManager({ resolveScript: () => null, timeoutMs: 1000 });
    const st = missing.startLogin();
    expect(st.status).toBe('error');
    expect(st.message).toContain('未找到 Qoder CN CLI 脚本');
  });
});
