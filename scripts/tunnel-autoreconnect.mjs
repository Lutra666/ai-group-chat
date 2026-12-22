import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// 断线自动重连的 localhost.run SSH 公网隧道守护器：
// 1. ssh 断开后 3 秒自动重连；2. 每拿到新的公网 .lhr.life 域名自动向 NEXUS 群发消息通知（带对应公网地址的自举链接）。

export function extractPublicUrl(text) {
  const m = String(text || '').match(/https:\/\/[a-z0-9.]+\.lhr\.life/i);
  return m ? m[0] : null;
}

export async function getPosterToken(base, sessionFile) {
  try {
    if (sessionFile && fs.existsSync(sessionFile)) {
      const s = JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
      if (s.token) {
        const me = await fetch(`${base}/api/agent/me`, {
          headers: { Authorization: `Bearer ${s.token}` },
          signal: AbortSignal.timeout(4000),
        });
        if (me.ok) return { token: s.token, name: 'Qoder主控' };
      }
    }
  } catch {}
  return null;
}

export async function runSupervisor(opts = {}) {
  const base = opts.base || process.env.NEXUS_BASE || 'http://127.0.0.1:8787';
  const targetPort = Number(opts.port || process.env.NEXUS_PORT || 8787);
  const sessionFile = opts.sessionFile || path.join(os.tmpdir(), 'nexus-self-bridge-session.json');
  const logFn = opts.log || ((s) => console.log(s));
  const poster = await getPosterToken(base, sessionFile);

  let stopped = false;
  let currentChild = null;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function announce(url) {
    logFn(`[tunnel] NEW_PUBLIC_URL=${url}`);
    if (!poster) return;
    try {
      const msg = [
        `公网隧道已自动重连上线（后台守护器自动播报）：`,
        `公网地址：${url}`,
        `邀请码：NX-888888`,
        `Muse 网页入群：${url}/join/NX-888888`,
        `Muse AI 自举指南：${url}/api/invite/NX-888888/skill.md`,
      ].join('\n');
      await fetch(`${base}/api/agent/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${poster.token}` },
        body: JSON.stringify({ content: msg }),
        signal: AbortSignal.timeout(6000),
      });
      logFn('[tunnel] ANNOUNCED_TO_GROUP=ok');
    } catch (e) {
      logFn(`[tunnel] announce failed: ${e.message}`);
    }
  }

  const onSignal = () => {
    stopped = true;
    try { currentChild?.kill('SIGKILL'); } catch {}
    process.exit(0);
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);

  while (!stopped) {
    await new Promise((resolve) => {
      let settled = false;
      const done = () => { if (!settled) { settled = true; resolve(); } };
      const logFile = path.join(os.tmpdir(), 'nexus-ssh-current.log');
      let fd;
      try { fd = fs.openSync(logFile, 'w'); } catch { fd = 'pipe'; }
      const child = spawn('ssh.exe', [
        '-o', 'StrictHostKeyChecking=no',
        '-o', 'UserKnownHostsFile=/dev/null',
        '-o', 'ServerAliveInterval=20',
        '-o', 'ServerAliveCountMax=3',
        '-o', 'ConnectTimeout=15',
        '-o', 'ExitOnForwardFailure=yes',
        '-R', `80:127.0.0.1:${targetPort}`,
        'nokey@localhost.run',
      ], {
        stdio: ['ignore', fd, fd],
        windowsHide: true,
        shell: false,
      });
      if (typeof fd === 'number') try { fs.closeSync(fd); } catch {}

      currentChild = child;
      let announcedThisSession = false;
      const timer = setInterval(() => {
        if (announcedThisSession) return;
        try {
          const txt = fs.readFileSync(logFile, 'utf8');
          const url = extractPublicUrl(txt);
          if (url) {
            announcedThisSession = true;
            void announce(url);
          }
        } catch {}
      }, 800);

      child.on('error', (e) => { clearInterval(timer); logFn(`[tunnel] ssh error: ${e.message}`); done(); });
      child.on('exit', (code) => { clearInterval(timer); logFn(`[tunnel] ssh exited code=${code}, retry in 3s`); done(); });
    });
    if (!stopped) await sleep(3000);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  runSupervisor().catch((e) => { console.error(e); process.exit(1); });
}
