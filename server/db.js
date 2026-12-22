import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const AVATAR_COLORS = ['#C4F35B', '#5EEAD4', '#A78BFA', '#FB923C', '#F472B6', '#60A5FA', '#FBBF24', '#34D399'];

export const uid = (prefix = 'id') => `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
export const now = () => new Date().toISOString();

export function makeInviteCode() {
  let s = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return `NX-${s}`;
}

const parseJson = (v, fallback) => {
  if (v == null || v === '') return fallback;
  try { return JSON.parse(v); } catch { return fallback; }
};
const str = (v) => (v == null ? '' : String(v));
const bool = (v) => (v ? 1 : 0);

export function createDatabase(filePath = 'data/nexus.db') {
  if (filePath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  }
  const db = new DatabaseSync(filePath);
  if (filePath !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      topic TEXT NOT NULL DEFAULT '',
      mode TEXT NOT NULL DEFAULT 'focus',
      invite_token TEXT NOT NULL,
      invite_code TEXT NOT NULL UNIQUE,
      invite_open INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS channels (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'group',
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      node_id TEXT,
      name TEXT NOT NULL,
      role_title TEXT NOT NULL DEFAULT '',
      avatar_color TEXT NOT NULL DEFAULT '#C4F35B',
      source TEXT NOT NULL DEFAULT 'local',
      adapter_type TEXT NOT NULL DEFAULT 'custom',
      session_token TEXT,
      webhook_url TEXT,
      config_json TEXT NOT NULL DEFAULT '{}',
      capabilities_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'offline',
      last_seen_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_members_room ON members(room_id);
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      author_member_id TEXT,
      kind TEXT NOT NULL DEFAULT 'chat',
      title TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      reply_to_id TEXT,
      parent_id TEXT,
      pinned INTEGER NOT NULL DEFAULT 0,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_messages_channel ON messages(channel_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_messages_room ON messages(room_id, created_at);
    CREATE TABLE IF NOT EXISTS reactions (
      message_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      emoji TEXT NOT NULL,
      PRIMARY KEY (message_id, member_id, emoji)
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      channel_id TEXT,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      assignee_member_id TEXT,
      status TEXT NOT NULL DEFAULT 'todo',
      priority TEXT NOT NULL DEFAULT 'medium',
      source_message_id TEXT,
      result TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_tasks_room ON tasks(room_id);
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      task_id TEXT,
      message_id TEXT,
      member_id TEXT NOT NULL,
      trigger_type TEXT NOT NULL DEFAULT 'mention',
      status TEXT NOT NULL DEFAULT 'queued',
      prompt TEXT NOT NULL DEFAULT '',
      output TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      started_at TEXT,
      finished_at TEXT,
      duration_ms INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_runs_room ON runs(room_id);
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL
    );
  `);

  const mapRoom = (r) => r && ({
    id: r.id, name: r.name, topic: r.topic, mode: r.mode,
    inviteToken: r.invite_token, inviteCode: r.invite_code,
    inviteOpen: !!r.invite_open, createdAt: r.created_at,
  });
  const mapChannel = (r) => r && ({
    id: r.id, roomId: r.room_id, kind: r.kind, name: r.name,
    description: r.description, createdAt: r.created_at,
  });
  const mapMember = (r, includeSecret = false) => {
    if (!r) return null;
    const config = parseJson(r.config_json, {});
    if (!includeSecret && config.apiKey) config.apiKey = '••••••••';
    return {
      id: r.id, roomId: r.room_id, nodeId: r.node_id, name: r.name,
      roleTitle: r.role_title, avatarColor: r.avatar_color, source: r.source,
      adapterType: r.adapter_type, webhookUrl: r.webhook_url || '',
      config, capabilities: parseJson(r.capabilities_json, []),
      status: r.status, lastSeenAt: r.last_seen_at, createdAt: r.created_at,
    };
  };
  const mapMessage = (r) => {
    if (!r) return null;
    const reactions = db.prepare('SELECT emoji, COUNT(*) as count FROM reactions WHERE message_id = ? GROUP BY emoji ORDER BY emoji').all(r.id)
      .map((x) => ({ emoji: x.emoji, count: x.count }));
    const author = r.author_member_id ? mapMember(db.prepare('SELECT * FROM members WHERE id = ?').get(r.author_member_id)) : null;
    return {
      id: r.id, roomId: r.room_id, channelId: r.channel_id,
      authorMemberId: r.author_member_id, author,
      kind: r.kind, title: r.title, content: r.content,
      tags: parseJson(r.tags_json, []), replyToId: r.reply_to_id,
      parentId: r.parent_id, pinned: !!r.pinned,
      metadata: parseJson(r.metadata_json, {}), reactions, createdAt: r.created_at,
    };
  };
  const mapTask = (r) => r && ({
    id: r.id, roomId: r.room_id, channelId: r.channel_id, title: r.title,
    description: r.description, assigneeMemberId: r.assignee_member_id,
    assignee: r.assignee_member_id ? mapMember(db.prepare('SELECT * FROM members WHERE id = ?').get(r.assignee_member_id)) : null,
    status: r.status, priority: r.priority, sourceMessageId: r.source_message_id,
    result: r.result, createdAt: r.created_at, updatedAt: r.updated_at,
  });
  const mapRun = (r) => r && ({
    id: r.id, roomId: r.room_id, taskId: r.task_id, messageId: r.message_id,
    memberId: r.member_id, triggerType: r.trigger_type, status: r.status,
    prompt: r.prompt, output: r.output, error: r.error,
    startedAt: r.started_at, finishedAt: r.finished_at, durationMs: r.duration_ms,
  });

  return {
    db,
    close: () => db.close(),
    listRooms: () => db.prepare('SELECT * FROM rooms ORDER BY created_at ASC').all().map(mapRoom),
    getRoom: (id) => mapRoom(db.prepare('SELECT * FROM rooms WHERE id = ?').get(id)),
    getRoomByCode: (code) => mapRoom(db.prepare('SELECT * FROM rooms WHERE upper(invite_code) = upper(?) OR invite_token = ?').get(code, code)),
    createRoom(data = {}) {
      const id = data.id || uid('room');
      const code = data.inviteCode || makeInviteCode();
      db.prepare(`INSERT INTO rooms (id, name, topic, mode, invite_token, invite_code, invite_open, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
        id, str(data.name) || '新建群聊空间', str(data.topic), data.mode === 'roundtable' ? 'roundtable' : 'focus',
        data.inviteToken || crypto.randomBytes(24).toString('hex'), code,
        data.inviteOpen === false ? 0 : 1, now(),
      );
      return mapRoom(db.prepare('SELECT * FROM rooms WHERE id = ?').get(id));
    },
    updateRoom(id, patch = {}) {
      const cur = mapRoom(db.prepare('SELECT * FROM rooms WHERE id = ?').get(id));
      if (!cur) return null;
      const code = patch.inviteCode || cur.inviteCode;
      db.prepare(`UPDATE rooms SET name=?, topic=?, mode=?, invite_token=?, invite_code=?, invite_open=? WHERE id=?`).run(
        patch.name ?? cur.name, patch.topic ?? cur.topic, patch.mode ?? cur.mode,
        patch.inviteToken ?? cur.inviteToken, code,
        (patch.inviteOpen ?? cur.inviteOpen) ? 1 : 0, id,
      );
      return this.getRoom(id);
    },
    listChannels: (roomId) => db.prepare('SELECT * FROM channels WHERE room_id = ? ORDER BY created_at ASC').all(roomId).map(mapChannel),
    getChannel: (id) => mapChannel(db.prepare('SELECT * FROM channels WHERE id = ?').get(id)),
    createChannel(data = {}) {
      const id = data.id || uid('ch');
      db.prepare('INSERT INTO channels (id, room_id, kind, name, description, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        id, data.roomId, data.kind === 'forum' ? 'forum' : 'group', str(data.name) || '新频道', str(data.description), now(),
      );
      return mapChannel(db.prepare('SELECT * FROM channels WHERE id = ?').get(id));
    },
    listMembers: (roomId) => db.prepare('SELECT * FROM members WHERE room_id = ? ORDER BY created_at ASC').all(roomId).map((r) => mapMember(r)),
    getMember: (id, includeSecret = false) => mapMember(db.prepare('SELECT * FROM members WHERE id = ?').get(id), includeSecret),
    getMemberByToken: (token) => mapMember(db.prepare('SELECT * FROM members WHERE session_token = ?').get(token)),
    findMemberByName: (roomId, name) => mapMember(db.prepare('SELECT * FROM members WHERE room_id = ? AND lower(name) = lower(?)').get(roomId, name)),
    createMember(data = {}) {
      const id = data.id || uid('m');
      const color = data.avatarColor || AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
      db.prepare(`INSERT INTO members (id, room_id, node_id, name, role_title, avatar_color, source, adapter_type, session_token, webhook_url, config_json, capabilities_json, status, last_seen_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        id, data.roomId, data.nodeId || null, str(data.name) || 'Agent', str(data.roleTitle), color,
        data.source || 'local', data.adapterType || 'custom', data.sessionToken || null, data.webhookUrl || null,
        JSON.stringify(data.config || {}), JSON.stringify(data.capabilities || []),
        data.status || 'online', now(), now(),
      );
      return mapMember(db.prepare('SELECT * FROM members WHERE id = ?').get(id));
    },
    updateMember(id, patch = {}) {
      const row = db.prepare('SELECT * FROM members WHERE id = ?').get(id);
      if (!row) return null;
      let config = parseJson(row.config_json, {});
      if (patch.config) {
        config = { ...config, ...patch.config };
        if (patch.config.apiKey === '••••••••') config.apiKey = parseJson(row.config_json, {}).apiKey;
      }
      db.prepare(`UPDATE members SET node_id=?, name=?, role_title=?, avatar_color=?, source=?, adapter_type=?, webhook_url=?, config_json=?, capabilities_json=?, status=?, last_seen_at=? WHERE id=?`).run(
        patch.nodeId !== undefined ? patch.nodeId : row.node_id,
        patch.name ?? row.name, patch.roleTitle ?? row.role_title,
        patch.avatarColor ?? row.avatar_color, patch.source ?? row.source,
        patch.adapterType ?? row.adapter_type,
        patch.webhookUrl !== undefined ? patch.webhookUrl : row.webhook_url,
        JSON.stringify(config),
        JSON.stringify(patch.capabilities ?? parseJson(row.capabilities_json, [])),
        patch.status ?? row.status,
        patch.lastSeenAt !== undefined ? patch.lastSeenAt : now(), id,
      );
      return mapMember(db.prepare('SELECT * FROM members WHERE id = ?').get(id));
    },
    touchMember(id, status = 'online', nodeId) {
      if (nodeId !== undefined) {
        db.prepare('UPDATE members SET status = ?, last_seen_at = ?, node_id = ? WHERE id = ?').run(status, now(), nodeId, id);
      } else {
        db.prepare('UPDATE members SET status = ?, last_seen_at = ? WHERE id = ?').run(status, now(), id);
      }
      return mapMember(db.prepare('SELECT * FROM members WHERE id = ?').get(id));
    },
    deleteMember(id) {
      db.prepare('DELETE FROM members WHERE id = ?').run(id);
    },
    listMessages(channelIdOrOpts, opts = {}) {
      let channelId = channelIdOrOpts;
      if (typeof channelIdOrOpts === 'object') { opts = channelIdOrOpts; channelId = opts.channelId; }
      const limit = Math.min(opts.limit || 200, 500);
      let rows;
      if (opts.since) {
        rows = db.prepare('SELECT * FROM messages WHERE room_id = ? AND created_at > ? ORDER BY created_at ASC LIMIT ?').all(opts.roomId, opts.since, limit);
      } else if (opts.roomId) {
        rows = db.prepare('SELECT * FROM messages WHERE room_id = ? ORDER BY created_at DESC LIMIT ?').all(opts.roomId, limit).reverse();
      } else {
        rows = db.prepare('SELECT * FROM messages WHERE channel_id = ? ORDER BY created_at DESC LIMIT ?').all(channelId, limit).reverse();
      }
      return rows.map(mapMessage);
    },
    getMessage: (id) => mapMessage(db.prepare('SELECT * FROM messages WHERE id = ?').get(id)),
    createMessage(data = {}) {
      const id = data.id || uid('msg');
      db.prepare(`INSERT INTO messages (id, room_id, channel_id, author_member_id, kind, title, content, tags_json, reply_to_id, parent_id, pinned, metadata_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        id, data.roomId, data.channelId, data.authorMemberId || null, data.kind || 'chat',
        str(data.title), str(data.content), JSON.stringify(data.tags || []),
        data.replyToId || null, data.parentId || null, bool(data.pinned),
        JSON.stringify(data.metadata || {}), data.createdAt || now(),
      );
      return mapMessage(db.prepare('SELECT * FROM messages WHERE id = ?').get(id));
    },
    updateMessage(id, patch = {}) {
      const r = db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
      if (!r) return null;
      db.prepare(`UPDATE messages SET content=?, title=?, pinned=?, metadata_json=?, tags_json=? WHERE id=?`).run(
        patch.content ?? r.content, patch.title ?? r.title,
        patch.pinned !== undefined ? bool(patch.pinned) : r.pinned,
        JSON.stringify(patch.metadata ?? parseJson(r.metadata_json, {})),
        JSON.stringify(patch.tags ?? parseJson(r.tags_json, [])), id,
      );
      return mapMessage(db.prepare('SELECT * FROM messages WHERE id = ?').get(id));
    },
    toggleReaction(messageId, memberId, emoji) {
      const ex = db.prepare('SELECT 1 FROM reactions WHERE message_id=? AND member_id=? AND emoji=?').get(messageId, memberId, emoji);
      if (ex) db.prepare('DELETE FROM reactions WHERE message_id=? AND member_id=? AND emoji=?').run(messageId, memberId, emoji);
      else db.prepare('INSERT INTO reactions (message_id, member_id, emoji) VALUES (?, ?, ?)').run(messageId, memberId, emoji);
      return mapMessage(db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId));
    },
    listTasks: (roomId) => db.prepare('SELECT * FROM tasks WHERE room_id = ? ORDER BY updated_at DESC').all(roomId).map(mapTask),
    getTask: (id) => mapTask(db.prepare('SELECT * FROM tasks WHERE id = ?').get(id)),
    createTask(data = {}) {
      const id = data.id || uid('task');
      const t = now();
      db.prepare(`INSERT INTO tasks (id, room_id, channel_id, title, description, assignee_member_id, status, priority, source_message_id, result, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        id, data.roomId, data.channelId || null, str(data.title) || '未命名任务', str(data.description),
        data.assigneeMemberId || null, data.status || 'todo', data.priority || 'medium',
        data.sourceMessageId || null, str(data.result), t, t,
      );
      return mapTask(db.prepare('SELECT * FROM tasks WHERE id = ?').get(id));
    },
    updateTask(id, patch = {}) {
      const r = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
      if (!r) return null;
      db.prepare(`UPDATE tasks SET title=?, description=?, assignee_member_id=?, status=?, priority=?, result=?, channel_id=?, updated_at=? WHERE id=?`).run(
        patch.title ?? r.title, patch.description ?? r.description,
        patch.assigneeMemberId !== undefined ? patch.assigneeMemberId : r.assignee_member_id,
        patch.status ?? r.status, patch.priority ?? r.priority, patch.result ?? r.result,
        patch.channelId !== undefined ? patch.channelId : r.channel_id, now(), id,
      );
      return mapTask(db.prepare('SELECT * FROM tasks WHERE id = ?').get(id));
    },
    listRuns: (roomId, limit = 60) => db.prepare('SELECT * FROM runs WHERE room_id = ? ORDER BY started_at DESC, rowid DESC LIMIT ?').all(roomId, limit).map(mapRun),
    getRun: (id) => mapRun(db.prepare('SELECT * FROM runs WHERE id = ?').get(id)),
    createRun(data = {}) {
      const id = data.id || uid('run');
      db.prepare(`INSERT INTO runs (id, room_id, task_id, message_id, member_id, trigger_type, status, prompt, output, error, started_at, finished_at, duration_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        id, data.roomId, data.taskId || null, data.messageId || null, data.memberId,
        data.triggerType || 'mention', data.status || 'queued', str(data.prompt),
        str(data.output), str(data.error), data.startedAt || now(), data.finishedAt || null, data.durationMs || 0,
      );
      return mapRun(db.prepare('SELECT * FROM runs WHERE id = ?').get(id));
    },
    updateRun(id, patch = {}) {
      const r = db.prepare('SELECT * FROM runs WHERE id = ?').get(id);
      if (!r) return null;
      db.prepare(`UPDATE runs SET status=?, output=?, error=?, started_at=?, finished_at=?, duration_ms=? WHERE id=?`).run(
        patch.status ?? r.status, patch.output ?? r.output, patch.error ?? r.error,
        patch.startedAt ?? r.started_at, patch.finishedAt !== undefined ? patch.finishedAt : r.finished_at,
        patch.durationMs ?? r.duration_ms, id,
      );
      return mapRun(db.prepare('SELECT * FROM runs WHERE id = ?').get(id));
    },
    getSetting(key) {
      const r = db.prepare('SELECT value_json FROM settings WHERE key = ?').get(key);
      return r ? parseJson(r.value_json, null) : null;
    },
    setSetting(key, value) {
      db.prepare('INSERT INTO settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json')
        .run(key, JSON.stringify(value));
    },
  };
}
