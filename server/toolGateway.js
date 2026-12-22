import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { runCli } from './adapters/cli.js';

export const TOOL_LABELS = {
  list_files: '列出目录文件',
  read_file: '读取文件',
  write_draft: '写入草稿文件',
  run_check: '运行检查命令',
  mcp_call: '调用外部 MCP 工具',
};

const FENCE_RE = /```nexus-tool[^\r\n]*\r?\n([\s\S]*?)```/gi;
const TAG_RE = /<nexus_tool>([\s\S]*?)<\/nexus_tool>/gi;
const TOOL_KEYS = new Set(Object.keys(TOOL_LABELS));

function collectRawBlocks(text) {
  const blocks = [];
  for (const re of [FENCE_RE, TAG_RE]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      blocks.push({ index: m.index, body: m[1] });
      if (m[0].length === 0) re.lastIndex += 1;
    }
  }
  blocks.sort((a, b) => a.index - b.index);
  return blocks;
}

export function extractToolCalls(text = '') {
  const source = String(text || '');
  const results = [];
  for (const block of collectRawBlocks(source)) {
    if (results.length >= 3) break;
    let item;
    try {
      item = JSON.parse(block.body.trim());
    } catch {
      continue;
    }
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    if (typeof item.tool !== 'string' || !TOOL_KEYS.has(item.tool)) continue;
    let args = {};
    if (item.args && typeof item.args === 'object' && !Array.isArray(item.args)) {
      args = item.args;
    } else if (item.args === undefined) {
      const { tool, ...rest } = item;
      args = rest;
    }
    results.push({
      id: 'tcall_' + crypto.randomBytes(6).toString('hex'),
      tool: String(item.tool),
      args,
    });
  }
  return results;
}

export function stripToolBlocks(text = '') {
  const cleaned = String(text || '')
    .replace(FENCE_RE, '')
    .replace(TAG_RE, '');
  return cleaned
    .replace(/[ \t]+\r?\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function safeResolvePath(rootDir, relativePath = '.') {
  const root = path.resolve(rootDir);
  const resolved = path.resolve(root, relativePath || '.');
  const rootLower = root.toLowerCase();
  const resLower = resolved.toLowerCase();
  const prefix = rootLower.endsWith(path.sep) ? rootLower : rootLower + path.sep;
  if (resLower !== rootLower && !resLower.startsWith(prefix)) {
    throw new Error('路径越界：只允许访问工作目录内的文件');
  }
  return resolved;
}

export function shouldAutoRun(tool, settings = {}) {
  switch (tool) {
    case 'list_files':
    case 'read_file':
      return settings.autoRead !== false;
    case 'write_draft':
      return settings.autoWriteDraft === true;
    case 'run_check':
      return settings.allowTestCommands === true;
    case 'mcp_call':
      // 安全硬规则：外部 MCP 调用永远需要人工点击「批准执行」，绝不自动运行。
      return false;
    default:
      return false;
  }
}

const CHECK_COMMANDS = {
  npm_test: { command: 'npm', args: ['test'] },
  npm_build: { command: 'npm', args: ['run', 'build'] },
  git_status: { command: 'git', args: ['status', '--short'] },
  node_version: { command: process.execPath, args: ['--version'] },
};

function sanitizeMcpServers(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!/^[\w-]{1,30}$/.test(key)) continue;
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    if (typeof value.command !== 'string' || !value.command.trim()) continue;
    out[key] = {
      command: value.command.trim().slice(0, 100),
      args: Array.isArray(value.args) ? value.args.slice(0, 10).map((a) => String(a).slice(0, 100)) : [],
    };
  }
  return out;
}

function displayArgs(args) {
  const out = {};
  if (!args || typeof args !== 'object') return out;
  for (const [k, v] of Object.entries(args)) {
    if (typeof v === 'string') out[k] = v.length > 200 ? v.slice(0, 200) + '…' : v;
    else if (v === null || typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else {
      try { out[k] = JSON.stringify(v).slice(0, 200); } catch { out[k] = String(v).slice(0, 200); }
    }
  }
  return out;
}

function runMcpStdio(cfg, toolName, toolArgs, { timeoutMs, defaultCwd }) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cfg.command, Array.isArray(cfg.args) ? cfg.args.map(String) : [], {
        shell: false,
        windowsHide: true,
        cwd: cfg.cwd || defaultCwd,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      });
    } catch (err) {
      resolve({ status: 'error', output: 'MCP 启动失败：' + (err?.message || String(err)) });
      return;
    }

    let settled = false;
    let initialized = false;
    let buf = '';
    const timer = setTimeout(() => {
      finish({ status: 'error', output: 'MCP 工具调用超时' });
    }, timeoutMs);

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

    function finish(result) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killTree();
      try { child.stdin?.end(); } catch {}
      try { child.stdout?.destroy(); child.stderr?.destroy(); } catch {}
      resolve(result);
    }

    const send = (obj) => {
      try { child.stdin.write(JSON.stringify(obj) + '\n'); } catch {}
    };

    const handleMessage = (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.id === 1 && !initialized) {
        initialized = true;
        send({ jsonrpc: '2.0', method: 'notifications/initialized' });
        send({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: toolName, arguments: toolArgs },
        });
      } else if (msg.id === 2) {
        const content = msg.result?.content;
        const texts = Array.isArray(content)
          ? content.filter((c) => c && c.type === 'text').map((c) => String(c.text ?? ''))
          : [];
        let text = texts.join('\n');
        let status = msg.result?.isError ? 'error' : 'done';
        if (!text && msg.error) {
          status = 'error';
          text = msg.error.message || JSON.stringify(msg.error);
        }
        if (!text) text = status === 'done' ? '(MCP 工具返回空内容)' : 'MCP 工具调用失败';
        finish({ status, output: text.slice(0, 4000) });
      }
    };

    child.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      if (buf.length > 2 * 1024 * 1024) buf = buf.slice(-65536);
      let idx;
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).replace(/\r$/, '').trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        try { handleMessage(JSON.parse(line)); } catch {}
      }
    });
    // stderr 只忽略/记录不抛错
    child.stderr.on('data', () => {});
    child.on('error', (err) => {
      finish({ status: 'error', output: 'MCP 启动失败：' + err.message });
    });
    child.on('exit', () => {
      if (!settled) finish({ status: 'error', output: 'MCP 服务进程提前退出' });
    });

    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'nexus-tool-gateway', version: '1.0' },
      },
    });
  });
}

export function createToolGateway(options = {}) {
  const { store, broadcast, runCliImpl = runCli, workspaceRoot = path.resolve(process.cwd(), 'workspaces'), mcpTimeoutMs = 30000 } = options;
  const pending = new Map();

  function emitUpdated(message) {
    if (typeof broadcast === 'function' && message) broadcast('message.updated', { message });
  }

  function getSettings(roomId) {
    const defaults = {
      enabled: false,
      autoRead: true,
      autoWriteDraft: false,
      allowTestCommands: false,
      workspaceDir: path.join(workspaceRoot, roomId),
      mcpServers: {},
    };
    const saved = store.getSetting('room_tools:' + roomId) || {};
    return {
      enabled: saved.enabled !== undefined ? Boolean(saved.enabled) : defaults.enabled,
      autoRead: saved.autoRead !== undefined ? Boolean(saved.autoRead) : defaults.autoRead,
      autoWriteDraft: saved.autoWriteDraft !== undefined ? Boolean(saved.autoWriteDraft) : defaults.autoWriteDraft,
      allowTestCommands: saved.allowTestCommands !== undefined ? Boolean(saved.allowTestCommands) : defaults.allowTestCommands,
      workspaceDir: typeof saved.workspaceDir === 'string' && saved.workspaceDir ? saved.workspaceDir : defaults.workspaceDir,
      mcpServers: sanitizeMcpServers(saved.mcpServers),
    };
  }

  function updateSettings(roomId, patch = {}) {
    const current = getSettings(roomId);
    const next = {
      enabled: current.enabled,
      autoRead: current.autoRead,
      autoWriteDraft: current.autoWriteDraft,
      allowTestCommands: current.allowTestCommands,
      mcpServers: current.mcpServers,
    };
    for (const key of ['enabled', 'autoRead', 'autoWriteDraft', 'allowTestCommands']) {
      if (typeof patch?.[key] === 'boolean') next[key] = patch[key];
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'mcpServers')) {
      next.mcpServers = sanitizeMcpServers(patch.mcpServers);
    }
    // workspaceDir 等非白名单字段忽略，仅保留此前已持久化的自定义目录
    store.setSetting('room_tools:' + roomId, { ...next, workspaceDir: current.workspaceDir });
    return getSettings(roomId);
  }

  async function executeCall(call, settings, { bypassApproval = false, mcpTimeoutMs: callTimeout } = {}) {
    try {
      if (!settings?.enabled) return { status: 'error', output: '该群未开启工具调用功能' };
      const args = call.args && typeof call.args === 'object' ? call.args : {};

      if (call.tool === 'list_files') {
        fs.mkdirSync(settings.workspaceDir, { recursive: true });
        const dir = safeResolvePath(settings.workspaceDir, String(args.path ?? '.'));
        if (!fs.existsSync(dir)) return { status: 'error', output: '目录不存在：' + String(args.path ?? '.') };
        if (!fs.statSync(dir).isDirectory()) return { status: 'error', output: '目标路径不是目录：' + String(args.path ?? '.') };
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        if (entries.length === 0) return { status: 'done', output: '(空目录)' };
        const lines = entries.slice(0, 100).map((e) => {
          if (e.isDirectory()) return `[目录] ${e.name}`;
          let size = 0;
          try { size = fs.statSync(path.join(dir, e.name)).size; } catch {}
          return `${e.name} (${size}B)`;
        });
        if (entries.length > 100) lines.push(`…（共 ${entries.length} 项，仅显示前 100 项）`);
        return { status: 'done', output: lines.join('\n') };
      }

      if (call.tool === 'read_file') {
        const file = safeResolvePath(settings.workspaceDir, String(args.path || ''));
        const base = path.basename(file);
        if (/^\.env/i.test(base) || /\.(pem|key)$/i.test(base) || base === 'id_rsa') {
          return { status: 'error', output: '安全限制：禁止读取密钥或 .env 文件' };
        }
        if (!fs.existsSync(file)) return { status: 'error', output: '文件不存在：' + String(args.path || '') };
        const st = fs.statSync(file);
        if (!st.isFile()) return { status: 'error', output: '目标路径不是文件：' + String(args.path || '') };
        if (st.size > 256 * 1024) return { status: 'error', output: '文件过大（>256KB）' };
        const text = fs.readFileSync(file, 'utf8').slice(0, 4000);
        return { status: 'done', output: text || '(空文件)' };
      }

      if (call.tool === 'write_draft') {
        const draftsDir = path.join(settings.workspaceDir, 'drafts');
        const target = safeResolvePath(draftsDir, String(args.path || 'draft.md'));
        const ext = path.extname(target).toLowerCase();
        if (ext !== '.md' && ext !== '.txt') {
          return { status: 'error', output: '安全限制：草稿文件扩展名仅允许 .md 或 .txt' };
        }
        const content = String(args.content ?? '').slice(0, 32768);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content, 'utf8');
        const rel = path.relative(draftsDir, target).split(path.sep).join('/');
        return { status: 'done', output: `已写入草稿：drafts/${rel}（${Buffer.byteLength(content, 'utf8')} 字节）` };
      }

      if (call.tool === 'run_check') {
        const key = String(args.check || '');
        const spec = CHECK_COMMANDS[key];
        if (!spec) return { status: 'error', output: '未知的检查命令（仅支持 npm_test / npm_build / git_status / node_version）' };
        fs.mkdirSync(settings.workspaceDir, { recursive: true });
        const r = await runCliImpl({
          command: spec.command,
          args: [...spec.args],
          cwd: settings.workspaceDir,
          timeoutMs: 45000,
          maxOutput: 8000,
        });
        if (r.ok) return { status: 'done', output: r.text || '(命令执行成功，无输出)' };
        return { status: 'error', output: '命令失败：' + (r.error || r.text || '') };
      }

      if (call.tool === 'mcp_call') {
        // 安全硬规则：mcp_call 只能经 approve() 人工批准路径走到这里，handleAgentReply 从不自动执行。
        const serverName = String(args.server || '');
        const cfg = settings.mcpServers && Object.prototype.hasOwnProperty.call(settings.mcpServers, serverName)
          ? settings.mcpServers[serverName]
          : null;
        if (!cfg) return { status: 'error', output: '未配置该 MCP 服务：' + serverName };
        if (typeof args.tool !== 'string' || !args.tool.trim()) return { status: 'error', output: '缺少 MCP 工具名称（args.tool）' };
        const toolArgs = args.arguments && typeof args.arguments === 'object' && !Array.isArray(args.arguments) ? args.arguments : {};
        fs.mkdirSync(settings.workspaceDir, { recursive: true });
        return await runMcpStdio(cfg, args.tool.trim(), toolArgs, {
          timeoutMs: callTimeout || mcpTimeoutMs || 30000,
          defaultCwd: settings.workspaceDir,
        });
      }

      return { status: 'error', output: '不支持的工具：' + String(call.tool) };
    } catch (err) {
      return { status: 'error', output: err?.message || String(err) };
    }
  }

  async function handleAgentReply({ member, messageId, roomId, channelId, text } = {}) {
    const settings = getSettings(roomId);
    if (!settings.enabled) {
      return { message: messageId ? store.getMessage(messageId) : null };
    }
    const calls = extractToolCalls(text || '');
    if (calls.length === 0) {
      return { message: messageId ? store.getMessage(messageId) : null };
    }

    const results = [];
    for (const call of calls) {
      if (shouldAutoRun(call.tool, settings)) {
        const r = await executeCall(call, settings, { bypassApproval: false });
        results.push({ id: call.id, tool: call.tool, args: displayArgs(call.args), status: r.status, output: r.output });
      } else {
        const reqId = 'treq_' + crypto.randomBytes(6).toString('hex');
        if (pending.size >= 100) {
          const oldest = pending.keys().next().value;
          pending.delete(oldest);
        }
        pending.set(reqId, {
          id: reqId,
          roomId,
          messageId: messageId || null,
          call: { id: reqId, tool: call.tool, args: call.args },
          createdAt: new Date().toISOString(),
        });
        results.push({ id: reqId, tool: call.tool, args: displayArgs(call.args), status: 'pending_approval', output: '' });
      }
    }

    let content = stripToolBlocks(text || '');
    if (!content) content = '已请求工具调用（详见下方执行结果）：';
    const existing = messageId ? store.getMessage(messageId) : null;
    const metadata = { ...(existing?.metadata || {}), toolResults: results };

    if (existing) {
      const updated = store.updateMessage(messageId, { content, metadata });
      emitUpdated(updated);
      return { message: updated };
    }
    return { text: content, metadata };
  }

  function patchToolResult(messageId, requestId, patch) {
    if (!messageId) return;
    const msg = store.getMessage(messageId);
    if (!msg) return;
    const prev = Array.isArray(msg.metadata?.toolResults) ? msg.metadata.toolResults : [];
    const toolResults = prev.map((item) => (item.id === requestId ? { ...item, ...patch } : item));
    const updated = store.updateMessage(messageId, { metadata: { ...(msg.metadata || {}), toolResults } });
    emitUpdated(updated);
  }

  async function approve(requestId) {
    const item = pending.get(requestId);
    if (!item) return { ok: false, error: '请求不存在或已处理' };
    // 先从 Map 删除防双击重复执行
    pending.delete(requestId);
    const r = await executeCall(item.call, getSettings(item.roomId), { bypassApproval: true });
    patchToolResult(item.messageId, requestId, { status: r.status, output: r.output });
    return { ok: true };
  }

  function reject(requestId) {
    const item = pending.get(requestId);
    if (!item) return { ok: false, error: '请求不存在或已处理' };
    pending.delete(requestId);
    patchToolResult(item.messageId, requestId, { status: 'rejected', output: '已拒绝执行' });
    return { ok: true };
  }

  return { getSettings, updateSettings, executeCall, shouldAutoRun, handleAgentReply, approve, reject };
}
