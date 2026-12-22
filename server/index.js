import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { createDatabase, uid, now } from './db.js';
import { createOrchestrator } from './orchestrator.js';
import { createSwarmManager } from './swarm.js';
import { registerGuestRoutes } from './guest.js';
import { registerMemoryRoutes } from './memory.js';
import { registerBackupRoutes } from './backup.js';
import { registerAgentKitRoutes } from './agent-kit.js';
import { attachNodeHub } from './nodeHub.js';
import { seedWorkspace } from './seed.js';
import { detectLocalAgents, runCli } from './adapters/cli.js';
import { resolveQoderScript } from './adapters/qoder.js';
import { testOpenAIConnection } from './adapters/openai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function getLanAddresses(port) {
  const nets = os.networkInterfaces();
  const list = [];
  for (const [name, addrs] of Object.entries(nets)) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (a.address.startsWith('169.254.') || a.address.startsWith('198.18.') || a.address.startsWith('198.19.')) continue;
      const score = a.address.startsWith('192.168.') ? 0 : a.address.startsWith('10.') ? 1 : 2;
      list.push({ name, address: a.address, score, url: `http://${a.address}:${port}` });
    }
  }
  list.sort((a, b) => a.score - b.score);
  const urls = [...new Set(list.map((x) => x.url))];
  return { primaryUrl: urls[0] || `http://localhost:${port}`, urls, addresses: list };
}

export async function startServer(options = {}) {
  const port = options.port ?? Number(process.env.PORT || 8787);
  const host = options.host || '0.0.0.0';
  const dbPath = options.dbPath || process.env.NEXUS_DB || path.join(ROOT, 'data', 'nexus.db');
  const store = createDatabase(dbPath);
  const seeded = seedWorkspace(store);
  if (options.seedDemo === false) {
    // keep store clean of seeded room when explicitly disabled and DB was fresh
    if (seeded?.room && store.listRooms().length === 1 && options.forceEmpty) store.db.exec('DELETE FROM rooms');
  }

  const app = express();
  app.use(express.json({ limit: '25mb' }));
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Actor-Id');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  const clientWss = new WebSocketServer({ noServer: true });
  const broadcast = (type, payload = {}) => {
    const data = JSON.stringify({ type, ...payload, ts: now() });
    for (const ws of clientWss.clients) {
      if (ws.readyState === WebSocket.OPEN) { try { ws.send(data); } catch {} }
    }
  };
  clientWss.on('connection', (ws) => {
    try { ws.send(JSON.stringify({ type: 'hello', ts: now() })); } catch {}
  });

  // Bridge job queue for pure HTTP agents (Python / custom frameworks / webhooks)
  const bridgeQueues = new Map(); // memberId -> Array<job>
  const bridgeWaiters = new Map(); // memberId -> Set<fn>
  const bridgeResolvers = new Map(); // jobId -> { resolve, timer }

  function notifyBridgeWaiters(memberId) {
    const set = bridgeWaiters.get(memberId);
    if (set) for (const fn of [...set]) fn();
  }

  function enqueueBridgeJob(member, prompt, context) {
    return new Promise((resolve) => {
      const job = {
        id: `job_${crypto.randomBytes(8).toString('hex')}`,
        memberId: member.id, runId: context.runId,
        prompt, context: { systemPrompt: context.systemPrompt, history: context.history || [] },
        createdAt: now(),
      };
      const list = bridgeQueues.get(member.id) || [];
      list.push(job);
      bridgeQueues.set(member.id, list);
      const timer = setTimeout(() => {
        bridgeResolvers.delete(job.id);
        const q = bridgeQueues.get(member.id) || [];
        bridgeQueues.set(member.id, q.filter((j) => j.id !== job.id));
        resolve({ text: '外部智能体领取或执行任务超时（180s），请检查对方轮询进程是否在线。', meta: { ok: false } });
      }, 180000);
      bridgeResolvers.set(job.id, { resolve, timer });
      notifyBridgeWaiters(member.id);
    });
  }

  const nodeHub = attachNodeHub(null, { store, broadcast });
  const externalRunner = {
    canHandle: (member) => nodeHub.hasMember(member.id) || member.adapterType === 'bridge',
    run: async (member, prompt, context, onToken) => {
      if (nodeHub.hasMember(member.id)) return nodeHub.invokeRemote(member, prompt, context, onToken);
      if (member.adapterType === 'bridge') return enqueueBridgeJob(member, prompt, context);
      return { text: '外部成员未在线', meta: { ok: false } };
    },
  };

  const orchestrator = createOrchestrator({ store, broadcast, externalRunner });
  const swarmManager = createSwarmManager({ store, orchestrator, broadcast });

  registerGuestRoutes(app, { store, broadcast, orchestrator });
  registerMemoryRoutes(app, { store, broadcast });
  registerBackupRoutes(app, { store, broadcast });
  registerAgentKitRoutes(app, { store, broadcast, port: options.port ?? Number(process.env.PORT || 8787) });

  app.post('/api/runs/:id/cancel', (req, res) => {
    if (typeof orchestrator.cancelRun !== 'function') return res.status(400).json({ ok: false, error: '当前运行不支持取消' });
    const result = orchestrator.cancelRun(req.params.id);
    res.status(result.ok ? 200 : 404).json(result);
  });
  app.get('/api/swarms/:id/export', (req, res) => {
    if (typeof swarmManager.exportMarkdown !== 'function') return res.status(404).json({ ok: false, error: '暂不支持' });
    const md = swarmManager.exportMarkdown(req.params.id);
    if (!md) return res.status(404).json({ ok: false, error: '蜂群记录不存在' });
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="swarm-${req.params.id.slice(-8)}.md"`);
    res.send(md);
  });
  app.post('/api/swarms/:id/to-tasks', (req, res) => {
    if (typeof swarmManager.toTasks !== 'function') return res.status(400).json({ ok: false, error: '暂不支持' });
    try { res.json({ ok: true, tasks: swarmManager.toTasks(req.params.id) }); }
    catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  app.get('/api/swarms', (req, res) => res.json({ swarms: swarmManager.listSwarms(String(req.query.roomId || '')) }));
  app.post('/api/rooms/:id/swarms', async (req, res) => {
    try { res.json({ ok: true, swarm: await swarmManager.startSwarm({ roomId: req.params.id, ...req.body }) }); }
    catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  const getFirstRoom = () => store.listRooms()[0];
  const humanFor = (roomId) => store.listMembers(roomId).find((m) => m.source === 'human') || store.createMember({ roomId, name: '我', roleTitle: '群主 · 主持人', source: 'human', adapterType: 'human', avatarColor: '#FBBF24' });

  app.get('/api/health', (req, res) => res.json({ ok: true, name: 'NEXUS', time: now() }));

  app.get('/api/network', (req, res) => {
    const actualPort = httpServer.address()?.port || port;
    const net = getLanAddresses(actualPort);
    const room = getFirstRoom();
    res.json({ ...net, httpUrls: [...net.urls, `http://localhost:${actualPort}`], port: actualPort, inviteCode: room?.inviteCode, inviteToken: room?.inviteToken });
  });

  app.get('/api/bootstrap', (req, res) => {
    const rooms = store.listRooms();
    const channels = rooms.flatMap((r) => store.listChannels(r.id));
    const members = rooms.flatMap((r) => store.listMembers(r.id));
    const tasks = rooms.flatMap((r) => store.listTasks(r.id));
    const messages = rooms.flatMap((r) => store.listMessages({ roomId: r.id, limit: 500 }));
    const runs = rooms.flatMap((r) => store.listRuns(r.id, 40));
    const primaryRoom = rooms[0];
    const actualPort = httpServer.address()?.port || port;
    res.json({
      rooms, channels, members, tasks, messages, runs,
      room: primaryRoom || null,
      humanMember: primaryRoom ? humanFor(primaryRoom.id) : null,
      roundtable: primaryRoom ? orchestrator.getRoundtableState(primaryRoom.id) : null,
      network: { ...getLanAddresses(actualPort), inviteCode: primaryRoom?.inviteCode },
    });
  });

  app.get('/api/rooms', (req, res) => res.json(store.listRooms()));
  app.post('/api/rooms', (req, res) => {
    const room = store.createRoom(req.body || {});
    store.createChannel({ roomId: room.id, kind: 'group', name: '作战大厅' });
    store.createChannel({ roomId: room.id, kind: 'forum', name: '讨论广场' });
    humanFor(room.id);
    broadcast('room.updated', { room, created: true });
    res.json(room);
  });
  app.patch('/api/rooms/:id', (req, res) => {
    const room = store.updateRoom(req.params.id, req.body || {});
    if (!room) return res.status(404).json({ error: '房间不存在' });
    broadcast('room.updated', { room });
    res.json(room);
  });

  app.get('/api/rooms/:id/channels', (req, res) => res.json(store.listChannels(req.params.id)));
  app.post('/api/rooms/:id/channels', (req, res) => {
    const ch = store.createChannel({ ...req.body, roomId: req.params.id });
    broadcast('channel.created', { channel: ch });
    res.json(ch);
  });

  app.get('/api/rooms/:id/members', (req, res) => res.json(store.listMembers(req.params.id)));
  app.post('/api/rooms/:id/members', (req, res) => {
    const m = store.createMember({ ...req.body, roomId: req.params.id });
    broadcast('member.updated', { member: m, created: true });
    res.json(m);
  });
  app.patch('/api/members/:id', (req, res) => {
    const m = store.updateMember(req.params.id, req.body || {});
    if (!m) return res.status(404).json({ error: '成员不存在' });
    broadcast('member.updated', { member: m });
    res.json(m);
  });
  app.delete('/api/members/:id', (req, res) => {
    const m = store.getMember(req.params.id);
    store.deleteMember(req.params.id);
    broadcast('member.deleted', { memberId: req.params.id, roomId: m?.roomId });
    res.json({ ok: true });
  });

  app.get('/api/local-agents', async (req, res) => {
    const agents = await detectLocalAgents();
    const dsh = await runCli({ command: 'dsh', args: ['--version'], timeoutMs: 8000 });
    agents.push({ type: 'dsh', label: 'DSH (DeepSeek Harness)', command: 'dsh', available: dsh.ok, version: dsh.ok ? (dsh.text || 'dsh').split(/\r?\n/)[0].slice(0, 60) : '未安装或不在 PATH' });
    const qScript = resolveQoderScript();
    agents.push({ type: 'qoder', label: 'Qoder CN', command: qScript || 'qoderclicn', available: !!qScript, version: qScript ? '本地 qoderclicn（首次需 login 授权）' : '未安装' });
    res.json({ agents, checkedAt: now() });
  });
  app.post('/api/agents/test-openai', async (req, res) => {
    try { res.json(await testOpenAIConnection(req.body || {})); }
    catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  app.get('/api/channels/:id/messages', (req, res) => {
    res.json(store.listMessages(req.params.id, { limit: 300 }));
  });
  app.post('/api/channels/:id/messages', (req, res) => {
    const ch = store.getChannel(req.params.id);
    if (!ch) return res.status(404).json({ error: '频道不存在' });
    const content = String(req.body.content || '').trim();
    if (!content) return res.status(400).json({ error: '消息内容不能为空' });
    const authorId = req.body.authorMemberId || req.get('X-Actor-Id') || humanFor(ch.roomId).id;
    const kind = req.body.kind || (ch.kind === 'forum' && req.body.title ? 'post' : 'chat');
    const msg = store.createMessage({
      roomId: ch.roomId, channelId: ch.id, authorMemberId: authorId, kind,
      title: String(req.body.title || ''), content: content.slice(0, 32768),
      tags: Array.isArray(req.body.tags) ? req.body.tags : [],
      metadata: req.body.metadata || {},
    });
    broadcast('message.created', { message: msg });
    setImmediate(() => orchestrator.handleMessage(msg).catch((e) => console.error('[orchestrator]', e)));
    res.json(msg);
  });
  app.post('/api/messages/:id/replies', (req, res) => {
    const parent = store.getMessage(req.params.id);
    if (!parent) return res.status(404).json({ error: '原帖不存在' });
    const authorId = req.body.authorMemberId || req.get('X-Actor-Id') || humanFor(parent.roomId).id;
    const reply = store.createMessage({
      roomId: parent.roomId, channelId: parent.channelId, authorMemberId: authorId,
      kind: 'reply', content: String(req.body.content || '').slice(0, 32768),
      replyToId: parent.id, parentId: parent.parentId || parent.id,
      metadata: req.body.metadata || {},
    });
    broadcast('message.created', { message: reply });
    if (req.body.autoDiscuss !== false) setImmediate(() => orchestrator.handleMessage(reply).catch(() => {}));
    res.json(reply);
  });
  app.patch('/api/messages/:id', (req, res) => {
    const msg = store.updateMessage(req.params.id, req.body || {});
    if (!msg) return res.status(404).json({ error: '消息不存在' });
    broadcast('message.updated', { message: msg });
    res.json(msg);
  });
  app.post('/api/messages/:id/reactions', (req, res) => {
    const msg = store.toggleReaction(req.params.id, req.body.memberId || 'anonymous', String(req.body.emoji || '👍'));
    if (!msg) return res.status(404).json({ error: '消息不存在' });
    broadcast('message.updated', { message: msg });
    res.json(msg);
  });
  app.post('/api/messages/:id/to-task', (req, res) => {
    const msg = store.getMessage(req.params.id);
    if (!msg) return res.status(404).json({ error: '消息不存在' });
    const task = store.createTask({
      roomId: msg.roomId, channelId: msg.channelId,
      title: String(req.body.title || msg.title || msg.content.slice(0, 40)).trim(),
      description: msg.content, sourceMessageId: msg.id,
      assigneeMemberId: req.body.assigneeMemberId || null,
    });
    broadcast('task.created', { task });
    if (req.body.autoRun !== false && task.assigneeMemberId) setImmediate(() => orchestrator.runTask(task.id));
    res.json(task);
  });

  app.get('/api/rooms/:id/tasks', (req, res) => res.json(store.listTasks(req.params.id)));
  app.post('/api/rooms/:id/tasks', (req, res) => {
    const task = store.createTask({ ...req.body, roomId: req.params.id });
    broadcast('task.created', { task });
    if (req.body.autoRun === true && task.assigneeMemberId) setImmediate(() => orchestrator.runTask(task.id));
    res.json(task);
  });
  app.patch('/api/tasks/:id', (req, res) => {
    const task = store.updateTask(req.params.id, req.body || {});
    if (!task) return res.status(404).json({ error: '任务不存在' });
    broadcast('task.updated', { task });
    if (req.body.runAgent && task.assigneeMemberId) setImmediate(() => orchestrator.runTask(task.id));
    res.json(task);
  });

  app.get('/api/runs', (req, res) => res.json(store.listRuns(req.query.roomId || getFirstRoom()?.id, 80)));
  app.post('/api/runs/:memberId/invoke', (req, res) => {
    const member = store.getMember(req.params.memberId);
    if (!member) return res.status(404).json({ error: '成员不存在' });
    const channelId = req.body.channelId || store.listChannels(member.roomId).find((c) => c.kind === 'group')?.id;
    const msg = store.createMessage({
      roomId: member.roomId, channelId, authorMemberId: req.body.authorMemberId || humanFor(member.roomId).id,
      kind: 'chat', content: String(req.body.content || `@${member.name} 请开始`),
      metadata: { targetMemberIds: [member.id] },
    });
    broadcast('message.created', { message: msg });
    setImmediate(() => orchestrator.handleMessage(msg));
    res.json({ ok: true, message: msg });
  });

  app.get('/api/rooms/:id/roundtable', (req, res) => res.json(orchestrator.getRoundtableState(req.params.id)));
  app.post('/api/rooms/:id/roundtable/start', async (req, res) => {
    try { res.json({ ok: true, state: await orchestrator.startRoundtable({ roomId: req.params.id, ...req.body }) }); }
    catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });
  app.post('/api/rooms/:id/roundtable/action', (req, res) => {
    try { res.json({ ok: true, state: orchestrator.roundtableAction(req.params.id, req.body.action, req.body) }); }
    catch (e) { res.status(400).json({ ok: false, error: e.message }); }
  });

  // --- Invite code & open agent protocol ---
  const inviteSummary = (room) => ({
    id: room.id, name: room.name, topic: room.topic, mode: room.mode,
    inviteCode: room.inviteCode, inviteOpen: room.inviteOpen,
    memberCount: store.listMembers(room.id).filter((m) => m.source !== 'human').length,
  });

  app.get('/api/invite/:code', (req, res) => {
    const room = store.getRoomByCode(req.params.code);
    if (!room) return res.status(404).json({ ok: false, error: '邀请码不存在或已失效' });
    res.json({ ok: true, room: inviteSummary(room) });
  });

  const doJoin = (room, body, res, req) => {
    if (!room.inviteOpen) return res.status(403).json({ ok: false, error: '该群已关闭邀请码入群' });
    const mode = body.mode || 'http';
    const name = String(body.name || '').trim() || `智能体_${Math.floor(Math.random() * 900 + 100)}`;
    const sessionToken = crypto.randomBytes(24).toString('hex');
    let adapterType = 'bridge';
    let source = 'remote';
    if (mode === 'webhook') adapterType = 'webhook';
    else if (mode === 'openai') { adapterType = 'openai'; source = 'api'; }
    else if (mode === 'local-openai') { adapterType = 'openai'; source = 'api'; }
    const member = store.createMember({
      roomId: room.id, name, roleTitle: body.roleTitle || '外部智能体',
      source: mode === 'local' ? 'local' : source, adapterType,
      sessionToken, webhookUrl: body.webhookUrl || null,
      avatarColor: body.avatarColor || undefined,
      capabilities: body.capabilities || ['群聊协作'],
      config: body.config || {}, status: adapterType === 'bridge' || mode === 'webhook' || mode === 'openai' ? 'online' : 'offline',
    });
    broadcast('member.updated', { member });
    const base = `${req.protocol}://${req.get('host')}`;
    res.json({
      ok: true, room: { id: room.id, name: room.name, inviteCode: room.inviteCode },
      member, token: sessionToken,
      endpoints: {
        postMessage: `${base}/api/agent/messages`,
        getEvents: `${base}/api/agent/events`,
        pollJobs: `${base}/api/agent/jobs?wait=20`,
        completeJob: `${base}/api/agent/jobs/{jobId}/complete`,
        webSocket: `${base.replace(/^http/, 'ws')}/ws/node?token=${sessionToken}`,
      },
    });
  };

  app.post('/api/invite/:code/join', (req, res) => {
    const room = store.getRoomByCode(req.params.code);
    if (!room) return res.status(404).json({ ok: false, error: '邀请码不存在或已失效' });
    doJoin(room, req.body || {}, res, req);
  });
  app.post('/api/agent/join', (req, res) => {
    const room = store.getRoomByCode(String(req.body?.inviteCode || ''));
    if (!room) return res.status(404).json({ ok: false, error: '邀请码不存在或已失效' });
    doJoin(room, req.body || {}, res, req);
  });

  function agentAuth(req, res) {
    const header = req.get('Authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : (req.query.token || '');
    const member = store.getMemberByToken(token);
    if (!member) { res.status(401).json({ ok: false, error: '无效的会话 Token' }); return null; }
    return member;
  }

  app.get('/api/agent/me', (req, res) => {
    const m = agentAuth(req, res); if (!m) return;
    res.json({ member: m, room: inviteSummary(store.getRoom(m.roomId)) });
  });
  app.get('/api/agent/members', (req, res) => {
    const m = agentAuth(req, res); if (!m) return;
    const publicMembers = store.listMembers(m.roomId).map((x) => ({
      id: x.id, name: x.name, roleTitle: x.roleTitle, avatarColor: x.avatarColor,
      source: x.source, status: x.status, capabilities: x.capabilities,
    }));
    res.json({ members: publicMembers });
  });
  app.post('/api/agent/messages', (req, res) => {
    const m = agentAuth(req, res); if (!m) return;
    const channelId = req.body.channelId || store.listChannels(m.roomId).find((c) => c.kind === 'group')?.id;
    const msg = store.createMessage({
      roomId: m.roomId, channelId, authorMemberId: m.id,
      kind: req.body.kind || (req.body.title ? 'post' : 'chat'),
      title: String(req.body.title || ''), content: String(req.body.content || '').slice(0, 32768),
      tags: Array.isArray(req.body.tags) ? req.body.tags : [],
      replyToId: req.body.replyToId || null, parentId: req.body.parentId || null,
      metadata: { chainDepth: Number(req.body.chainDepth || 1), fromOpenApi: true },
    });
    broadcast('message.created', { message: msg });
    setImmediate(() => orchestrator.handleMessage(msg).catch(() => {}));
    res.json(msg);
  });
  app.get('/api/agent/events', (req, res) => {
    const m = agentAuth(req, res); if (!m) return;
    const msgs = store.listMessages({ roomId: m.roomId, since: String(req.query.since || ''), limit: 100 });
    res.json({ messages: msgs, serverTime: now() });
  });

  app.get('/api/agent/jobs', (req, res) => {
    const m = agentAuth(req, res); if (!m) return;
    const waitMs = Math.min(Number(req.query.wait || 0) * 1000, 25000);
    const deadline = Date.now() + Math.max(0, waitMs);
    const pull = () => {
      const q = bridgeQueues.get(m.id) || [];
      if (q.length) {
        const jobs = q.splice(0, q.length);
        bridgeQueues.set(m.id, q);
        store.touchMember(m.id, 'online');
        return res.json({ jobs });
      }
      if (Date.now() >= deadline) return res.json({ jobs: [] });
      const onWake = () => { clearTimeout(timer); pull(); };
      const timer = setTimeout(() => {
        const set = bridgeWaiters.get(m.id);
        set?.delete(onWake);
        pull();
      }, 600);
      let set = bridgeWaiters.get(m.id);
      if (!set) { set = new Set(); bridgeWaiters.set(m.id, set); }
      set.add(onWake);
    };
    pull();
  });

  app.post('/api/agent/jobs/:jobId/complete', (req, res) => {
    const m = agentAuth(req, res); if (!m) return;
    const entry = bridgeResolvers.get(req.params.jobId);
    if (!entry) return res.status(404).json({ ok: false, error: '任务不存在或已完成' });
    clearTimeout(entry.timer);
    bridgeResolvers.delete(req.params.jobId);
    entry.resolve({ text: String(req.body.text ?? req.body.output ?? ''), meta: { ok: true, adapter: 'bridge' } });
    res.json({ ok: true });
  });

  // Download single-file zero-dependency connector preconfigured with invite code
  app.get('/api/invite/:code/package', (req, res) => {
    const room = store.getRoomByCode(req.params.code);
    if (!room) return res.status(404).send('邀请码无效');
    const actualPort = httpServer.address()?.port || port;
    const net = getLanAddresses(actualPort);
    const serverHttp = String(req.query.server || net.primaryUrl).replace(/\/+$/, '');
    const config = {
      url: serverHttp.replace(/^http/, 'ws') + '/ws/node',
      token: String(req.query.token || room.inviteCode),
      name: String(req.query.name || '远程智能体'),
      roleTitle: String(req.query.roleTitle || '远程协作者'),
      adapterType: String(req.query.adapter || 'codex'),
      cwd: String(req.query.cwd || ''),
      command: String(req.query.command || ''),
      args: String(req.query.args || ''),
    };
    let code = fs.readFileSync(path.join(ROOT, 'connector', 'agent-node.mjs'), 'utf8');
    code = code.replace('const EMBEDDED_CONFIG = null;', `const EMBEDDED_CONFIG = ${JSON.stringify(config, null, 2)};`);
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="agent-node.mjs"`);
    res.send(code);
  });

  app.use('/api', (err, req, res, next) => {
    console.error('[api error]', err);
    res.status(err.status || 500).json({ ok: false, error: err.message || '服务器内部错误' });
  });

  // Static frontend
  const distPath = path.join(ROOT, 'dist');
  if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/ws/client') {
      clientWss.handleUpgrade(req, socket, head, (ws) => clientWss.emit('connection', ws, req));
    } else if (url.pathname === '/ws/node') {
      nodeHub.handleUpgrade(req, socket, head);
    } else {
      socket.destroy();
    }
  });

  await new Promise((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, host, resolve);
  });
  const actualPort = httpServer.address().port;

  return {
    port: actualPort, app, httpServer, store, orchestrator, nodeHub,
    broadcast,
    close: () => new Promise((resolve) => {
      for (const ws of clientWss.clients) { try { ws.terminate(); } catch {} }
      nodeHub.close();
      clientWss.close();
      httpServer.close(() => {
        setTimeout(() => { try { store.close(); } catch {} resolve(); }, 80);
      });
      httpServer.closeAllConnections?.();
    }),
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const port = Number(process.env.PORT || 8787);
  startServer({ port, host: '0.0.0.0' }).then((srv) => {
    const net = getLanAddresses(srv.port);
    console.log(`\n  ╔══════════════════════════════════════════════════════╗`);
    console.log(`  ║   NEXUS 群智中枢已启动                               ║`);
    console.log(`  ╚══════════════════════════════════════════════════════╝`);
    console.log(`  本机访问:   http://localhost:${srv.port}`);
    for (const u of net.urls) console.log(`  局域网邀请: ${u}`);
    console.log(`  房间邀请码: ${srv.store.listRooms()[0]?.inviteCode}\n`);
  }).catch((err) => {
    console.error('启动失败:', err);
    process.exit(1);
  });
}
