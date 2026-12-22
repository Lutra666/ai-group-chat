import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function parseCmdShim(cmdPath) {
  try {
    const text = fs.readFileSync(cmdPath, 'utf8');
    const dir = path.dirname(cmdPath);
    const matches = [...text.matchAll(/"%dp0%([^"]+)"/gi)]
      .map((m) => path.resolve(dir, '.' + m[1].replace(/\//g, '\\')))
      .filter((p) => !/node\.exe$/i.test(p));
    const target = matches[matches.length - 1];
    if (!target || !fs.existsSync(target)) return null;
    if (/\.(mjs|cjs|js)$/i.test(target)) return { file: process.execPath, prefix: [target] };
    if (/\.exe$/i.test(target)) return { file: target, prefix: [] };
  } catch {}
  return null;
}

export function resolveLaunch(command, args = []) {
  if (process.platform !== 'win32') return { file: command, args };
  const isPath = /[\\/]/.test(command) || /\.(exe|cmd|bat|mjs|js)$/i.test(command);
  if (isPath && fs.existsSync(command)) {
    if (/\.(mjs|cjs|js)$/i.test(command)) return { file: process.execPath, args: [command, ...args] };
    if (/\.cmd$/i.test(command) || /\.bat$/i.test(command)) {
      const shim = parseCmdShim(command);
      if (shim) return { file: shim.file, args: [...shim.prefix, ...args] };
    }
    return { file: command, args };
  }
  try {
    const out = spawnSync('where.exe', [command], { encoding: 'utf8', timeout: 4000 });
    const paths = (out.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const exe = paths.find((p) => /\.exe$/i.test(p));
    if (exe && !/WindowsApps/i.test(exe)) return { file: exe, args };
    const cmdFile = paths.find((p) => /\.cmd$/i.test(p));
    if (cmdFile) {
      const shim = parseCmdShim(cmdFile);
      if (shim) return { file: shim.file, args: [...shim.prefix, ...args] };
    }
    if (paths[0] && /\.exe$/i.test(paths[0])) return { file: paths[0], args };
  } catch {}
  return { file: command, args };
}

export function runCli({ command, args = [], cwd, timeoutMs = 180000, env, stdin, signal, onOutput, maxOutput = 65536 }) {
  return new Promise((resolve) => {
    const started = Date.now();
    const { file, args: finalArgs } = resolveLaunch(command, args);
    let child;
    try {
      child = spawn(file, finalArgs, {
        cwd: cwd && fs.existsSync(cwd) ? cwd : process.cwd(),
        shell: false,
        windowsHide: true,
        detached: process.platform !== 'win32',
        env: { ...process.env, ...env },
      });
    } catch (err) {
      resolve({ ok: false, text: '', raw: '', exitCode: -1, durationMs: Date.now() - started, error: err.message });
      return;
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    let fallbackTimer = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      signal?.removeEventListener('abort', onAbort);
      resolve({ ...result, durationMs: Date.now() - started });
    };
    const killTree = () => {
      if (!child?.pid) return;
      if (process.platform === 'win32') {
        try {
          const tk = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, shell: false });
          tk.on('error', () => {});
          tk.unref?.();
        } catch {}
        try { child.kill('SIGKILL'); } catch {}
      } else {
        try { process.kill(-child.pid, 'SIGKILL'); } catch {}
        try { child.kill('SIGKILL'); } catch {}
      }
    };
    const onAbort = () => {
      killTree();
      finish({ ok: false, text: stdout, raw: stdout + stderr, exitCode: -1, error: '已取消执行' });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killTree();
      fallbackTimer = setTimeout(() => {
        try { child.stdout?.destroy(); child.stderr?.destroy(); } catch {}
        finish({ ok: false, text: stdout, raw: stdout + stderr, exitCode: -1, error: `执行超时（>${Math.round(timeoutMs / 1000)}s）：子进程未正常关闭` });
      }, 1500);
    }, timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (d) => {
      const s = d.toString('utf8');
      if (stdout.length < maxOutput) stdout += s;
      onOutput?.(s, 'stdout');
    });
    child.stderr.on('data', (d) => {
      const s = d.toString('utf8');
      if (stderr.length < maxOutput) stderr += s;
      onOutput?.(s, 'stderr');
    });
    child.on('error', (err) => {
      finish({ ok: false, text: '', raw: stderr, exitCode: -1, error: `无法启动 ${command}：${err.message}` });
    });
    child.on('close', (code) => {
      if (timedOut) {
        finish({ ok: false, text: stdout, raw: stdout + stderr, exitCode: code ?? -1, error: `执行超时（>${Math.round(timeoutMs / 1000)}s）`, stderr });
      } else if (code === 0) {
        finish({ ok: true, text: stdout.trim(), raw: stdout, stderr, exitCode: 0 });
      } else {
        finish({ ok: false, text: stdout.trim(), raw: stdout, stderr, exitCode: code ?? -1, error: (stderr || stdout || `退出码 ${code}`).slice(-600) });
      }
    });
    if (stdin != null) {
      try { child.stdin.write(String(stdin)); } catch {}
    }
    try { child.stdin.end(); } catch {}
  });
}

export async function detectLocalAgents() {
  const targets = [
    { type: 'codex', label: 'Codex CLI', command: 'codex', args: ['--version'] },
    { type: 'claude', label: 'Claude Code', command: 'claude', args: ['--version'] },
    { type: 'openclaw', label: 'OpenClaw', command: 'openclaw', args: ['--version'] },
  ];
  return Promise.all(targets.map(async (t) => {
    const r = await runCli({ command: t.command, args: t.args, timeoutMs: 8000 });
    return {
      type: t.type, label: t.label, command: t.command,
      available: r.ok, version: r.ok ? r.text.split(/\r?\n/)[0].slice(0, 60) : (r.error || '未安装').slice(0, 80),
    };
  }));
}
