'use strict';

const path = require('node:path');
const net = require('node:net');

function getServerPaths(baseDir) {
  return {
    serverEntry: path.join(baseDir, 'server', 'index.js'),
    icon192: path.join(baseDir, 'public', 'icons', 'icon-192.png'),
    icon512: path.join(baseDir, 'public', 'icons', 'icon-512.png'),
  };
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = addr && typeof addr === 'object' ? addr.port : 0;
      srv.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHealth(url, opts = {}) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    throw new Error('无效的后端服务地址');
  }
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const timeoutMs = opts.timeoutMs ?? 20000;
  const intervalMs = opts.intervalMs ?? 250;
  const healthUrl = url.replace(/\/+$/, '') + '/api/health';
  const deadline = Date.now() + timeoutMs;

  while (Date.now() <= deadline) {
    try {
      const res = await fetchImpl(healthUrl);
      if (res && res.ok) {
        const data = await res.json();
        if (data && data.ok) return true;
      }
    } catch {
      // 后端尚未就绪，继续轮询
    }
    if (Date.now() + intervalMs > deadline) break;
    await sleep(intervalMs);
  }
  throw new Error('后端服务启动超时');
}

function sanitizeNotifyText(content, maxLen = 100) {
  const clean = String(content ?? '')
    .replace(/[#*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length > maxLen) return clean.slice(0, maxLen) + '…';
  return clean;
}

function buildNotificationPayload(msg, opts = {}) {
  if (!msg) return null;
  if (opts.windowFocused === true) return null;
  if (msg.kind === 'system' || msg.kind === 'task_event' || msg.metadata?.streaming) return null;
  if (typeof msg.content !== 'string' || !msg.content.trim()) return null;

  const rawName = msg.author?.name || '群成员';
  const authorName = String(rawName).slice(0, 20);
  const title = msg.content.includes('@')
    ? `${authorName} 在群里提到了你`
    : `${authorName || 'NEXUS 群聊'} 发来新消息`;
  const body = sanitizeNotifyText(msg.content, 90);
  if (!body) return null;
  return { title, body };
}

function isPortableEnv(env = process.env) {
  return !!(env && (env.PORTABLE_EXECUTABLE_DIR || env.PORTABLE_EXECUTABLE_FILE));
}

function getUpdateDelayMs(env = process.env) {
  const raw = Number(env && env.NEXUS_UPDATE_DELAY);
  return Number.isFinite(raw) && raw >= 0 ? raw : 8000;
}

function canUseAutoUpdater(opts = {}) {
  return !!(opts.isPackaged && !opts.isSmoke && !isPortableEnv(opts.env || process.env));
}

module.exports = {
  getServerPaths,
  findFreePort,
  waitForHealth,
  sanitizeNotifyText,
  buildNotificationPayload,
  isPortableEnv,
  getUpdateDelayMs,
  canUseAutoUpdater,
};
