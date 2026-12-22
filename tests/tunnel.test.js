import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const scriptPath = path.join(rootDir, 'scripts', 'start-public-tunnel.mjs');

// 纯函数测试：直接 import，不应触发子进程/下载或挂起
const mod = await import('../scripts/start-public-tunnel.mjs');
const { parseTunnelUrl, cloudflaredBinaryName, findCloudflared, ensureCloudflared } = mod;

describe('scripts/start-public-tunnel.mjs 纯函数', () => {
  it('能从典型 cloudflared stderr 日志解析出公网 https URL', () => {
    const stderrLog = [
      '2026-12-23T00:50:01Z INF Thank you for trying Cloudflare Tunnel. Doing so, makes our product better.',
      '2026-12-23T00:50:03Z INF Requesting new quick Tunnel on trycloudflare.com...',
      '2026-12-23T00:50:05Z INF +--------------------------------------------------------------------------------------------+',
      '2026-12-23T00:50:05Z INF |  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |',
      '2026-12-23T00:50:05Z INF |  https://abc-def-123.trycloudflare.com                                                       |',
      '2026-12-23T00:50:05Z INF +--------------------------------------------------------------------------------------------+',
    ].join('\n');
    expect(parseTunnelUrl(stderrLog)).toBe('https://abc-def-123.trycloudflare.com');
  });

  it('无 URL 或非字符串输入时返回 null', () => {
    expect(parseTunnelUrl('2026-12-23T00:50:01Z INF Starting tunnel...')).toBeNull();
    expect(parseTunnelUrl('')).toBeNull();
    expect(parseTunnelUrl(null)).toBeNull();
    expect(parseTunnelUrl(undefined)).toBeNull();
  });

  it('导出正确的二进制名与函数签名，import 本身无副作用', () => {
    const expectedName = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
    expect(cloudflaredBinaryName()).toBe(expectedName);
    expect(typeof findCloudflared).toBe('function');
    expect(typeof ensureCloudflared).toBe('function');
    // 注意：测试绝不调用 ensureCloudflared() 的真实网络下载逻辑
  });

  it('脚本语法检查 node --check 通过', () => {
    execFileSync(process.execPath, ['--check', scriptPath], { stdio: 'pipe' });
  });

  it('执行 --help 在 10 秒内以退出码 0 退出且输出中文说明', () => {
    const res = spawnSync(process.execPath, [scriptPath, '--help'], {
      encoding: 'utf8',
      timeout: 10_000,
      shell: false,
    });
    expect(res.error).toBeUndefined();
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('隧道');
    expect(res.stdout).toContain('--port');
    expect(res.stdout).toContain('--bin');
  });
});

describe('deploy/ 云服务器部署文件', () => {
  const deployDir = path.join(rootDir, 'deploy');

  it('Dockerfile 存在非空且包含 node:24-slim 与 8787', () => {
    const file = path.join(deployDir, 'Dockerfile');
    expect(fs.existsSync(file)).toBe(true);
    const content = fs.readFileSync(file, 'utf8');
    expect(content.trim().length).toBeGreaterThan(0);
    expect(content).toContain('node:24-slim');
    expect(content).toContain('8787');
    expect(content).toContain('server/index.js');
  });

  it('docker-compose.yml 存在非空且声明 nexus-data 与项目根 context', () => {
    const file = path.join(deployDir, 'docker-compose.yml');
    expect(fs.existsSync(file)).toBe(true);
    const content = fs.readFileSync(file, 'utf8');
    expect(content.trim().length).toBeGreaterThan(0);
    expect(content).toContain('nexus-data');
    expect(content).toContain('context: ..');
    expect(content).toContain('deploy/Dockerfile');
  });

  it('nexus.service 存在非空且含 ExecStart 等 systemd 关键字段', () => {
    const file = path.join(deployDir, 'nexus.service');
    expect(fs.existsSync(file)).toBe(true);
    const content = fs.readFileSync(file, 'utf8');
    expect(content.trim().length).toBeGreaterThan(0);
    expect(content).toContain('[Unit]');
    expect(content).toContain('[Service]');
    expect(content).toContain('ExecStart');
    expect(content).toContain('WantedBy=multi-user.target');
  });

  it('docs/SERVER-DEPLOY.md 存在且包含四种模式说明', () => {
    const file = path.join(rootDir, 'docs', 'SERVER-DEPLOY.md');
    expect(fs.existsSync(file)).toBe(true);
    const content = fs.readFileSync(file, 'utf8');
    expect(content).toContain('到底需不需要服务器');
    expect(content).toContain('Tailscale');
    expect(content).toContain('trycloudflare.com');
    expect(content).toContain('systemctl enable --now nexus');
    expect(content).toContain('proxy_set_header Upgrade');
  });
});
