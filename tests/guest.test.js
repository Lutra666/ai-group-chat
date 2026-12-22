import { describe, it, expect, afterEach } from 'vitest';
import { startServer } from '../server/index.js';

const servers = [];

async function makeServer() {
  const srv = await startServer({ port: 0, host: '127.0.0.1', dbPath: ':memory:', seedDemo: true });
  servers.push(srv);
  const base = `http://127.0.0.1:${srv.port}`;
  const room = srv.store.listRooms()[0];
  return { srv, base, room };
}

afterEach(async () => {
  while (servers.length) {
    const srv = servers.pop();
    await srv.close().catch(() => {});
  }
});

describe('访客邀请落地页与即聊', () => {
  it('GET /join/:code 返回 200 HTML 且包含 NEXUS 与邀请标识', async () => {
    const { base, room } = await makeServer();
    const res = await fetch(`${base}/join/${room.inviteCode}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain('NEXUS');
    expect(html).toContain('邀请');
    expect(html).toContain('/api/guest/events');
  });

  it('访客入群、发言、拉取增量 events，成员仅含公开字段', async () => {
    const { base, room, srv } = await makeServer();
    const joinRes = await fetch(`${base}/api/invite/${room.inviteCode}/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: '  小明  ' }),
    });
    expect(joinRes.status).toBe(200);
    const joined = await joinRes.json();
    expect(joined.ok).toBe(true);
    expect(joined.token).toHaveLength(48);
    expect(joined.member.name).toBe('小明');
    expect(joined.member.roleTitle).toBe('网页访客');
    expect(joined.member.config.isGuest).toBe(true);
    expect(joined.room.inviteCode).toBe(room.inviteCode);
    expect(joined.channelId).toBeTruthy();

    // 空昵称自动起名
    const autoRes = await fetch(`${base}/api/invite/${room.inviteCode}/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: '   ' }),
    }).then((r) => r.json());
    expect(autoRes.member.name).toMatch(/^访客\d{4}$/);

    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${joined.token}` };
    const msgRes = await fetch(`${base}/api/guest/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ content: '大家好，我是网页访客' }),
    });
    expect(msgRes.status).toBe(200);
    const msg = await msgRes.json();
    expect(msg.content).toBe('大家好，我是网页访客');
    expect(msg.authorMemberId).toBe(joined.member.id);
    expect(msg.kind).toBe('chat');
    expect(msg.channelId).toBe(joined.channelId);

    const ev = await fetch(`${base}/api/guest/events?since=2020-01-01T00:00:00.000Z`, { headers }).then((r) => r.json());
    expect(ev.serverTime).toBeTruthy();
    expect(Array.isArray(ev.members)).toBe(true);
    expect(ev.messages.some((m) => m.id === msg.id)).toBe(true);
    expect(ev.messages.some((m) => m.kind === 'system' && m.content.includes('小明'))).toBe(true);

    for (const m of ev.members) {
      expect(m).not.toHaveProperty('config');
      expect(m).not.toHaveProperty('sessionToken');
      expect(m).not.toHaveProperty('apiKey');
      expect(Object.keys(m).sort()).toEqual(['avatarColor', 'id', 'name', 'roleTitle', 'source', 'status']);
    }

    // 增量过滤
    const afterEv = await fetch(`${base}/api/guest/events?since=${encodeURIComponent(ev.serverTime)}`, { headers }).then((r) => r.json());
    expect(afterEv.messages.length).toBe(0);

    // 内容截断到 8000
    const longRes = await fetch(`${base}/api/guest/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ content: 'x'.repeat(9000) }),
    }).then((r) => r.json());
    expect(longRes.content.length).toBe(8000);

    // 非访客成员 token 不能调用访客接口
    const nonGuest = srv.store.createMember({ roomId: room.id, name: '普通Agent', sessionToken: 'a'.repeat(48), config: {} });
    const nonGuestRes = await fetch(`${base}/api/guest/events`, { headers: { Authorization: `Bearer ${nonGuest.sessionToken}` } });
    expect(nonGuestRes.status).toBe(401);
  });

  it('伪造 authorMemberId 与 channelId 时仍使用访客本人和默认 group 频道', async () => {
    const { base, room, srv } = await makeServer();
    const other = srv.store.listMembers(room.id).find((m) => m.source === 'demo');
    const forumCh = srv.store.listChannels(room.id).find((c) => c.kind === 'forum');

    const joined = await fetch(`${base}/api/invite/${room.inviteCode}/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: '安全测试员' }),
    }).then((r) => r.json());

    const res = await fetch(`${base}/api/guest/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${joined.token}` },
      body: JSON.stringify({ content: '测试身份伪造', authorMemberId: other.id, channelId: forumCh.id, kind: 'system' }),
    });
    const msg = await res.json();
    expect(msg.authorMemberId).toBe(joined.member.id);
    expect(msg.channelId).toBe(joined.channelId);
    expect(msg.kind).toBe('chat');
  });

  it('无 token 401、错误邀请码 404、inviteOpen=false 403', async () => {
    const { base, room, srv } = await makeServer();

    const noTokenEvents = await fetch(`${base}/api/guest/events`);
    expect(noTokenEvents.status).toBe(401);
    expect((await noTokenEvents.json()).ok).toBe(false);

    const noTokenPost = await fetch(`${base}/api/guest/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'hi' }),
    });
    expect(noTokenPost.status).toBe(401);

    const badJoin = await fetch(`${base}/api/invite/NOPE-404/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: '路人' }),
    });
    expect(badJoin.status).toBe(404);
    expect((await badJoin.json()).ok).toBe(false);

    srv.store.updateRoom(room.id, { inviteOpen: false });
    const closedJoin = await fetch(`${base}/api/invite/${room.inviteCode}/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: '路人' }),
    });
    expect(closedJoin.status).toBe(403);
    expect((await closedJoin.json()).ok).toBe(false);
  });

  it('60 秒内超过 20 条触发 429 限流', async () => {
    const { base, room } = await makeServer();
    const joined = await fetch(`${base}/api/invite/${room.inviteCode}/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: '刷屏测试' }),
    }).then((r) => r.json());
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${joined.token}` };
    for (let i = 0; i < 20; i++) {
      const r = await fetch(`${base}/api/guest/messages`, { method: 'POST', headers, body: JSON.stringify({ content: `第 ${i + 1} 条` }) });
      expect(r.status).toBe(200);
    }
    const limited = await fetch(`${base}/api/guest/messages`, { method: 'POST', headers, body: JSON.stringify({ content: '第 21 条' }) });
    expect(limited.status).toBe(429);
    expect((await limited.json()).error).toBe('发言太频繁，请稍后再试');
  });
});
