import { describe, it, expect, afterEach } from 'vitest';
import http from 'node:http';
import { startServer } from '../server/index.js';
import { invokeAgent } from '../server/adapters/index.js';

const servers = [];
const extraClosers = [];

async function makeServer() {
  const srv = await startServer({ port: 0, host: '127.0.0.1', dbPath: ':memory:', seedDemo: true });
  servers.push(srv);
  return { srv, base: `http://127.0.0.1:${srv.port}` };
}

afterEach(async () => {
  while (extraClosers.length) {
    const close = extraClosers.pop();
    await close().catch(() => {});
  }
  while (servers.length) {
    const srv = servers.pop();
    await srv.close().catch(() => {});
  }
});

describe('邀请接入器 package 下载', () => {
  it('返回替换 EMBEDDED_CONFIG 后的 JS 文本与正确响应头', async () => {
    const { base } = await makeServer();
    const rooms = await fetch(`${base}/api/rooms`).then((r) => r.json());
    const room = rooms[0];

    const res = await fetch(`${base}/api/invite/${room.inviteCode}/package?adapter=echo&name=${encodeURIComponent('测试接入器')}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('javascript');
    expect(res.headers.get('content-disposition')).toContain('agent-node.mjs');

    const text = await res.text();
    expect(text).toContain('const EMBEDDED_CONFIG = {');
    expect(text).not.toContain('const EMBEDDED_CONFIG = null');
    expect(text).toContain(`"token": "${room.inviteCode}"`);
    expect(text).toContain('"name": "测试接入器"');
    expect(text).toContain('"adapterType": "echo"');
  });
});

describe('邀请安全', () => {
  it('inviteOpen: false 后 join 返回 403', async () => {
    const { base } = await makeServer();
    const room = (await fetch(`${base}/api/rooms`).then((r) => r.json()))[0];

    const patched = await fetch(`${base}/api/rooms/${room.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviteOpen: false }),
    });
    expect(patched.status).toBe(200);
    expect((await patched.json()).inviteOpen).toBe(false);

    const joinRes = await fetch(`${base}/api/invite/${room.inviteCode}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '试图入群Bot', mode: 'http' }),
    });
    expect(joinRes.status).toBe(403);
  });

  it('修改 inviteCode 后旧邀请码返回 404、新邀请码返回 200', async () => {
    const { base } = await makeServer();
    const room = (await fetch(`${base}/api/rooms`).then((r) => r.json()))[0];
    const oldCode = room.inviteCode;
    const newCode = 'NX-NEW888';

    const patched = await fetch(`${base}/api/rooms/${room.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviteCode: newCode }),
    });
    expect(patched.status).toBe(200);
    expect((await patched.json()).inviteCode).toBe(newCode);

    const oldRes = await fetch(`${base}/api/invite/${oldCode}`);
    expect(oldRes.status).toBe(404);

    const newRes = await fetch(`${base}/api/invite/${newCode}`);
    expect(newRes.status).toBe(200);
    const body = await newRes.json();
    expect(body.ok).toBe(true);
    expect(body.room.inviteCode).toBe(newCode);
  });
});

describe('密钥保护', () => {
  it('apiKey 在接口返回中脱敏，PATCH 掩码不覆盖原始密钥', async () => {
    const { srv, base } = await makeServer();
    const room = (await fetch(`${base}/api/rooms`).then((r) => r.json()))[0];

    const createdRes = await fetch(`${base}/api/rooms/${room.id}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'OpenAI密钥成员',
        adapterType: 'openai',
        config: { apiKey: 'sk-super-secret-123', baseUrl: 'http://x', model: 'm' },
      }),
    });
    expect(createdRes.status).toBe(200);
    const created = await createdRes.json();

    const bootstrap = await fetch(`${base}/api/bootstrap`).then((r) => r.json());
    const fromBootstrap = bootstrap.members.find((m) => m.id === created.id);
    expect(fromBootstrap).toBeTruthy();
    expect(JSON.stringify(fromBootstrap.config)).not.toContain('sk-super-secret-123');
    expect(fromBootstrap.config.apiKey).toBe('••••••••');

    const listRes = await fetch(`${base}/api/rooms/${room.id}/members`).then((r) => r.json());
    const fromList = listRes.find((m) => m.id === created.id);
    expect(fromList.config.apiKey).not.toContain('sk-super-secret-123');

    const patchRes = await fetch(`${base}/api/members/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config: { apiKey: '••••••••' } }),
    });
    expect(patchRes.status).toBe(200);

    const raw = srv.store.getMember(created.id, true);
    expect(raw.config.apiKey).toBe('sk-super-secret-123');
  });
});

describe('会话 Token 鉴权', () => {
  it('无 token 或错误 token 调 /api/agent/me 返回 401 JSON', async () => {
    const { base } = await makeServer();

    const noToken = await fetch(`${base}/api/agent/me`);
    expect(noToken.status).toBe(401);
    expect(noToken.headers.get('content-type')).toContain('application/json');
    const body1 = await noToken.json();
    expect(body1.ok).toBe(false);

    const badToken = await fetch(`${base}/api/agent/me`, {
      headers: { Authorization: 'Bearer definitely-wrong-token' },
    });
    expect(badToken.status).toBe(401);
    expect(badToken.headers.get('content-type')).toContain('application/json');
    expect((await badToken.json()).ok).toBe(false);
  });

  it('POST /api/agent/messages 忽略伪造 authorMemberId，使用 token 对应成员', async () => {
    const { base } = await makeServer();
    const bootstrap = await fetch(`${base}/api/bootstrap`).then((r) => r.json());
    const room = bootstrap.room;
    const otherMemberId = bootstrap.humanMember.id;

    const joinRes = await fetch(`${base}/api/invite/${room.inviteCode}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '鉴权测试Bot', mode: 'http' }),
    });
    expect(joinRes.status).toBe(200);
    const joined = await joinRes.json();
    expect(joined.token).toBeTruthy();

    const sendRes = await fetch(`${base}/api/agent/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${joined.token}` },
      body: JSON.stringify({ content: '这是一条用于鉴权验证的普通消息', authorMemberId: otherMemberId }),
    });
    expect(sendRes.status).toBe(200);
    const msg = await sendRes.json();
    expect(msg.authorMemberId).toBe(joined.member.id);
    expect(msg.authorMemberId).not.toBe(otherMemberId);
  });
});

describe('Webhook 适配器', () => {
  it('invokeAgent 调用 webhook 成员并收到 pong-webhook', async () => {
    const { base } = await makeServer();
    const room = (await fetch(`${base}/api/rooms`).then((r) => r.json()))[0];

    const received = [];
    const whServer = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => { raw += chunk; });
      req.on('end', () => {
        received.push({ method: req.method, body: raw ? JSON.parse(raw) : null });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ text: 'pong-webhook' }));
      });
    });
    await new Promise((resolve, reject) => {
      whServer.once('error', reject);
      whServer.listen(0, '127.0.0.1', resolve);
    });
    extraClosers.push(() => new Promise((resolve) => {
      whServer.closeAllConnections?.();
      whServer.close(() => resolve());
    }));
    const webhookUrl = `http://127.0.0.1:${whServer.address().port}/webhook`;

    const joinRes = await fetch(`${base}/api/invite/${room.inviteCode}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'WebhookBot', mode: 'webhook', webhookUrl }),
    });
    expect(joinRes.status).toBe(200);
    const joined = await joinRes.json();

    const result = await invokeAgent(joined.member, 'ping', {});
    expect(result.text).toBe('pong-webhook');
    expect(received.length).toBe(1);
    expect(received[0].method).toBe('POST');
    expect(received[0].body.prompt).toBe('ping');
  });
});

describe('圆桌控制', () => {
  it('start -> pause -> resume -> stop 状态流转正确且 close 不挂起', async () => {
    const { srv } = await makeServer();
    const room = srv.store.listRooms()[0];
    const demo = srv.store.listMembers(room.id).find((m) => m.source === 'demo');
    expect(demo).toBeTruthy();

    await srv.orchestrator.startRoundtable({
      roomId: room.id, topic: '圆桌控制验证', memberIds: [demo.id], maxRounds: 3,
    });
    expect(srv.orchestrator.getRoundtableState(room.id).active).toBe(true);

    srv.orchestrator.roundtableAction(room.id, 'pause');
    expect(srv.orchestrator.getRoundtableState(room.id).paused).toBe(true);

    srv.orchestrator.roundtableAction(room.id, 'resume');
    expect(srv.orchestrator.getRoundtableState(room.id).paused).toBe(false);

    srv.orchestrator.roundtableAction(room.id, 'stop');
    expect(srv.orchestrator.getRoundtableState(room.id).active).toBe(false);

    // 等待正在进行的 demo 流式回复写完，避免 close 关闭数据库后产生未处理异常
    await new Promise((r) => setTimeout(r, 800));
  });
});
