import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const JOIN_HTML_PATH = path.resolve(__dirname, '..', 'public', 'join.html');

const PUBLIC_MEMBER_FIELDS = (m) => ({
  id: m.id,
  name: m.name,
  roleTitle: m.roleTitle,
  avatarColor: m.avatarColor,
  source: m.source,
  status: m.status,
});

export function registerGuestRoutes(app, { store, broadcast, orchestrator }) {
  // In-memory rate limit buckets: memberId -> timestamps (ms)
  const rateBuckets = new Map();

  function getDefaultGroupChannel(roomId) {
    const channels = store.listChannels(roomId);
    const group = channels.find((c) => c.kind === 'group');
    if (group) return group;
    return store.createChannel({ roomId, kind: 'group', name: '群聊大厅' });
  }

  function guestAuth(req, res) {
    const header = req.get('Authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const member = token ? store.getMemberByToken(token) : null;
    if (!member || member.config?.isGuest !== true) {
      res.status(401).json({ ok: false, error: '无效的访客凭证，请重新加入群聊' });
      return null;
    }
    return member;
  }

  app.get('/join/:code', (req, res) => {
    res.type('html').send(fs.readFileSync(JOIN_HTML_PATH, 'utf8'));
  });

  app.post('/api/invite/:code/guest', (req, res) => {
    const room = store.getRoomByCode(req.params.code);
    if (!room) return res.status(404).json({ ok: false, error: '邀请码不存在或已失效' });
    if (room.inviteOpen === false) return res.status(403).json({ ok: false, error: '该群已关闭邀请码入群' });

    const trimmed = String(req.body?.nickname ?? '').trim().slice(0, 24);
    const nickname = trimmed || `访客${crypto.randomInt(1000, 10000)}`;
    const sessionToken = crypto.randomBytes(24).toString('hex');

    const member = store.createMember({
      roomId: room.id,
      name: nickname,
      roleTitle: '网页访客',
      source: 'human',
      adapterType: 'human',
      avatarColor: '#60A5FA',
      status: 'online',
      sessionToken,
      config: { isGuest: true },
      capabilities: ['群聊发言'],
    });

    const channel = getDefaultGroupChannel(room.id);

    try { broadcast?.('member.updated', { member, created: true }); } catch {}

    const sysMsg = store.createMessage({
      roomId: room.id,
      channelId: channel.id,
      authorMemberId: null,
      kind: 'system',
      content: `👋 ${nickname} 加入了群聊`,
    });
    try { broadcast?.('message.created', { message: sysMsg }); } catch {}

    res.json({
      ok: true,
      token: sessionToken,
      member,
      room: { id: room.id, name: room.name, topic: room.topic, inviteCode: room.inviteCode },
      channelId: channel.id,
    });
  });

  app.get('/api/guest/events', (req, res) => {
    const m = guestAuth(req, res);
    if (!m) return;
    const since = String(req.query.since || '').trim();
    let messages = store.listMessages({ roomId: m.roomId, limit: 150 });
    if (since) messages = messages.filter((msg) => msg.createdAt > since);
    const members = store.listMembers(m.roomId).map(PUBLIC_MEMBER_FIELDS);
    res.json({ messages, members, serverTime: new Date().toISOString() });
  });

  app.post('/api/guest/messages', (req, res) => {
    const m = guestAuth(req, res);
    if (!m) return;

    const content = String(req.body?.content ?? '').trim().slice(0, 8000);
    if (!content) return res.status(400).json({ ok: false, error: '消息内容不能为空' });

    const nowMs = Date.now();
    const windowMs = 60_000;
    const history = (rateBuckets.get(m.id) || []).filter((t) => nowMs - t < windowMs);
    if (history.length >= 20) {
      rateBuckets.set(m.id, history);
      return res.status(429).json({ ok: false, error: '发言太频繁，请稍后再试' });
    }
    history.push(nowMs);
    rateBuckets.set(m.id, history);

    const channel = getDefaultGroupChannel(m.roomId);
    const msg = store.createMessage({
      roomId: m.roomId,
      channelId: channel.id,
      authorMemberId: m.id,
      kind: 'chat',
      content,
      metadata: { fromGuest: true },
    });

    try { broadcast?.('message.created', { message: msg }); } catch {}
    if (orchestrator && typeof orchestrator.handleMessage === 'function') {
      setImmediate(() => { Promise.resolve(orchestrator.handleMessage(msg)).catch((e) => console.error('[nexus async]', e)); });
    }

    res.json(msg);
  });
}
