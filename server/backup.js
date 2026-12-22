import { uid } from './db.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const badRequest = (msg) => { const e = new Error(msg); e.status = 400; return e; };

export function registerBackupRoutes(app, { store, broadcast, hasAdmin }) {
  const requireAdmin = (req, res) => {
    if (typeof hasAdmin === 'function' && !hasAdmin(req)) {
      res.status(403).json({ ok: false, error: '需要管理权限，请在本机控制台操作或提供管理令牌' });
      return false;
    }
    return true;
  };

  app.get('/api/backup', (req, res) => {
    if (!requireAdmin(req, res)) return;
    const rooms = store.listRooms();
    const payload = {
      format: 'nexus-backup', version: '2.0.0', exportedAt: new Date().toISOString(),
      rooms, channels: rooms.flatMap((r) => store.listChannels(r.id)),
      members: rooms.flatMap((r) => store.listMembers(r.id)),
      messages: rooms.flatMap((r) => store.listMessages({ roomId: r.id, limit: 500 })),
      tasks: rooms.flatMap((r) => store.listTasks(r.id)),
      memory: Object.fromEntries(rooms.map((r) => [r.id, store.getSetting(`room_memory:${r.id}`) || { announcement: '', facts: [] }])),
    };
    res.setHeader('Content-Disposition', `attachment; filename="nexus-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(payload);
  });

  app.post('/api/backup/import', (req, res, next) => {
    if (!requireAdmin(req, res)) return;
    let room;
    try {
      const b = req.body || {};
      if (!isObj(b) || !Array.isArray(b.rooms) || !Array.isArray(b.channels)) throw badRequest('备份文件格式不正确（缺少 rooms/channels）');
      const srcRoom = b.rooms.find(isObj);
      if (!srcRoom) throw badRequest('备份文件中没有有效房间');

      store.db.exec('BEGIN IMMEDIATE');
      try {
        room = store.createRoom({ name: `${srcRoom.name || '导入空间'}（恢复）`, topic: srcRoom.topic || '', mode: srcRoom.mode === 'roundtable' ? 'roundtable' : 'focus' });
        const chMap = new Map();
        for (const c of b.channels.filter((c) => isObj(c) && c.roomId === srcRoom.id)) {
          const nc = store.createChannel({ roomId: room.id, kind: c.kind === 'forum' ? 'forum' : 'group', name: c.name, description: c.description });
          chMap.set(c.id, nc.id);
        }
        const mMap = new Map();
        for (const m of (Array.isArray(b.members) ? b.members : []).filter((m) => isObj(m) && m.roomId === srcRoom.id)) {
          const nm = store.createMember({
            roomId: room.id, name: m.name, roleTitle: m.roleTitle, avatarColor: m.avatarColor,
            source: m.source === 'remote' ? 'demo' : (m.source || 'demo'),
            adapterType: m.source === 'remote' ? 'demo' : (m.adapterType || 'demo'),
            status: 'online',
            capabilities: Array.isArray(m.capabilities) ? m.capabilities : [], config: isObj(m.config) && m.source !== 'api' ? m.config : {},
          });
          mMap.set(m.id, nm.id);
        }
        const firstCh = store.listChannels(room.id)[0];
        const msgs = (Array.isArray(b.messages) ? b.messages : []).filter((m) => isObj(m) && m.roomId === srcRoom.id).slice(0, 2000);
        for (const msg of msgs) {
          store.createMessage({
            roomId: room.id, channelId: chMap.get(msg.channelId) || firstCh?.id || '',
            authorMemberId: mMap.get(msg.authorMemberId) || null, kind: msg.kind || 'chat',
            title: msg.title || '', content: msg.content || '', tags: Array.isArray(msg.tags) ? msg.tags : [], pinned: !!msg.pinned,
          });
        }
        for (const t of (Array.isArray(b.tasks) ? b.tasks : []).filter((t) => isObj(t) && t.roomId === srcRoom.id)) {
          store.createTask({
            roomId: room.id, channelId: chMap.get(t.channelId) || null, title: t.title,
            description: t.description || '', assigneeMemberId: mMap.get(t.assigneeMemberId) || null,
            status: t.status || 'todo', priority: t.priority || 'medium', result: t.result || '',
          });
        }
        if (isObj(b.memory) && b.memory[srcRoom.id]) store.setSetting(`room_memory:${room.id}`, b.memory[srcRoom.id]);
        store.db.exec('COMMIT');
      } catch (err) {
        try { store.db.exec('ROLLBACK'); } catch {}
        err.status = err.status || 400;
        throw err;
      }
    } catch (err) {
      err.status = err.status || 400;
      return next(err);
    }

    broadcast('room.updated', { room, created: true });
    for (const c of store.listChannels(room.id)) broadcast('channel.created', { channel: c });
    res.json({ ok: true, room, roomId: room.id });
  });
}
