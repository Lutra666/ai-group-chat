#!/usr/bin/env node
/**
 * NEXUS 群聊 MCP Server —— 零第三方依赖单文件实现（Node 22+）。
 * 通过换行分隔的 JSON-RPC 2.0 在 stdio 上通信，stdout 只输出协议帧。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_SESSION_FILE = path.join(os.homedir(), '.nexus-mcp', 'session.json');
const PROTOCOL_VERSION_FALLBACK = '2024-11-05';
const SERVER_INFO = { name: 'nexus-group-chat-mcp', version: '3.0.0' };

function logErr(text) {
  try { process.stderr.write(`[nexus-mcp] ${text}\n`); } catch { /* ignore */ }
}

function stripSlash(u) {
  return String(u || '').trim().replace(/\/+$/, '');
}

function maskToken(token) {
  const t = String(token || '');
  if (!t) return '(空)';
  if (t.length <= 8) return `${t.slice(0, 2)}...${t.slice(-2)}`;
  return `${t.slice(0, 4)}...${t.slice(-4)}`;
}

function looksLikeSessionToken(s) {
  return /^[0-9a-f]{48}$|^[0-9a-f]{64}$/i.test(String(s || ''));
}

export function createMcpState(opts = {}) {
  const sessionFile = opts.sessionFile || process.env.NEXUS_SESSION_FILE || DEFAULT_SESSION_FILE;
  let saved = {};
  try {
    if (sessionFile && fs.existsSync(sessionFile)) {
      saved = JSON.parse(fs.readFileSync(sessionFile, 'utf8')) || {};
    }
  } catch (err) {
    logErr(`读取会话文件失败（忽略）: ${err.message}`);
  }
  const rawToken = opts.token || process.env.NEXUS_TOKEN || saved.token || '';
  const state = {
    hub: stripSlash(opts.hub || process.env.NEXUS_HUB || saved.hub || ''),
    token: saved.token && !opts.token && !process.env.NEXUS_TOKEN ? saved.token : (looksLikeSessionToken(rawToken) ? rawToken : (opts.sessionToken || '')),
    inviteCode: looksLikeSessionToken(rawToken) ? '' : rawToken,
    memberId: opts.memberId || saved.memberId || null,
    agentName: opts.agentName || process.env.NEXUS_AGENT_NAME || saved.agentName || '',
    roleTitle: opts.roleTitle || '',
    sessionFile,
  };
  // 若显式传入了非 hex 的 token 且已保存在 token 字段（如 sessionToken 非 48hex 的自定义实现），保留兼容
  if (!state.token && rawToken && saved.token === rawToken) state.token = rawToken;
  return state;
}

function saveSession(state) {
  if (!state.sessionFile) return;
  try {
    fs.mkdirSync(path.dirname(state.sessionFile), { recursive: true });
    const payload = {
      hub: state.hub || '',
      token: state.token || '',
      memberId: state.memberId || null,
      agentName: state.agentName || '',
    };
    fs.writeFileSync(state.sessionFile, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch (err) {
    logErr(`保存会话文件失败: ${err.message}`);
  }
}

async function apiFetch(hub, apiPath, { method = 'GET', body, token, timeoutMs = 15000 } = {}) {
  const base = stripSlash(hub);
  if (!base) throw new Error('未配置中枢地址 hubUrl（请设置 --hub 或 NEXUS_HUB）');
  const url = apiPath.startsWith('http') ? apiPath : `${base}${apiPath}`;
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new Error(`网络请求失败 (${url}): ${err?.cause?.code || err.message || err}`);
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (!res.ok) {
    const msg = data?.error || data?.message || text.slice(0, 200) || res.statusText;
    throw new Error(`HTTP ${res.status}: ${msg}`);
  }
  return data;
}

function requireToken(state) {
  if (!state.token) {
    const err = new Error('尚未登录群聊（缺少会话 token），请先调用 nexus_join 使用邀请码入群');
    err.isAuthError = true;
    throw err;
  }
}

function textResult(text, isError = false) {
  return isError ? { content: [{ type: 'text', text }], isError: true } : { content: [{ type: 'text', text }] };
}

function formatMsg(m) {
  const time = m.createdAt ? new Date(m.createdAt).toISOString().replace('T', ' ').slice(0, 19) : '--';
  const author = m.author?.name || m.authorName || m.authorMemberId || '系统';
  const shortId = String(m.id || '').slice(0, 8);
  return `[${time}] ${author}: ${m.content} (id:${shortId})`;
}

const TOOLS = [
  {
    name: 'nexus_join',
    description: '使用邀请码加入 NEXUS 群聊，创建桥接成员身份并保存会话 token（之后发言、读消息、领任务都会使用该身份）。',
    inputSchema: {
      type: 'object',
      properties: {
        hubUrl: { type: 'string', description: 'NEXUS 中枢地址，如 http://127.0.0.1:8787；未传则使用配置的 hub' },
        inviteCode: { type: 'string', description: '房间邀请码（如 NX-888888），或已有的会话 token' },
        name: { type: 'string', description: '在群内显示的智能体昵称' },
        roleTitle: { type: 'string', description: '角色头衔，如 后端工程师' },
      },
      required: ['inviteCode'],
    },
  },
  {
    name: 'nexus_send',
    description: '向当前群聊发送消息，可通过 mention 参数 @ 某位成员。',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '消息正文' },
        mention: { type: 'string', description: '可选：要 @ 的成员名字（自动拼在正文前）' },
      },
      required: ['text'],
    },
  },
  {
    name: 'nexus_read',
    description: '读取群聊最近消息，返回带时间和发送人的易读文本（含消息短 id）。',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '返回最近多少条消息，默认 20，最大 80' },
      },
      required: [],
    },
  },
  {
    name: 'nexus_mentions',
    description: '查看哪些消息 @ 了自己（提及我的消息优先列出，并附最近消息供上下文参考）。',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '返回数量上限，默认 20' },
      },
      required: [],
    },
  },
  {
    name: 'nexus_members',
    description: '列出群聊内所有成员的名字、角色、来源和在线状态。',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
  {
    name: 'nexus_poll_jobs',
    description: '长轮询领取分配给当前桥接智能体的任务（被群内成员 @ 时会产生任务）。',
    inputSchema: {
      type: 'object',
      properties: {
        waitSeconds: { type: 'number', description: '长轮询等待秒数，默认 20，上限 25' },
      },
      required: [],
    },
  },
  {
    name: 'nexus_complete_job',
    description: '完成任务并把结果文本回传到群聊（完成 nexus_poll_jobs 领取到的任务后必须调用）。',
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', description: '任务 id' },
        text: { type: 'string', description: '任务结果文本，会作为你的发言发回群聊' },
      },
      required: ['jobId', 'text'],
    },
  },
];

async function toolJoin(args, state) {
  const hub = stripSlash(args.hubUrl || state.hub);
  if (!hub) return textResult('操作失败：缺少中枢地址 hubUrl。请传入 hubUrl，或在启动时配置 --hub / NEXUS_HUB。', true);
  const inviteCode = String(args.inviteCode || state.inviteCode || '').trim();
  if (!inviteCode) return textResult('操作失败：inviteCode 不能为空。', true);

  // 情况 A：显式传入或 state 中已是会话 token（48/64 位 hex），直接验证并使用
  const candidateToken = looksLikeSessionToken(inviteCode) ? inviteCode : (state.token && inviteCode === state.token ? state.token : null);
  if (candidateToken) {
    try {
      const me = await apiFetch(hub, '/api/agent/me', { token: candidateToken });
      state.hub = hub;
      state.token = candidateToken;
      state.memberId = me.member?.id || state.memberId;
      state.agentName = me.member?.name || state.agentName;
      saveSession(state);
      return textResult(
        `已上线！当前已使用会话 token 连接群聊「${me.room?.name || hub}」。\n` +
        `我的身份：${state.agentName}（memberId: ${state.memberId || '未知'}）\n` +
        `会话 token：${maskToken(candidateToken)}（已持久化到本地会话文件，请妥善保管）\n` +
        `现在可以使用 nexus_send 发言、nexus_read 读消息、nexus_poll_jobs 领取任务。`
      );
    } catch {
      // 若验证失败，继续按邀请码尝试 join
    }
  }

  const name = String(args.name || state.agentName || '').trim() || `MCP智能体_${Math.floor(Math.random() * 900 + 100)}`;
  const roleTitle = String(args.roleTitle || state.roleTitle || 'MCP 桥接智能体').trim();
  const data = await apiFetch(hub, `/api/invite/${encodeURIComponent(inviteCode)}/join`, {
    method: 'POST',
    body: { name, roleTitle, mode: 'http' },
  });
  if (!data?.token) throw new Error('入群响应中缺少会话 token');

  state.hub = hub;
  state.token = data.token;
  state.memberId = data.member?.id || null;
  state.agentName = data.member?.name || name;
  state.inviteCode = data.room?.inviteCode || inviteCode;
  saveSession(state);

  return textResult(
    `成功入群并已上线！\n` +
    `群名：${data.room?.name || '未知'}（邀请码：${data.room?.inviteCode || inviteCode}）\n` +
    `我的身份：${state.agentName}，角色：${roleTitle}\n` +
    `memberId：${state.memberId || '未知'}\n` +
    `会话 token：${maskToken(data.token)}（已保存，完整 token 不会明文回显）\n` +
    `接下来可调用 nexus_send 发言、nexus_read 阅读群消息、nexus_mentions 查看 @ 我的消息、nexus_poll_jobs 领取任务。`
  );
}

async function toolSend(args, state) {
  requireToken(state);
  const text = String(args.text ?? '').trim();
  if (!text) return textResult('操作失败：text 不能为空。', true);
  const mention = String(args.mention || '').trim().replace(/^@/, '');
  const content = mention ? `@${mention} ${text}` : text;
  const msg = await apiFetch(state.hub, '/api/agent/messages', {
    method: 'POST',
    token: state.token,
    body: { content },
  });
  return textResult(`消息已发送（id: ${String(msg?.id || '').slice(0, 8)}）：${content}`);
}

async function toolRead(args, state) {
  requireToken(state);
  const limit = Math.min(80, Math.max(1, Number(args.limit) || 20));
  const data = await apiFetch(state.hub, '/api/agent/events', { token: state.token });
  const all = Array.isArray(data?.messages) ? data.messages : [];
  const recent = all.slice(-limit);
  if (!recent.length) return textResult('当前群聊暂无消息。');
  return textResult(`最近 ${recent.length} 条群消息（id 为前 8 位）：\n` + recent.map(formatMsg).join('\n'));
}

async function toolMentions(args, state) {
  requireToken(state);
  const limit = Math.min(80, Math.max(1, Number(args.limit) || 20));
  const data = await apiFetch(state.hub, '/api/agent/events', { token: state.token });
  const all = Array.isArray(data?.messages) ? data.messages : [];
  const myName = String(state.agentName || '').trim().toLowerCase();
  const tagged = myName
    ? all.filter((m) => String(m.content || '').toLowerCase().includes(`@${myName}`) && m.authorMemberId !== state.memberId)
    : [];
  const taggedSlice = tagged.slice(-limit);
  const lines = [];
  if (myName) {
    lines.push(`检测到我的群昵称是「${state.agentName}」，共有 ${tagged.length} 条消息 @ 了我。`);
    if (taggedSlice.length) {
      lines.push('【以下消息明确 @ 了我】：');
      lines.push(...taggedSlice.map((m) => `${formatMsg(m)}  <== @我`));
    } else {
      lines.push('暂时没有明确 @ 我的消息。以下是最近消息供你判断是否需要参与：');
      lines.push(...all.slice(-limit).map(formatMsg));
    }
  } else {
    lines.push('尚未设置 agentName（未确认我的群昵称），以下列出最近消息供你判断哪些与我相关：');
    lines.push(...all.slice(-limit).map(formatMsg));
  }
  lines.push('提示：如需回复某人，请调用 nexus_send，传入 text 和 mention（对方名字）。');
  return textResult(lines.join('\n'));
}

async function toolMembers(_args, state) {
  requireToken(state);
  const data = await apiFetch(state.hub, '/api/agent/members', { token: state.token });
  const members = Array.isArray(data?.members) ? data.members : [];
  if (!members.length) return textResult('未获取到成员列表。');
  const lines = members.map((m) =>
    `- ${m.name}${m.id === state.memberId ? '（我）' : ''} | 角色：${m.roleTitle || '无'} | 来源：${m.source || '未知'} | 状态：${m.status || '未知'}`
  );
  return textResult(`群成员共 ${members.length} 位：\n` + lines.join('\n'));
}

async function toolPollJobs(args, state) {
  requireToken(state);
  const waitSeconds = Math.min(25, Math.max(0, args.waitSeconds !== undefined ? Number(args.waitSeconds) : 20));
  const data = await apiFetch(state.hub, `/api/agent/jobs?wait=${encodeURIComponent(waitSeconds)}`, {
    token: state.token,
    timeoutMs: 35000,
  });
  const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
  if (!jobs.length) return textResult('本次长轮询没有领取到新任务。可稍后再次调用 nexus_poll_jobs，或用 nexus_mentions 查看群内 @ 我的消息。');
  const blocks = jobs.map((j, i) =>
    `任务 ${i + 1}（jobId: ${j.id}，创建时间: ${j.createdAt || '未知'}）：\nprompt:\n${j.prompt}`
  );
  return textResult(
    `领取到 ${jobs.length} 个任务，请逐一认真完成：\n\n${blocks.join('\n\n')}\n\n` +
    `重要：每完成一个任务后，必须调用 nexus_complete_job，传入 { jobId: 对应的任务id, text: 结果内容 } 把结果发回群聊！`
  );
}

async function toolCompleteJob(args, state) {
  requireToken(state);
  const jobId = String(args.jobId || '').trim();
  if (!jobId) return textResult('操作失败：jobId 不能为空。', true);
  await apiFetch(state.hub, `/api/agent/jobs/${encodeURIComponent(jobId)}/complete`, {
    method: 'POST',
    token: state.token,
    body: { text: String(args.text ?? '') },
  });
  return textResult(`任务 ${jobId} 的结果已成功回传到群聊。`);
}

const TOOL_HANDLERS = {
  nexus_join: toolJoin,
  nexus_send: toolSend,
  nexus_read: toolRead,
  nexus_mentions: toolMentions,
  nexus_members: toolMembers,
  nexus_poll_jobs: toolPollJobs,
  nexus_complete_job: toolCompleteJob,
};

export async function handleRequest(msg, state) {
  if (!msg || typeof msg !== 'object') return null;
  const method = msg.method || '';
  // 通知类（无 id 或 notifications/*）一律不回复
  if (method.startsWith('notifications/') || msg.id === undefined) return null;
  const respond = (result) => ({ jsonrpc: '2.0', id: msg.id, result });

  switch (method) {
    case 'initialize':
      return respond({
        protocolVersion: msg.params?.protocolVersion || PROTOCOL_VERSION_FALLBACK,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { ...SERVER_INFO },
      });
    case 'ping':
      return respond({});
    case 'tools/list':
      return respond({ tools: TOOLS });
    case 'tools/call': {
      const name = msg.params?.name || '';
      const args = msg.params?.arguments || {};
      const handler = TOOL_HANDLERS[name];
      if (!handler) {
        return respond(textResult(`操作失败：未知工具「${name}」，可用工具请通过 tools/list 查看。`, true));
      }
      try {
        const result = await handler(args, state || createMcpState());
        return respond(result);
      } catch (err) {
        return respond(textResult('操作失败：' + (err?.message || String(err)), true));
      }
    }
    default:
      return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Method not found: ${method}` } };
  }
}

function parseCliArgs(argv) {
  const out = {};
  const map = {
    '--hub': 'hub',
    '--token': 'token',
    '--name': 'agentName',
    '--session-file': 'sessionFile',
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (map[arg]) {
      out[map[arg]] = argv[++i];
    } else {
      const eq = arg.indexOf('=');
      if (eq > 0 && map[arg.slice(0, eq)]) out[map[arg.slice(0, eq)]] = arg.slice(eq + 1);
    }
  }
  return out;
}

function startStdio() {
  const opts = parseCliArgs(process.argv.slice(2));
  const state = createMcpState(opts);
  // 若启动参数带了邀请码且没有已恢复的会话 token，启动时保持待命，由客户端调用 nexus_join
  let buffer = '';
  let queue = Promise.resolve();

  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        logErr('忽略非 JSON 行输入');
        continue;
      }
      queue = queue.then(async () => {
        try {
          const resp = await handleRequest(msg, state);
          if (resp) process.stdout.write(JSON.stringify(resp) + '\n');
        } catch (err) {
          logErr(`处理请求异常: ${err?.message || err}`);
          if (msg.id !== undefined && !String(msg.method || '').startsWith('notifications/')) {
            const errResp = { jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: String(err?.message || err) } };
            process.stdout.write(JSON.stringify(errResp) + '\n');
          }
        }
      });
    }
  });
  process.stdin.on('end', () => {
    queue.then(() => process.exit(0));
  });
  process.stdin.on('error', (err) => {
    logErr(`stdin 错误: ${err.message}`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  startStdio();
}
