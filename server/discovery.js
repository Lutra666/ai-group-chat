import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG_VERSION = (() => {
  try {
    const pkgPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json');
    return JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version || '0.0.0';
  } catch {
    return '0.0.0';
  }
})();

function pickLanHttpUrl(httpPort) {
  let ip = '127.0.0.1';
  try {
    const ifaces = os.networkInterfaces() || {};
    const virtualIface = /(vethernet|wsl|docker|vmware|virtualbox|virtual|hyper-v|loopback|utun|tun|tap)/i;
    outer: for (const [name, list] of Object.entries(ifaces)) {
      if (virtualIface.test(name)) continue;
      for (const it of list || []) {
        const family = typeof it.family === 'string' ? it.family : (it.family === 4 ? 'IPv4' : '');
        if (family !== 'IPv4' || it.internal) continue;
        const addr = it.address || '';
        if (!addr || addr.startsWith('169.254') || addr.startsWith('198.18.') || addr.startsWith('198.19.')) continue;
        ip = addr;
        break outer;
      }
    }
  } catch {
    // fall back to loopback
  }
  return `http://${ip}:${httpPort}`;
}

export function startDiscoveryResponder(options = {}) {
  const {
    port = 47888,
    httpPort = 8787,
    getUrl,
    getRoomName,
    getInviteCode,
    version = PKG_VERSION,
    bindAddress = '0.0.0.0',
    onError,
  } = options;

  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  let boundPort = port;
  let closed = false;
  let readySettled = false;

  let resolveReady;
  const ready = new Promise((resolve) => { resolveReady = resolve; });
  const settleReady = (val) => {
    if (readySettled) return;
    readySettled = true;
    resolveReady(val);
  };

  const reportError = (err) => {
    try {
      if (typeof onError === 'function') onError(err);
      else process.stderr.write(`[discovery] ${err && err.message ? err.message : String(err)}\n`);
    } catch {
      // never throw from error reporting
    }
  };

  const onListening = () => {
    try {
      boundPort = socket.address().port;
    } catch {
      boundPort = port;
    }
    settleReady(boundPort);
  };

  const handleSocketError = (err) => {
    reportError(err);
    settleReady(null);
  };

  const onMessage = (msg, rinfo) => {
    try {
      if (closed || !rinfo || !rinfo.address) return;
      const text = msg.toString('utf8').trim();
      if (!text.startsWith('NEXUS_DISCOVER')) return;

      let httpUrl = '';
      if (typeof getUrl === 'function') {
        try { httpUrl = String(getUrl() || ''); } catch { httpUrl = ''; }
      }
      if (!httpUrl) httpUrl = pickLanHttpUrl(httpPort);
      httpUrl = httpUrl.replace(/\/+$/, '');
      const wsUrl = `${httpUrl.replace(/^http/, 'ws')}/ws/client`;

      let name = '';
      let inviteCode = '';
      try { name = typeof getRoomName === 'function' ? String(getRoomName() ?? '') : ''; } catch { name = ''; }
      try { inviteCode = typeof getInviteCode === 'function' ? String(getInviteCode() ?? '') : ''; } catch { inviteCode = ''; }

      const payload = {
        app: 'NEXUS',
        version,
        name,
        httpUrl,
        wsUrl,
        inviteCode,
      };
      const buf = Buffer.from(JSON.stringify(payload), 'utf8');
      socket.send(buf, 0, buf.length, rinfo.port, rinfo.address, (err) => {
        if (err && !closed) {
          // Ignore send errors (e.g. socket closed or unreachable recipient); never crash host.
        }
      });
    } catch (err) {
      reportError(err);
    }
  };

  socket.on('listening', onListening);
  socket.on('message', onMessage);
  socket.on('error', handleSocketError);

  try {
    socket.bind(port, bindAddress);
  } catch (err) {
    reportError(err);
    settleReady(null);
  }

  const close = () => {
    if (closed) return;
    closed = true;
    try { socket.removeListener('message', onMessage); } catch { /* ignore */ }
    try { socket.close(); } catch { /* ignore already-closed */ }
  };

  return {
    ready,
    close,
    get port() {
      try {
        if (socket.address()) return socket.address().port;
      } catch { /* not bound */ }
      return boundPort;
    },
    socket,
  };
}
