import { spawn as defaultSpawn } from 'node:child_process';
import { resolveQoderScript } from './adapters/qoder.js';

const URL_DEVICE_RE = /https:\/\/[^\s"']+\/device\/[^\s"']+/;
const URL_FALLBACK_RE = /https:\/\/qoder\.cn\/[^\s"']+/;
const ANSI_RE = /\[[0-9;]*m/g;

function sanitizeLine(line) {
  return String(line || '')
    .replace(ANSI_RE, '')
    .replace(/https?:\/\/[^\s"'<>]+/g, '<授权链接>')
    .trim()
    .slice(0, 120);
}

function extractAuthUrl(text) {
  const clean = String(text || '').replace(/&amp;/g, '&');
  const m = clean.match(URL_DEVICE_RE) || clean.match(URL_FALLBACK_RE);
  return m ? m[0] : null;
}

export function createQoderAuthManager(options = {}) {
  const spawnImpl = options.spawnImpl || defaultSpawn;
  const resolveScript = options.resolveScript || (() => resolveQoderScript());
  const timeoutMs = options.timeoutMs || 300000;
  const onFinished = options.onFinished;

  const state = {
    status: 'idle', // idle | waiting | success | error | cancelled
    authUrl: null,
    message: '',
    startedAt: null,
  };

  let child = null;
  let timer = null;
  let logs = [];

  const clearTimer = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const pushLog = (line) => {
    const clean = String(line).replace(ANSI_RE, '').trim();
    if (!clean) return;
    logs.push(clean);
    if (logs.length > 20) logs = logs.slice(-20);
  };

  const notifyFinished = () => {
    try { onFinished?.({ ...state }); } catch {}
  };

  function getStatus() {
    return { ...state };
  }

  function startLogin(opts = {}) {
    if (state.status === 'waiting' && child) {
      return getStatus();
    }

    clearTimer();
    logs = [];

    let script = null;
    try { script = opts.scriptPath || resolveScript(); } catch { script = null; }
    if (!script) {
      Object.assign(state, {
        status: 'error',
        authUrl: null,
        message: '未找到 Qoder CN CLI 脚本，请先在「本机 CLI」确认已安装',
        startedAt: new Date().toISOString(),
      });
      return getStatus();
    }

    Object.assign(state, {
      status: 'waiting',
      authUrl: null,
      message: '',
      startedAt: new Date().toISOString(),
    });

    const proc = spawnImpl(process.execPath, [script, 'login'], {
      cwd: opts.cwd || process.cwd(),
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child = proc;

    timer = setTimeout(() => {
      if (state.status === 'waiting' && child === proc) {
        cancel('授权超时，请重试');
      }
    }, timeoutMs);
    timer.unref?.();

    const buffers = { stdout: '', stderr: '' };
    const consume = (stream, chunk, flush = false) => {
      buffers[stream] += String(chunk || '');
      const parts = buffers[stream].split(/\r?\n/);
      buffers[stream] = flush ? '' : parts.pop() || '';
      for (const line of parts) {
        pushLog(line);
        if (!state.authUrl) {
          const url = extractAuthUrl(line);
          if (url) state.authUrl = url;
        }
      }
      // 处理未带换行的输出/分块，及时识别 URL
      if (!state.authUrl && buffers[stream]) {
        const url = extractAuthUrl(buffers[stream]);
        if (url) state.authUrl = url;
      }
      if (flush && buffers[stream]) {
        pushLog(buffers[stream]);
      }
    };

    proc.stdout?.on('data', (d) => consume('stdout', d));
    proc.stderr?.on('data', (d) => consume('stderr', d));

    proc.on('error', (err) => {
      if (child !== proc) return;
      clearTimer();
      child = null;
      state.status = 'error';
      state.message = sanitizeLine('启动登录失败：' + (err?.message || err));
      notifyFinished();
    });

    proc.on('close', (code) => {
      if (child !== proc && state.status !== 'error') return;
      child = null;
      clearTimer();
      consume('stdout', '', true);
      consume('stderr', '', true);
      if (state.status === 'cancelled') {
        // 保持 cancelled 与取消原因
      } else if (state.status === 'error') {
        // spawn 失败已设置 message
      } else if (code === 0) {
        state.status = 'success';
        state.message = 'Qoder CLI 授权成功，现在可以将 Qoder CN 作为智能体加入群聊了';
      } else {
        state.status = 'error';
        const last = [...logs].reverse().find((l) => l.trim());
        state.message = (last && sanitizeLine(last)) || `授权未完成（退出码 ${code}）`;
      }
      notifyFinished();
    });

    return getStatus();
  }

  function killChild(proc) {
    if (!proc) return;
    try {
      if (process.platform === 'win32' && proc.pid) {
        const tk = defaultSpawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        tk.on('error', () => {});
        tk.unref?.();
      }
    } catch {}
    try { proc.kill('SIGKILL'); } catch {}
  }

  function cancel(reason = '已取消登录授权') {
    clearTimer();
    const hadChild = !!child;
    const wasWaiting = state.status === 'waiting';
    if (hadChild) {
      const proc = child;
      state.status = 'cancelled';
      state.message = reason;
      killChild(proc);
    } else if (wasWaiting) {
      state.status = 'cancelled';
      state.message = reason;
    }
    return getStatus();
  }

  function dispose() {
    cancel('已取消登录授权');
    clearTimer();
    child = null;
  }

  return { startLogin, getStatus, cancel, dispose };
}
