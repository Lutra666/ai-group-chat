import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const {
  getServerPaths,
  findFreePort,
  waitForHealth,
  sanitizeNotifyText,
  buildNotificationPayload,
  isPortableEnv,
  getUpdateDelayMs,
  canUseAutoUpdater,
} = require('../desktop/helpers.cjs');

describe('desktop helpers', () => {
  it('getServerPaths 拼接路径正确', () => {
    const p = getServerPaths(rootDir);
    expect(p.serverEntry).toBe(path.join(rootDir, 'server', 'index.js'));
    expect(p.icon192).toBe(path.join(rootDir, 'public', 'icons', 'icon-192.png'));
    expect(p.icon512).toBe(path.join(rootDir, 'public', 'icons', 'icon-512.png'));
  });

  it('findFreePort 返回 >1024 的可用端口', async () => {
    const port = await findFreePort();
    expect(typeof port).toBe('number');
    expect(port).toBeGreaterThan(1024);
  });

  it('sanitizeNotifyText 去除 Markdown 符号并截断', () => {
    expect(sanitizeNotifyText('# 标题\n**加粗**   正文')).toBe('标题 加粗 正文');
    const long = sanitizeNotifyText('a'.repeat(150), 100);
    expect(long.length).toBe(101);
    expect(long.endsWith('…')).toBe(true);
  });

  it('buildNotificationPayload 按规则过滤与生成标题正文', () => {
    const msg = { kind: 'text', content: '你好 @所有人', author: { name: '小智' } };
    expect(buildNotificationPayload(msg, { windowFocused: true })).toBeNull();
    expect(buildNotificationPayload({ ...msg, kind: 'system' }, { windowFocused: false })).toBeNull();
    expect(buildNotificationPayload({ ...msg, kind: 'task_event' }, {})).toBeNull();
    expect(buildNotificationPayload({ ...msg, metadata: { streaming: true } }, {})).toBeNull();
    expect(buildNotificationPayload({ ...msg, content: '   ' }, {})).toBeNull();

    const mention = buildNotificationPayload(msg, { windowFocused: false });
    expect(mention.title).toContain('提到了你');
    expect(mention.title).toBe('小智 在群里提到了你');

    const normal = buildNotificationPayload({ ...msg, content: '普通消息' }, {});
    expect(normal.title).toBe('小智 发来新消息');

    const longBody = buildNotificationPayload({ ...msg, content: '长'.repeat(120) }, {});
    expect(longBody.body.length).toBe(91);
  });

  it('waitForHealth 校验 URL 并支持注入 fetchImpl', async () => {
    await expect(waitForHealth('not-a-url')).rejects.toThrow();
    const okFetch = async () => ({ ok: true, json: async () => ({ ok: true }) });
    await expect(waitForHealth('http://127.0.0.1:1234', { fetchImpl: okFetch })).resolves.toBe(true);
    const badFetch = async () => { throw new Error('ECONNREFUSED'); };
    await expect(waitForHealth('http://127.0.0.1:1234', {
      fetchImpl: badFetch, timeoutMs: 300, intervalMs: 100,
    })).rejects.toThrow('后端服务启动超时');
  });

  it('自动更新环境判断：仅安装版启用，便携版/冒烟/开发模式跳过', () => {
    expect(isPortableEnv({ PORTABLE_EXECUTABLE_DIR: 'C:\\Temp\\nexus' })).toBe(true);
    expect(isPortableEnv({ PORTABLE_EXECUTABLE_FILE: 'C:\\nexus.exe' })).toBe(true);
    expect(isPortableEnv({})).toBe(false);
    expect(getUpdateDelayMs({ NEXUS_UPDATE_DELAY: '1234' })).toBe(1234);
    expect(getUpdateDelayMs({ NEXUS_UPDATE_DELAY: '0' })).toBe(0);
    expect(getUpdateDelayMs({ NEXUS_UPDATE_DELAY: 'bad' })).toBe(8000);
    expect(getUpdateDelayMs({})).toBe(8000);
    expect(canUseAutoUpdater({ isPackaged: true, isSmoke: false, env: {} })).toBe(true);
    expect(canUseAutoUpdater({ isPackaged: false, isSmoke: false, env: {} })).toBe(false);
    expect(canUseAutoUpdater({ isPackaged: true, isSmoke: true, env: {} })).toBe(false);
    expect(canUseAutoUpdater({ isPackaged: true, isSmoke: false, env: { PORTABLE_EXECUTABLE_DIR: 'C:\\x' } })).toBe(false);
  });
});

describe('electron 配置与语法', () => {
  it('electron-builder 配置正确', () => {
    const cfg = require('../desktop/electron-builder.config.cjs');
    expect(cfg.asar).toBe(false);
    expect(cfg.npmRebuild).toBe(false);
    expect(cfg.productName).toBe('NEXUS');
    expect(Array.isArray(cfg.win.target)).toBe(true);
    expect(cfg.win.target.some((t) => t.target === 'nsis')).toBe(true);
    expect(cfg.publish).toEqual([{ provider: 'github', owner: 'Lutra666', repo: 'ai-group-chat' }]);
    expect(cfg.files).toContain('android/dist/NEXUS-Android-*.apk');
    expect(cfg.files).toContain('android/dist/nexus-android.json');
  });

  it('main.cjs / preload.cjs / smoke-test.mjs 语法检查通过', () => {
    for (const rel of ['desktop/main.cjs', 'desktop/preload.cjs', 'desktop/smoke-test.mjs']) {
      const r = spawnSync(process.execPath, ['--check', path.join(rootDir, rel)], { encoding: 'utf8' });
      expect(r.status, `${rel} 语法错误: ${r.stderr}`).toBe(0);
    }
  });
});

describe('Electron 真实拉起冒烟测试', () => {
  it('内嵌后端 + 桌面窗口成功启动并自动清理退出', () => {
    const startedAt = Date.now();
    const r = spawnSync(process.execPath, [path.join(rootDir, 'desktop', 'smoke-test.mjs')], {
      cwd: rootDir,
      encoding: 'utf8',
      timeout: 55000,
      env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
    });
    const elapsedMs = Date.now() - startedAt;
    expect(r.status, `冒烟测试失败 (${elapsedMs}ms):\n${r.stdout}\n${r.stderr}`).toBe(0);
    expect(r.stdout).toContain('NEXUS_ELECTRON_SMOKE_OK');
  }, 60000);
});
