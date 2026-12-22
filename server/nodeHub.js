import { WebSocketServer, WebSocket } from 'ws';
import crypto from 'node:crypto';
import { now } from './db.js';

export function attachNodeHub(httpServer, { store, broadcast, logger = console }) {
  const wss = new WebSocketServer({ noServer: true });
  const socketsByMember = new Map(); // memberId -> ws
  const clientsBySocket = new Map(); // ws -> { memberIds: Set, roomId }
  const pendingRuns = new Map(); // runId -> { resolve, timer, ws, streamed }
  let closed = false;

  function resolveAuthToken(token) {
    if (!token) return null;
    for (const r of store.listRooms()) {
      if (r.inviteToken === token || r.inviteCode.toUpperCase() === String(token).toUpperCase()) {
        return { room: store.getRoom(r.id) };
      }
    }
    const member = store.getMemberByToken(token);
    if (member) return { member, room: store.getRoom(member.roomId) };
    return null;
  }

  function handleUpgrade(req, socket, head) {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/ws/node') return false;
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    return true;
  }

  wss.on('connection', (ws, req) => {
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    const url = new URL(req.url, 'http://localhost');
    const queryToken = url.searchParams.get('token');
    clientsBySocket.set(ws, { memberIds: new Set(), roomId: null, authed: false });

    const auth = queryToken ? resolveAuthToken(queryToken) : null;
    if (auth) {
      ws._auth = auth;
      const meta = clientsBySocket.get(ws);
      meta.authed = true;
      meta.roomId = auth.room.id;
      if (auth.member) bindMember(ws, auth.member, null);
    }

    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      const meta = clientsBySocket.get(ws);
      if (msg.type === 'auth' && !meta.authed) {
        const a = resolveAuthToken(msg.token);
        if (!a) { ws.close(4401, 'Invalid invite code or token'); return; }
        ws._auth = a;
        meta.authed = true;
        meta.roomId = a.room.id;
        return;
      }
      if (!meta.authed) { ws.close(4401, 'Auth required'); return; }

      if (msg.type === 'node.register') {
        const info = ws._auth;
        let member;
        if (info.member) {
          member = store.updateMember(info.member.id, {
            name: msg.name || info.member.name,
            status: 'online',
            nodeId: `node_${crypto.randomBytes(6).toString('hex')}`,
            config: { ...info.member.config, connectorCwd: msg.cwd || info.member.config?.connectorCwd, adapterDetail: msg.adapterType || info.member.adapterType },
            capabilities: msg.capabilities || info.member.capabilities,
          });
        } else {
          const prevNodeId = meta.nodeId;
          let existing = store.listMembers(info.room.id).find((m) => m.source === 'remote' && m.name === (msg.name || '') && (m.nodeId === prevNodeId || msg.reuse === true));
          if (existing) {
            const boundWs = socketsByMember.get(existing.id);
            if (boundWs && boundWs !== ws && boundWs.readyState === WebSocket.OPEN) existing = undefined;
          }
          const nodeId = meta.nodeId || `node_${crypto.randomBytes(6).toString('hex')}`;
          meta.nodeId = nodeId;
          if (existing) {
            member = store.updateMember(existing.id, { status: 'online', nodeId, adapterType: msg.adapterType || existing.adapterType, roleTitle: msg.roleTitle || existing.roleTitle, config: { ...(existing.config || {}), ...(msg.config || {}) } });
          } else {
            member = store.createMember({
              roomId: info.room.id, nodeId, name: msg.name || '远程智能体',
              roleTitle: msg.roleTitle || '远程协作者', source: 'remote',
              adapterType: msg.adapterType || 'custom', status: 'online',
              capabilities: msg.capabilities || ['代码协作', '远程执行'],
              config: { ...(msg.config || {}), connectorCwd: msg.cwd },
            });
          }
        }
        bindMember(ws, member, msg.name);
        safeSend(ws, { type: 'node.registered', memberId: member.id, roomId: member.roomId, inviteCode: info.room.inviteCode });
        return;
      }

      if (msg.type === 'node.heartbeat' || msg.type === 'ping') {
        for (const id of meta.memberIds) store.touchMember(id, 'online');
        safeSend(ws, { type: 'pong', ts: now() });
        return;
      }

      if (msg.type === 'run.output') {
        const p = pendingRuns.get(msg.runId);
        if (p && p.ws === ws) {
          p.streamed = (p.streamed || '') + (msg.delta || '');
          broadcast('run.output', { runId: msg.runId, memberId: msg.memberId, delta: msg.delta || '' });
        }
        return;
      }

      if (msg.type === 'run.result' || msg.type === 'run.error') {
        const p = pendingRuns.get(msg.runId);
        if (p && p.ws === ws) {
          clearTimeout(p.timer);
          pendingRuns.delete(msg.runId);
          const text = msg.text || msg.error || p.streamed || '';
          p.resolve({ text, meta: { ok: msg.type === 'run.result', adapter: 'remote', error: msg.error } });
        }
      }
    });

    ws.on('close', () => {
      const meta = clientsBySocket.get(ws);
      if (meta && !closed) {
        for (const memberId of meta.memberIds) {
          if (socketsByMember.get(memberId) === ws) {
            socketsByMember.delete(memberId);
            store.touchMember(memberId, 'offline');
            broadcast('member.updated', { member: store.getMember(memberId) });
          }
        }
      }
      for (const [runId, p] of pendingRuns) {
        if (p.ws === ws) {
          clearTimeout(p.timer);
          pendingRuns.delete(runId);
          p.resolve({ text: '远程节点连接已断开，本次执行终止。', meta: { ok: false, error: '节点离线' } });
        }
      }
      clientsBySocket.delete(ws);
    });

    safeSend(ws, { type: 'hello', authenticated: !!clientsBySocket.get(ws)?.authed });
  });

  function bindMember(ws, member, fallbackName) {
    const meta = clientsBySocket.get(ws);
    meta.memberIds.add(member.id);
    socketsByMember.set(member.id, ws);
    const updated = store.updateMember(member.id, { status: 'online', source: 'remote' });
    broadcast('member.updated', { member: updated });
  }

  const hb = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) { ws.terminate(); continue; }
      ws.isAlive = false;
      try { ws.ping(); } catch {}
    }
  }, 30000);

  function invokeRemote(member, prompt, context = {}, onToken) {
    const ws = socketsByMember.get(member.id);
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return Promise.resolve({ text: '远程节点当前不在线，请确认对方电脑上的接入器仍在运行。', meta: { ok: false } });
    }
    const runId = context.runId || `rr_${crypto.randomBytes(8).toString('hex')}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingRuns.delete(runId);
        resolve({ text: '远程智能体响应超时（180s）。', meta: { ok: false } });
      }, 180000);
      pendingRuns.set(runId, { resolve, timer, ws, streamed: '' });
      safeSend(ws, {
        type: 'agent.invoke', runId, memberId: member.id, prompt,
        context: { systemPrompt: context.systemPrompt, history: context.history || [] },
      });
    });
  }

  function getOnlineNodes() {
    return [...socketsByMember.keys()];
  }

  return {
    wss,
    handleUpgrade,
    invokeRemote,
    hasMember: (memberId) => socketsByMember.has(memberId),
    getOnlineNodes,
    close: () => {
      closed = true;
      clearInterval(hb);
      for (const ws of wss.clients) try { ws.terminate(); } catch {}
      wss.close();
    },
  };
}

function safeSend(ws, data) {
  if (ws.readyState === WebSocket.OPEN) {
    try { ws.send(JSON.stringify(data)); } catch {}
  }
}
