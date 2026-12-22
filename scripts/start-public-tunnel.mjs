#!/usr/bin/env node
/**
 * NEXUS 免费公网临时隧道启动器（Cloudflare Quick Tunnel）
 * 零第三方依赖，仅使用 Node 22+ 内置模块与全局 fetch。
 *
 * 用法：
 *   node scripts/start-public-tunnel.mjs [--port 8787] [--bin /path/to/cloudflared]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const TUNNEL_URL_REGEX = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

/**
 * 从 cloudflared 输出日志中解析第一个公网 trycloudflare URL。
 * @param {string} text
 * @returns {string | null}
 */
export function parseTunnelUrl(text) {
  if (typeof text !== 'string' || !text) return null;
  const match = text.match(TUNNEL_URL_REGEX);
  return match ? match[0] : null;
}

/**
 * 当前平台默认的 cloudflared 可执行文件名。
 * @returns {string}
 */
export function cloudflaredBinaryName() {
  return process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
}

function cachedCloudflaredPath() {
  return path.join(os.homedir(), '.nexus-tools', 'bin', cloudflaredBinaryName());
}

/**
 * 查找可用的 cloudflared：先查 PATH（cloudflared --version），再查本地缓存目录。
 * @returns {string | null}
 */
export function findCloudflared() {
  try {
    const result = spawnSync('cloudflared', ['--version'], {
      shell: false,
      timeout: 5000,
      stdio: 'ignore',
      windowsHide: true,
    });
    if (result && result.status === 0) return 'cloudflared';
  } catch {
    // 忽略 PATH 查找异常，继续检查缓存目录
  }
  const cached = cachedCloudflaredPath();
  try {
    if (fs.existsSync(cached)) return cached;
  } catch {
    // ignore
  }
  return null;
}

/**
 * 确保本机存在 cloudflared；找不到时从官方 GitHub Releases 下载到 ~/.nexus-tools/bin/。
 * 注意：测试环境不应直接调用此函数的真实网络下载。
 * @returns {Promise<string>}
 */
export async function ensureCloudflared() {
  const existing = findCloudflared();
  if (existing) return existing;

  const platform = process.platform;
  if (platform === 'darwin') {
    throw new Error(
      'macOS 暂不自动下载 cloudflared，请任选其一安装后重试：\n' +
        '  1. brew install cloudflared\n' +
        '  2. 从官方 Releases 手动下载：https://github.com/cloudflare/cloudflared/releases/latest\n' +
        '安装后也可用 --bin /path/to/cloudflared 指定路径。'
    );
  }

  let url;
  if (platform === 'win32') {
    url = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe';
  } else if (platform === 'linux') {
    url = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64';
  } else {
    throw new Error(
      `不支持自动下载的平台 ${platform}，请手动安装 cloudflared：` +
        'https://github.com/cloudflare/cloudflared/releases/latest'
    );
  }

  const dest = cachedCloudflaredPath();
  const binDir = path.dirname(dest);
  const tmp = `${dest}.download`;
  fs.mkdirSync(binDir, { recursive: true });

  console.log(`未在 PATH 或缓存中找到 cloudflared，正在从 Cloudflare 官方下载：\n  ${url}`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
    });
    if (!response.ok) {
      throw new Error(`下载 cloudflared 失败：HTTP ${response.status} ${response.statusText}`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    fs.writeFileSync(tmp, buffer);
    if (platform !== 'win32') {
      fs.chmodSync(tmp, 0o755);
    }
    fs.renameSync(tmp, dest);
  } finally {
    clearTimeout(timer);
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // ignore cleanup error
    }
  }

  console.log(`cloudflared 已就绪：${dest}`);
  return dest;
}

function printHelp() {
  console.log(`
NEXUS 公网临时隧道启动器（基于 Cloudflare Quick Tunnel，免费、无需公网 IP）

用法：
  node scripts/start-public-tunnel.mjs [选项]

选项：
  --port <端口>   本地 NEXUS 服务端口，默认取环境变量 PORT 或 8787
  --bin <路径>    指定自定义 cloudflared 可执行文件路径（跳过自动查找/下载）
  -h, --help      显示本帮助说明并退出

前置条件：
  1. 本地 NEXUS 服务已在运行（例如执行 npm run server），端口与 --port 一致。
  2. 首次在 Windows / Linux x64 运行时若本机未安装 cloudflared，
     脚本会自动从 GitHub 官方 Releases 下载到 ~/.nexus-tools/bin/。
     也可提前手动安装（Windows：winget install cloudflare.cloudflared）。

说明：
  免费临时隧道的公网域名（https://xxx.trycloudflare.com）每次重启都会变化，
  适合临时联调；长期固定域名请使用 Cloudflare 命名隧道或云服务器部署。
`);
}

async function fetchInviteCode(port) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`http://localhost:${port}/api/bootstrap`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.room?.inviteCode || data?.network?.inviteCode || data?.inviteCode || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function printPublicBox(tunnelUrl, inviteCode) {
  const code = inviteCode || '<邀请码>';
  console.log('');
  console.log('┌──────────────────────────────────────────────────────────────────────────────┐');
  console.log('│  NEXUS 公网临时隧道已就绪！                                                   │');
  console.log('└──────────────────────────────────────────────────────────────────────────────┘');
  console.log(`公网访问地址：${tunnelUrl}`);
  console.log(`发给朋友的网页入群链接：${tunnelUrl}/join/${code}`);
  console.log('');
  console.log('提示：如果朋友要让自己的本机智能体加入这个公网群，在 NEXUS 界面「邀请 / 下载」');
  console.log(`把「中枢对外地址」改为上面的 ${tunnelUrl} 再下载接入器；`);
  console.log(`或直接调用 ${tunnelUrl}/api/invite/${code}/skill.md`);
  console.log('');
  console.log('提醒：免费临时隧道每次重启域名都会变，适合临时联调；');
  console.log('      长期固定域名可用 Cloudflare 命名隧道或云服务器（见 docs/SERVER-DEPLOY.md）。');
  console.log('');
}

export async function main(argv = process.argv.slice(2)) {
  let port = Number(process.env.PORT) || 8787;
  let customBin = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      printHelp();
      return;
    } else if (arg === '--port') {
      const value = Number(argv[++i]);
      if (!Number.isInteger(value) || value <= 0 || value > 65535) {
        console.error('错误：--port 必须是 1~65535 的整数');
        process.exitCode = 1;
        return;
      }
      port = value;
    } else if (arg.startsWith('--port=')) {
      const value = Number(arg.slice('--port='.length));
      if (!Number.isInteger(value) || value <= 0 || value > 65535) {
        console.error('错误：--port 必须是 1~65535 的整数');
        process.exitCode = 1;
        return;
      }
      port = value;
    } else if (arg === '--bin') {
      customBin = argv[++i];
      if (!customBin) {
        console.error('错误：--bin 需要指定 cloudflared 路径');
        process.exitCode = 1;
        return;
      }
    } else if (arg.startsWith('--bin=')) {
      customBin = arg.slice('--bin='.length);
    } else {
      console.error(`未知参数：${arg}（用 --help 查看帮助）`);
      process.exitCode = 1;
      return;
    }
  }

  const bin = customBin || (await ensureCloudflared());
  console.log(`正在启动隧道：${bin} tunnel --url http://localhost:${port} --no-autoupdate`);
  console.log(`请确认本地 NEXUS 服务已启动在 http://localhost:${port} ...`);

  const child = spawn(
    bin,
    ['tunnel', '--url', `http://localhost:${port}`, '--no-autoupdate'],
    { stdio: ['ignore', 'pipe', 'pipe'], shell: false, windowsHide: true }
  );

  let tunnelUrl = null;
  let buffer = '';

  const handleChunk = (chunk) => {
    const text = chunk.toString('utf8');
    if (!tunnelUrl) {
      buffer = (buffer + text).slice(-8192);
      const found = parseTunnelUrl(buffer);
      if (found) {
        tunnelUrl = found;
        fetchInviteCode(port)
          .then((inviteCode) => printPublicBox(tunnelUrl, inviteCode))
          .catch(() => printPublicBox(tunnelUrl, null));
      }
    }
  };

  child.stdout?.on('data', handleChunk);
  child.stderr?.on('data', handleChunk);

  const slowTimer = setTimeout(() => {
    if (!tunnelUrl) {
      console.error(
        '[提示] 已等待 15 秒仍未解析到公网 URL。请检查：网络能否访问 Cloudflare、是否需要代理、本地端口是否正确。进程会继续等待...'
      );
    }
  }, 15_000);
  slowTimer.unref?.();

  child.on('error', (err) => {
    clearTimeout(slowTimer);
    console.error(`启动 cloudflared 失败：${err.message}`);
    console.error('排查建议：确认 --bin 路径正确，或手动执行 winget install cloudflare.cloudflared 后重试。');
    process.exit(1);
  });

  child.on('exit', (code, signal) => {
    clearTimeout(slowTimer);
    console.error(`\ncloudflared 进程已退出（code=${code}, signal=${signal || 'none'}）。`);
    if (code !== 0 && signal === null) {
      console.error('排查建议：1) 检查本机网络/代理是否能连 Cloudflare；2) 确认本地 NEXUS 服务正在运行；');
      console.error('          3) 若提示版本过旧，可删除 ~/.nexus-tools/bin 下缓存后重新运行以拉取最新版。');
    }
    process.exit(code ?? 0);
  });

  const shutdown = (sig) => {
    console.log(`\n收到 ${sig}，正在关闭公网隧道...`);
    try {
      if (!child.killed) child.kill('SIGTERM');
    } catch {
      // ignore
    }
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

const isMain =
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  main().catch((err) => {
    console.error(`隧道启动失败：${err?.message || err}`);
    process.exit(1);
  });
}
