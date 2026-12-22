import { describe, it, expect, afterEach } from 'vitest';
import { startServer } from '../server/index.js';
import { runCli } from '../server/adapters/cli.js';

const servers = [];

async function makeServer() {
  const srv = await startServer({ port: 0, host: '127.0.0.1', dbPath: ':memory:', seedDemo: true });
  servers.push(srv);
  return { srv, base: `http://127.0.0.1:${srv.port}` };
}

afterEach(async () => {
  while (servers.length) {
    const srv = servers.pop();
    await srv.close().catch(() => {});
  }
});

describe('prod security & stability', () => {
  it('loopback bootstrap returns adminToken and messaging works', async () => {
    const { srv, base } = await makeServer();
    expect(srv.adminToken).toMatch(/^[0-9a-f]{48}$/);
    const boot = await fetch(`${base}/api/bootstrap`).then((r) => r.json());
    expect(boot.adminToken).toBe(srv.adminToken);
    const hall = boot.channels.find((c) => c.roomId === boot.room.id && c.kind === 'group');
    const res = await fetch(`${base}/api/channels/${hall.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '本机安全回归测试消息', authorMemberId: boot.humanMember.id }),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).content).toBe('本机安全回归测试消息');
  });

  it('blocks external Origin preflight and allows same-origin CORS', async () => {
    const { base } = await makeServer();
    const evil = await fetch(`${base}/api/bootstrap`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example.com', 'Access-Control-Request-Method': 'GET' },
    });
    expect(evil.status).toBe(403);
    expect(evil.headers.get('access-control-allow-origin')).not.toBe('*');

    const same = await fetch(`${base}/api/bootstrap`, {
      method: 'OPTIONS',
      headers: { Origin: base, 'Access-Control-Request-Method': 'GET' },
    });
    expect(same.status).toBe(204);
    expect(same.headers.get('access-control-allow-origin')).toBe(base);
    expect((same.headers.get('vary') || '').toLowerCase()).toContain('origin');
  });

  it('listMessages returns 50 messages with author & reactions, and masks webhookToken', async () => {
    const { srv, base } = await makeServer();
    const room = srv.store.listRooms()[0];
    const ch = srv.store.createChannel({ roomId: room.id, kind: 'group', name: '性能测试频道' });
    const author = srv.store.createMember({
      roomId: room.id, name: 'Webhook测试Bot', adapterType: 'webhook',
      config: { webhookToken: 'secret123', apiKey: 'sk-hidden' },
    });
    for (let i = 0; i < 50; i++) {
      const m = srv.store.createMessage({ roomId: room.id, channelId: ch.id, authorMemberId: author.id, content: `消息 ${i}` });
      srv.store.toggleReaction(m.id, author.id, i % 2 === 0 ? '👍' : '🔥');
    }
    const list = srv.store.listMessages(ch.id, { limit: 100 });
    expect(list).toHaveLength(50);
    for (const m of list) {
      expect(m.author?.id).toBe(author.id);
      expect(m.author?.config?.apiKey).toBe('••••••••');
      expect(Array.isArray(m.reactions)).toBe(true);
      expect(m.reactions).toHaveLength(1);
    }

    const boot = await fetch(`${base}/api/bootstrap`).then((r) => r.json());
    const bm = boot.members.find((m) => m.id === author.id);
    expect(bm.config.webhookToken).toBe('••••••••');
    srv.store.updateMember(author.id, { config: { webhookToken: '••••••••' } });
    expect(srv.store.getMember(author.id, true).config.webhookToken).toBe('secret123');
  });

  it('runCli resolves within 3s on timeout even if grandchild holds stdout pipe open', async () => {
    const script = "const{spawn}=require('child_process');spawn(process.execPath,['-e','setTimeout(()=>{},8000)'],{stdio:'inherit'});setTimeout(()=>{},8000)";
    const start = Date.now();
    const res = await runCli({ command: process.execPath, args: ['-e', script], timeoutMs: 800 });
    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(3000);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/超时/);
  }, 10000);

  it('aborted long-poll causes no headers crash and server stays healthy', async () => {
    const { srv, base } = await makeServer();
    const room = srv.store.listRooms()[0];
    const joined = await fetch(`${base}/api/invite/${room.inviteCode}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '长轮询取消Bot', mode: 'http' }),
    }).then((r) => r.json());

    const ac = new AbortController();
    const reqPromise = fetch(`${base}/api/agent/jobs?wait=10`, {
      headers: { Authorization: `Bearer ${joined.token}` },
      signal: ac.signal,
    }).catch((e) => e);
    await new Promise((r) => setTimeout(r, 150));
    ac.abort();
    await reqPromise;

    // Enqueue work after client disconnected to exercise waiter cleanup paths
    const hall = srv.store.listChannels(room.id).find((c) => c.kind === 'group');
    const human = srv.store.listMembers(room.id).find((m) => m.source === 'human');
    await fetch(`${base}/api/channels/${hall.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '@长轮询取消Bot 测试唤醒', authorMemberId: human.id }),
    });

    await new Promise((r) => setTimeout(r, 1500));
    const health = await fetch(`${base}/api/health`);
    expect(health.status).toBe(200);
  }, 10000);
});
