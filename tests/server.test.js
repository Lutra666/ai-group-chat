import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../server/index.js';

let app;
let baseUrl;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-test-'));

afterAll(async () => {
  await app?.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
});

describe('server REST, invite code and open agent protocol', () => {
  it('boots seeded room and exposes channels, members and LAN info', async () => {
    app = await startServer({ port: 0, host: '127.0.0.1', dbPath: path.join(tmp, 'test.db'), seedDemo: true });
    baseUrl = `http://127.0.0.1:${app.port}`;
    const state = await fetch(`${baseUrl}/api/bootstrap`).then((r) => r.json());
    expect(state.rooms.length).toBeGreaterThan(0);
    expect(state.channels.length).toBeGreaterThanOrEqual(3);
    expect(state.members.some((m) => m.source === 'human')).toBe(true);
    expect(state.room.inviteCode).toMatch(/^NX-/);
    const net = await fetch(`${baseUrl}/api/network`).then((r) => r.json());
    expect(net.httpUrls.length).toBeGreaterThan(0);
  });

  it('allows self-join by invite code and long-poll job execution loop', async () => {
    const state = await fetch(`${baseUrl}/api/bootstrap`).then((r) => r.json());
    const code = state.room.inviteCode;
    const preview = await fetch(`${baseUrl}/api/invite/${code}`).then((r) => r.json());
    expect(preview.room.name).toBeTruthy();

    const joined = await fetch(`${baseUrl}/api/invite/${code}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '外部测试Bot', mode: 'http', roleTitle: '远程助手' }),
    }).then((r) => r.json());
    expect(joined.member.source).toBe('remote');
    expect(joined.token).toBeTruthy();

    const badCode = await fetch(`${baseUrl}/api/invite/WRONG/join`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'x', mode: 'http' }),
    });
    expect(badCode.status).toBe(404);

    const roomChannels = state.channels.filter((c) => c.roomId === state.room.id && c.kind === 'group');
    const send = await fetch(`${baseUrl}/api/channels/${roomChannels[0].id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Actor-Id': state.humanMember.id },
      body: JSON.stringify({ content: '@外部测试Bot 请确认收到', authorMemberId: state.humanMember.id }),
    });
    expect(send.status).toBe(200);

    const headers = { Authorization: `Bearer ${joined.token}` };
    const jobs = await fetch(`${baseUrl}/api/agent/jobs?wait=3`, { headers }).then((r) => r.json());
    expect(jobs.jobs.length).toBe(1);
    const job = jobs.jobs[0];
    const done = await fetch(`${baseUrl}/api/agent/jobs/${job.id}/complete`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '外部Bot已收到！' }),
    }).then((r) => r.json());
    expect(done.ok).toBe(true);

    await new Promise((r) => setTimeout(r, 400));
    const msgs = await fetch(`${baseUrl}/api/channels/${roomChannels[0].id}/messages`).then((r) => r.json());
    expect(msgs.some((m) => m.content.includes('外部Bot已收到！'))).toBe(true);
  });

  it('supports forum posts, replies, tasks and roundtable lifecycle', async () => {
    const state = await fetch(`${baseUrl}/api/bootstrap`).then((r) => r.json());
    const forum = state.channels.find((c) => c.kind === 'forum');
    const post = await fetch(`${baseUrl}/api/channels/${forum.id}/messages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'post', title: '远程节点架构讨论', content: '如何跨公网互联？', tags: ['架构'], authorMemberId: state.humanMember.id }),
    }).then((r) => r.json());
    expect(post.kind).toBe('post');
    const reply = await fetch(`${baseUrl}/api/messages/${post.id}/replies`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '可以用 Tailscale 或直接填公网域名', authorMemberId: state.humanMember.id }),
    }).then((r) => r.json());
    expect(reply.replyToId).toBe(post.id);

    const task = await fetch(`${baseUrl}/api/rooms/${state.room.id}/tasks`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '验证看板任务', autoRun: false }),
    }).then((r) => r.json());
    const upd = await fetch(`${baseUrl}/api/tasks/${task.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'doing' }),
    }).then((r) => r.json());
    expect(upd.status).toBe('doing');

    const rt = await fetch(`${baseUrl}/api/rooms/${state.room.id}/roundtable/start`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: 'AI 群聊的未来', maxRounds: 1, memberIds: [state.members.find((m) => m.source === 'demo').id] }),
    }).then((r) => r.json());
    expect(rt.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 1200));
    const st = await fetch(`${baseUrl}/api/rooms/${state.room.id}/roundtable`).then((r) => r.json());
    expect(st.active).toBe(false);
  });
});
