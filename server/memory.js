import { uid } from './db.js';

export function getRoomMemory(store, roomId) {
  const mem = store.getSetting('room_memory:' + roomId);
  if (!mem || typeof mem !== 'object') return { announcement: '', facts: [] };
  return {
    announcement: typeof mem.announcement === 'string' ? mem.announcement : '',
    facts: Array.isArray(mem.facts) ? mem.facts : [],
  };
}

export function formatMemoryPrompt(mem) {
  if (!mem) return '';
  const announcement = typeof mem.announcement === 'string' ? mem.announcement.trim() : '';
  const facts = Array.isArray(mem.facts) ? mem.facts.filter((f) => f && (f.title || f.content)) : [];
  if (!announcement && !facts.length) return '';
  const lines = ['', '【群共享记忆与公告】'];
  if (announcement) lines.push(`群公告：${announcement}`);
  if (facts.length) {
    lines.push('已确认共识/决策：');
    for (const f of facts) lines.push(`- ${String(f.title || '').trim()}：${String(f.content || '').trim()}`);
  }
  return '\n\n' + lines.slice(1).join('\n').slice(0, 1970);
}

export function registerMemoryRoutes(app, { store, broadcast }) {
  app.get('/api/rooms/:id/memory', (req, res) => {
    const room = store.getRoom(req.params.id);
    if (!room) return res.status(404).json({ ok: false, error: '房间不存在' });
    res.json({ ok: true, memory: getRoomMemory(store, room.id) });
  });

  app.put('/api/rooms/:id/memory', (req, res) => {
    const room = store.getRoom(req.params.id);
    if (!room) return res.status(404).json({ ok: false, error: '房间不存在' });
    const body = req.body || {};
    const announcement = (typeof body.announcement === 'string' ? body.announcement : '').slice(0, 1500);
    const rawFacts = Array.isArray(body.facts) ? body.facts : [];
    const nowIso = new Date().toISOString();
    const facts = rawFacts
      .map((f) => ({
        id: f && typeof f.id === 'string' && f.id ? f.id : uid('fact'),
        title: String(f?.title ?? '').slice(0, 120),
        content: String(f?.content ?? '').slice(0, 2000),
        updatedAt: nowIso,
      }))
      .filter((f) => f.title.trim() || f.content.trim())
      .slice(0, 50);
    const clean = { announcement, facts };
    store.setSetting('room_memory:' + room.id, clean);
    broadcast?.('memory.updated', { roomId: room.id, memory: clean });
    res.json({ ok: true, memory: clean });
  });
}
