import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const electronExe = path.join(rootDir, 'node_modules', 'electron', 'dist', 'electron.exe');
const stamp = `${process.pid}-${Date.now()}`;
const dbPath = path.join(os.tmpdir(), `nexus-smoke-${stamp}.db`);
const userDataDir = path.join(os.tmpdir(), `nexus-electron-userdata-${stamp}`);

let output = '';
let finished = false;
let child = null;
let pollTimer = null;

function cleanupFiles() {
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.rmSync(dbPath + suffix, { force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
  }
  try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
}

function killTree() {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    try {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {}
  } else {
    try { child.kill('SIGKILL'); } catch {}
  }
}

function fail(reason) {
  if (finished) return;
  finished = true;
  clearInterval(pollTimer);
  clearTimeout(hardTimer);
  killTree();
  console.error(`Electron 冒烟测试失败：${reason}`);
  console.error(output.slice(-2000));
  cleanupFiles();
  process.exit(1);
}

const hardTimer = setTimeout(() => {
  fail('40 秒内未见 NEXUS_ELECTRON_SMOKE_OK');
}, 40000);

child = spawn(electronExe, ['.', '--no-sandbox'], {
  cwd: rootDir,
  env: {
    ...process.env,
    NEXUS_SMOKE: '1',
    NEXUS_SMOKE_DB: dbPath,
    NEXUS_SMOKE_USERDATA: userDataDir,
    ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});

const onData = (chunk) => {
  const text = chunk.toString();
  output += text;
  process.stdout.write(text);
  if (!finished && output.includes('NEXUS_ELECTRON_SMOKE_OK')) {
    console.log('\n[smoke-test] 已捕获 NEXUS_ELECTRON_SMOKE_OK，等待 Electron 自然退出...');
  }
};

child.stdout.on('data', onData);
child.stderr.on('data', onData);

let postOkTimer = null;
pollTimer = setInterval(() => {
  if (!finished && !postOkTimer && output.includes('NEXUS_ELECTRON_SMOKE_OK')) {
    postOkTimer = setTimeout(() => {
      fail('捕获冒烟成功标志后 8 秒内未退出');
    }, 8000);
  }
}, 100);

child.on('error', (err) => fail(err.message));

child.on('exit', (code) => {
  if (finished) return;
  finished = true;
  clearInterval(pollTimer);
  clearTimeout(hardTimer);
  if (postOkTimer) clearTimeout(postOkTimer);
  cleanupFiles();
  if (code === 0 && output.includes('NEXUS_ELECTRON_SMOKE_OK')) {
    console.log('[smoke-test] Electron 冒烟测试通过（退出码 0）');
    process.exit(0);
  } else {
    console.error(`Electron 冒烟测试异常退出，code=${code}`);
    console.error(output.slice(-2000));
    process.exit(1);
  }
});
