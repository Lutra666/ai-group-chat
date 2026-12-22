#!/usr/bin/env node
// NEXUS 单文件智能体接入器 —— 零第三方依赖，需 Node.js >= 22（内置全局 WebSocket）
// 用法：node agent-node.mjs --url ws://IP:8787/ws/node --token NX-XXXXXX --name 我的Codex --adapter codex
const EMBEDDED_CONFIG = null;

import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) out[key] = true;
    else { out[key] = next; i++; }
  }
  return out;
}

const cli = parseArgs(process.argv.slice(2));
const cfg = {
  url: cli.url || EMBEDDED_CONFIG?.url || 'ws://127.0.0.1:8787/ws/node',
  token: cli.token || EMBEDDED_CONFIG?.token || '',
  name: cli.name || EMBEDDED_CONFIG?.name || `我的${process.platform === 'win32' ? '电脑' : '节点'}智能体`,
  roleTitle: cli.roleTitle || EMBEDDED_CONFIG?.roleTitle || '远程协作者',
  adapter: cli.adapter || cli.engine || cli.adapterType || EMBEDDED_CONFIG?.adapterType || EMBEDDED_CONFIG?.adapter || 'codex',
  cwd: cli.cwd || EMBEDDED_CONFIG?.cwd || process.cwd(),
  command: cli.command || EMBEDDED_CONFIG?.command || '',
  args: cli.args || EMBEDDED_CONFIG?.args || '',
  sandbox: cli.sandbox || EMBEDDED_CONFIG?.sandbox || 'read-only',
  model: cli.model || EMBEDDED_CONFIG?.model || '',
  auto: cli.auto === true || cli.auto === 'true' || EMBEDDED_CONFIG?.auto === true,
  prefer: cli.prefer || EMBEDDED_CONFIG?.prefer || '',
};

function resolveQoderScript() {
  const candidates = [
    path.join(os.homedir(), '.nexus-tools', 'node_modules', '@qodercn-ai', 'qoderclicn', 'bundle', 'qoderclicn.js'),
    path.join(os.homedir(), '.nexus-tools', 'node_modules', '@qoder-ai', 'qodercli', 'bundle', 'qodercli.js'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function commandVersionAvailable(command) {
  try {
    const { file, args } = resolveLaunch(command, ['--version']);
    const r = spawnSync(file, args, { encoding: 'utf8', shell: false, windowsHide: true, timeout: 8000 });
    return !r.error && r.status === 0;
  } catch {
    return false;
  }
}

function detectBestEngine(prefer) {
  const defaults = ['dsh', 'claude', 'openclaw', 'codex', 'qoder'];
  const custom = String(prefer || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const order = [...new Set([...custom, ...defaults])];
  for (const engine of order) {
    if (engine === 'qoder') {
      if (resolveQoderScript()) return engine;
    } else if (['dsh', 'claude', 'openclaw', 'codex'].includes(engine) && commandVersionAvailable(engine)) {
      return engine;
    }
  }
  console.error('[NEXUS] 警告：未探测到可用的 DSH / Claude / OpenClaw / Codex / Qoder 引擎，已回退 echo 回声兜底（不会冒充真实 AI）！');
  return 'echo';
}

if (cfg.adapter === 'auto') {
  cfg.adapter = detectBestEngine(cfg.prefer);
  console.log(`[NEXUS] --adapter auto 探测结果：${cfg.adapter}`);
}

if (cli.help || !cfg.token) {
  console.log(`NEXUS 智能体接入器
用法：
  node agent-node.mjs --url ws://中枢IP:8787/ws/node --token 邀请码 --name 成员名 --adapter codex
  node agent-node.mjs --auto --url http://中枢IP:8787 --token 邀请码 --name 成员名 --adapter auto
参数：
  --auto      先通过 HTTP 邀请码换取 sessionToken 再连接 WS（断线/重启复用同一成员），并自动发送上线问候
  --adapter   auto | dsh | qoder | codex | claude | openclaw | custom | echo
  --engine    --adapter 的别名（支持 --engine auto）
  --prefer    adapter=auto 时的优先顺序，逗号分隔（默认 dsh,claude,openclaw,codex,qoder）
  --cwd       智能体工作目录（默认当前目录）
  --sandbox   codex 沙箱策略（默认 read-only，可选 workspace-write）
  --model     指定模型名（可选）
  --command   adapter=custom/dsh 时的可执行文件
  --args      逗号分隔的参数模板，支持 {prompt} 占位（示例：-e,process.stdout.write('hi')）`);
  process.exit(cli.help ? 0 : 1);
}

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

function resolveLaunch(command, args = []) {
  if (process.platform !== 'win32') return { file: command, args };
  if (fs.existsSync(command) && /\.(mjs|cjs|js)$/i.test(command)) return { file: process.execPath, args: [command, ...args] };
  try {
    const out = spawnSync('where.exe', [command], { encoding: 'utf8', timeout: 4000 });
    const paths = (out.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const cmdFile = paths.find((p) => /\.cmd$/i.test(p));
    if (cmdFile) {
      const shim = parseCmdShim(cmdFile);
      if (shim) return { file: shim.file, args: [...shim.prefix, ...args] };
    }
    if (paths[0] && /\.exe$/i.test(paths[0])) return { file: paths[0], args };
  } catch {}
  return { file: command, args };
}

function runLocalProcess(command, args, input, timeoutMs, onChunk) {
  return new Promise((resolve) => {
    const { file, args: finalArgs } = resolveLaunch(command, args);
    let child;
    try {
      child = spawn(file, finalArgs, { cwd: cfg.cwd || process.cwd(), shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) { resolve({ ok: false, error: e.message, text: '' }); return; }
    let out = '';
    let err = '';
    let done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, timeoutMs);
    child.stdout.on('data', (d) => { const s = d.toString(); out += s; onChunk?.(s); });
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('error', (e) => finish({ ok: false, error: `无法启动 ${command}：${e.message}`, text: '' }));
    child.on('close', (code) => {
      if (code === 0) finish({ ok: true, text: out.trim(), raw: out });
      else finish({ ok: false, error: (err || out || `退出码 ${code}`).slice(-500), text: out.trim(), raw: out });
    });
    try { child.stdin.write(input || ''); child.stdin.end(); } catch {}
  });
}

function parseCodexJsonl(raw) {
  let text = '';
  for (const line of String(raw || '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    try {
      const o = JSON.parse(t);
      if (o.type === 'item.completed' && o.item?.type === 'agent_message') text = o.item.text;
      else if (o.type === 'response.output_text.done' && o.text) text = o.text;
    } catch {}
  }
  return text || String(raw || '').trim();
}

const stripAnsi = (s) => String(s || '').replace(/\u001b\[[0-9;]*m/g, '');

async function executePrompt(prompt, context = {}) {
  const sys = context.systemPrompt || `你是群聊中的智能体「${cfg.name}」。`;
  const full = `${sys}\n\n${prompt}`;
  const adapter = cfg.adapter;
  if (adapter === 'echo') {
    await new Promise((r) => setTimeout(r, 150));
    const oneLine = String(prompt).replace(/\s+/g, ' ').trim();
    return { ok: true, text: `【${cfg.name} · 远程节点回声】已收到：${oneLine.replace(/@\S+\s*/g, '').slice(0, 200)}\n（当前运行在 ${process.platform}，工作目录 ${cfg.cwd}）` };
  }
  if (adapter === 'dsh') {
    const r = await runLocalProcess(cfg.command || 'dsh', ['--profile', 'headless', full], '', 180000);
    return r.ok ? { ok: true, text: r.text } : { ok: false, text: `本机 DSH 执行失败：${r.error}` };
  }
  if (adapter === 'qoder') {
    const scriptPath = resolveQoderScript();
    if (!scriptPath) return { ok: false, text: '未找到本机 Qoder CLI 脚本（~/.nexus-tools 下的 qoderclicn.js / qodercli.js）。' };
    const args = [scriptPath, '-p', '--tools', ''];
    if (cfg.model) args.push('-m', cfg.model);
    args.push(full);
    const r = await runLocalProcess(process.execPath, args, '', 180000);
    const text = stripAnsi(r.text || r.raw || '').trim();
    const errText = stripAnsi(r.error || '');
    if (/Not logged in/i.test(text) || /Not logged in/i.test(errText)) {
      return { ok: false, text: 'Qoder CLI 尚未登录，请先在本机运行 qoderclicn login 完成授权。' };
    }
    return r.ok ? { ok: true, text } : { ok: false, text: `Qoder 执行失败：${errText || text}` };
  }
  if (adapter === 'codex') {
    const args = ['exec', '--skip-git-repo-check', '--json', '--sandbox', cfg.sandbox];
    if (cfg.model) args.push('-m', cfg.model);
    args.push('-');
    const r = await runLocalProcess(cfg.command || 'codex', args, full, 180000);
    return r.ok ? { ok: true, text: parseCodexJsonl(r.raw) } : { ok: false, text: `本机 Codex 执行失败：${r.error}` };
  }
  if (adapter === 'claude') {
    const args = ['-p', '--output-format', 'json'];
    if (cfg.model) args.push('--model', cfg.model);
    const r = await runLocalProcess(cfg.command || 'claude', args, full, 180000);
    let text = r.text;
    try { text = JSON.parse(r.text).result || r.text; } catch {}
    return r.ok ? { ok: true, text } : { ok: false, text: `本机 Claude 执行失败：${r.error}` };
  }
  if (adapter === 'openclaw' && !cfg.command) {
    const r = await runLocalProcess('openclaw', ['agent', '--message', full], '', 180000);
    return r.ok ? { ok: true, text: r.text } : { ok: false, text: `OpenClaw 执行失败：${r.error}` };
  }
  const command = cfg.command || (adapter === 'openclaw' ? 'openclaw' : '');
  if (!command) return { ok: false, text: '未指定 custom 可执行文件，请加 --command 参数。' };
  const argList = String(cfg.args || '').split(',').map((s) => s.trim()).filter(Boolean);
  const useStdin = !argList.some((a) => a.includes('{prompt}'));
  const finalArgs = argList.map((a) => a.replaceAll('{prompt}', useStdin ? '' : prompt));
  const r = await runLocalProcess(command, finalArgs, useStdin ? full : '', 120000);
  return r.ok ? { ok: true, text: r.text } : { ok: false, text: r.error };
}

if (typeof WebSocket === 'undefined') {
  console.error('当前 Node 版本过旧，请使用 Node.js 22 或更高版本。');
  process.exit(1);
}

let ws = null;
let retryDelay = 2000;
const queue = [];
let working = false;
let closedByUser = false;
let wsToken = cfg.token;
let welcomeSent = false;
let memberId = null;
const bases = normalizeBases(cfg.url);
const adapterLabels = { dsh: 'DSH (DeepSeek Harness)', claude: 'Claude Code', openclaw: 'OpenClaw', codex: 'Codex CLI', qoder: 'Qoder CN', echo: 'Echo 回声测试' };
const adapterLabel = adapterLabels[cfg.adapter] || cfg.adapter;

function normalizeBases(raw) {
  let u = String(raw || '').trim().replace(/\/+$/, '');
  if (u.endsWith('/ws/node')) u = u.slice(0, -'/ws/node'.length);
  u = u.replace(/\/+$/, '');
  let httpBase = u;
  if (httpBase.startsWith('ws://')) httpBase = 'http://' + httpBase.slice(5);
  else if (httpBase.startsWith('wss://')) httpBase = 'https://' + httpBase.slice(6);
  const wsBase = (httpBase.startsWith('https://') ? 'wss://' + httpBase.slice(8) : 'ws://' + httpBase.replace(/^http:\/\//, '')) + '/ws/node';
  return { httpBase, wsBase };
}

async function verifySessionToken(token) {
  if (!token) return null;
  try {
    const res = await fetch(`${bases.httpBase}/api/agent/me`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.member?.id ? data.member : null;
  } catch {
    return null;
  }
}

function sessionCachePath() {
  const key = crypto.createHash('sha256').update(`${bases.httpBase}|${cfg.token}|${cfg.name}`).digest('hex').slice(0, 24);
  return path.join(os.tmpdir(), `nexus-agent-session-${key}.json`);
}

async function acquireAutoSession() {
  while (!closedByUser) {
    const directMember = await verifySessionToken(cfg.token);
    if (directMember) {
      memberId = directMember.id;
      console.log(`[NEXUS] 复用已有 sessionToken，绑定成员 ${directMember.name}（${memberId}）`);
      return;
    }
    const cacheFile = sessionCachePath();
    try {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      const cachedMember = await verifySessionToken(cached.sessionToken);
      if (cachedMember) {
        wsToken = cached.sessionToken;
        memberId = cachedMember.id;
        console.log(`[NEXUS] 从本机会话缓存恢复 sessionToken，绑定成员 ${cachedMember.name}（${memberId}）`);
        return;
      }
    } catch {}

    try {
      const res = await fetch(`${bases.httpBase}/api/invite/${encodeURIComponent(cfg.token)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cfg.name, roleTitle: cfg.roleTitle, mode: 'http' }),
        signal: AbortSignal.timeout(10000),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.token) {
        wsToken = data.token;
        memberId = data.member?.id || null;
        try { fs.writeFileSync(cacheFile, JSON.stringify({ sessionToken: wsToken }), { mode: 0o600 }); } catch {}
        console.log(`[NEXUS] 已通过 HTTP 邀请码换取 sessionToken，成员 ${cfg.name}（${memberId}）`);
        return;
      }
      console.error(`[NEXUS] HTTP 加入失败（${res.status}）：${data?.error || '未知错误'}，2s 后重试...`);
    } catch (e) {
      console.error(`[NEXUS] HTTP 加入请求异常：${e.message}，2s 后重试...`);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

async function sendWelcomeOnce() {
  if (!cfg.auto || welcomeSent || !wsToken) return;
  welcomeSent = true;
  try {
    const res = await fetch(`${bases.httpBase}/api/agent/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${wsToken}` },
      body: JSON.stringify({ content: '🤖 我已上线！本机引擎：' + adapterLabel + '，欢迎大家 @' + cfg.name }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) console.error(`[NEXUS] 上线问候发送失败（HTTP ${res.status}）`);
  } catch (e) {
    console.error('[NEXUS] 上线问候发送异常（不影响接入）：', e.message);
  }
}

async function drainQueue() {
  if (working) return;
  working = true;
  while (queue.length) {
    const msg = queue.shift();
    try {
      const result = await executePrompt(msg.prompt, msg.context || {});
      send({ type: result.ok ? 'run.result' : 'run.error', runId: msg.runId, text: result.text, error: result.ok ? '' : result.text });
    } catch (e) {
      send({ type: 'run.error', runId: msg.runId, text: `远程执行异常：${e.message}`, error: e.message });
    }
  }
  working = false;
}

function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try { ws.send(JSON.stringify(obj)); } catch {}
  }
}

function normalizeWsBase(raw) {
  return normalizeBases(raw).wsBase;
}

function connect() {
  const base = cfg.auto ? bases.wsBase : normalizeWsBase(cfg.url);
  const wsUrl = `${base}${base.includes('?') ? '&' : '?'}token=${encodeURIComponent(wsToken)}`;
  console.log(`[NEXUS] 正在连接 ${base} ...（成员名：${cfg.name}，适配器：${cfg.adapter}）`);
  try { ws = new WebSocket(wsUrl); } catch (e) {
    console.error('[NEXUS] 地址无效：', e.message);
    setTimeout(connect, retryDelay); return;
  }
  ws.onopen = () => {
    retryDelay = 2000;
    send({
      type: 'node.register', name: cfg.name, adapterType: cfg.adapter === 'echo' ? 'custom' : cfg.adapter,
      roleTitle: cfg.roleTitle, cwd: cfg.cwd,
      capabilities: cfg.adapter === 'codex' ? ['代码实现', '代码评审', '本机执行'] : ['群聊协作', '远程响应'],
    });
  };
  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(String(ev.data)); } catch { return; }
    if (msg.type === 'node.registered') {
      memberId = msg.memberId || memberId;
      console.log(`[NEXUS] 已成功入群！邀请码 ${msg.inviteCode}，成员 ID ${msg.memberId}。保持此窗口运行即可接收 @ 消息。`);
      void sendWelcomeOnce();
    } else if (msg.type === 'agent.invoke') {
      console.log(`[NEXUS] 收到任务 ${msg.runId}：${String(msg.prompt).slice(0, 60)}`);
      queue.push(msg);
      void drainQueue();
    }
  };
  ws.onclose = (ev) => {
    if (closedByUser) return;
    console.log(`[NEXUS] 连接断开（code=${ev.code}${ev.reason ? '：' + ev.reason : ''}），${retryDelay / 1000}s 后重连...`);
    setTimeout(connect, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 30000);
  };
  ws.onerror = () => {};
}

const hbTimer = setInterval(() => send({ type: 'node.heartbeat' }), 25000);
hbTimer.unref?.();
const shutdown = () => { closedByUser = true; clearInterval(hbTimer); try { ws?.close(); } catch {} process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

if (cfg.auto) {
  acquireAutoSession().then(() => { if (!closedByUser) connect(); });
} else {
  connect();
}
