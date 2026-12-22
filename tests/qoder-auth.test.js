import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn as realSpawn } from 'node:child_process';
import { createQoderAuthManager } from '../server/qoderAuth.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-qoder-auth-'));
const managers = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(cond, timeoutMs = 4000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (cond()) return true;
    await sleep(40);
  }
  return cond();
}

function trackManager(opts) {
  const m = createQoderAuthManager(opts);
  managers.push(m);
  return m;
}

afterAll(async () => {
  for (const m of managers) { try { m.dispose(); } catch {} }
  await sleep(200);
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
});

describe('QoderAuthManager（事件驱动假脚本，无固定 sleep 竞态）', () => {
  it('解析完整授权 URL、防重复 spawn，并在收到退出信号后进入 success', async () => {
    const fakeScript = path.join(tmpDir, 'fake-login-ok.cjs');
    const flagFile = path.join(tmpDir, `exit-flag-${Date.now()}.flag`);
    fs.writeFileSync(fakeScript, [
      'const fs = require("node:fs");',
      'console.log("Please open the following URL in your browser to sign in:");',
      'console.log("  https://qoder.cn/device/selectAccounts?challenge=abc123&machine_id=test");',
      'console.log("Waiting for browser authorization...");',
      'const t = setInterval(() => { if (process.env.EXIT_FLAG && fs.existsSync(process.env.EXIT_FLAG)) { clearInterval(t); process.exit(0); } }, 40);',
    ].join('\n'));

    let spawnCount = 0;
    const m = trackManager({
      resolveScript: () => fakeScript,
      timeoutMs: 10000,
      spawnImpl: (cmd, args, opts) => {
        spawnCount += 1;
        return realSpawn(cmd, args, { ...opts, env: { ...opts.env, EXIT_FLAG: flagFile } });
      },
    });

    const s0 = m.startLogin();
    expect(s0.status).toBe('waiting');
    expect(s0).not.toHaveProperty('pid');

    const urlReady = await waitFor(() => !!m.getStatus().authUrl, 5000);
    expect(urlReady).toBe(true);
    const s1 = m.getStatus();
    expect(s1.status).toBe('waiting');
    expect(s1.authUrl).toContain('https://qoder.cn/device/selectAccounts?challenge=abc123');
    expect(s1.authUrl).toContain('machine_id=test');

    const s2 = m.startLogin();
    expect(s2.startedAt).toBe(s0.startedAt);
    expect(spawnCount).toBe(1);

    fs.writeFileSync(flagFile, '1');
    const ok = await waitFor(() => m.getStatus().status === 'success', 4000);
    expect(ok).toBe(true);
    expect(m.getStatus().message).toContain('授权成功');
  });

  it('cancel() 终止挂起子进程并进入 cancelled，dispose 安全清理', async () => {
    const fakeScript = path.join(tmpDir, 'fake-login-hang.cjs');
    fs.writeFileSync(fakeScript, [
      'console.log("https://qoder.cn/device/selectAccounts?challenge=hang999");',
      'setInterval(() => {}, 1000);',
    ].join('\n'));

    const m = trackManager({ resolveScript: () => fakeScript, timeoutMs: 10000 });
    m.startLogin();
    const urlReady = await waitFor(() => !!m.getStatus().authUrl, 4000);
    expect(urlReady).toBe(true);
    expect(m.getStatus().status).toBe('waiting');

    const cancelled = m.cancel();
    expect(cancelled.status).toBe('cancelled');
    const stopped = await waitFor(() => {
      try { return !m.getStatus() || m.getStatus().status === 'cancelled'; } catch { return true; }
    }, 2000);
    expect(stopped).toBe(true);
    m.dispose();
    m.dispose();
    await sleep(150);
    expect(m.getStatus().status).toBe('cancelled');
  });

  it('失败退出时 message 脱敏 URL 与敏感 token，且找不到脚本时返回明确错误', async () => {
    const fakeScript = path.join(tmpDir, 'fake-login-fail.cjs');
    fs.writeFileSync(fakeScript, [
      'console.error("Error connecting https://qoder.cn/device?secretToken=abcdef");',
      'setTimeout(() => process.exit(2), 30);',
    ].join('\n'));

    const m = trackManager({ resolveScript: () => fakeScript, timeoutMs: 5000 });
    m.startLogin();
    const failed = await waitFor(() => m.getStatus().status === 'error', 4000);
    expect(failed).toBe(true);
    expect(m.getStatus().message).not.toContain('abcdef');
    expect(m.getStatus().message).not.toContain('secretToken');

    const missing = trackManager({ resolveScript: () => null });
    const st = missing.startLogin();
    expect(st.status).toBe('error');
    expect(st.message.length).toBeGreaterThan(5);
    missing.dispose();
  });
});
