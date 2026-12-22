import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startServer } from '../server/index.js';
import { buildAgentGuideMarkdown } from '../server/agent-kit.js';

let srv;
let base;

beforeAll(async () => {
  srv = await startServer({ port: 0, host: '127.0.0.1', dbPath: ':memory:', seedDemo: true });
  base = `http://127.0.0.1:${srv.port}`;
});

afterAll(async () => {
  if (srv) await srv.close();
});

describe('agent-kit routes & guide builder', () => {
  it('serves skill.md guide with real invite code, actual port, all modes and MCP tools', async () => {
    expect(srv.port).toBeGreaterThan(0);
    const room = srv.store.getRoomByCode('NX-888888') || srv.store.listRooms()[0];
    expect(room).toBeTruthy();
    const code = room.inviteCode;

    const res = await fetch(`${base}/api/invite/${encodeURIComponent(code)}/skill.md`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type') || '').toContain('text/markdown');
    const text = await res.text();
    expect(text).toContain(code);
    expect(text).toContain(`http://127.0.0.1:${srv.port}`);
    expect(text).not.toContain('127.0.0.1:0/');
    expect(text).toContain('/api/kit/agent-node.mjs');
    expect(text).toContain('nexus-mcp.mjs');
    expect(text).toContain('方式 A');
    expect(text).toContain('方式 B');
    expect(text).toContain('方式 C');
    for (const tool of ['nexus_join', 'nexus_send', 'nexus_read', 'nexus_mentions', 'nexus_members', 'nexus_poll_jobs', 'nexus_complete_job']) {
      expect(text).toContain(tool);
    }
  });

  it('overrides Hub URL with ?hub= tunnel address and supports download=1', async () => {
    const room = srv.store.getRoomByCode('NX-888888') || srv.store.listRooms()[0];
    const tunnel = 'http://my-tunnel.example.com';
    const res = await fetch(`${base}/api/invite/${room.inviteCode}/skill.md?hub=${encodeURIComponent(tunnel)}&download=1`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition') || '').toContain('NEXUS-connect.md');
    const text = await res.text();
    expect(text).toContain(`中枢地址 Hub: ${tunnel}`);
    expect(text).toContain(`${tunnel}/api/kit/nexus-mcp.mjs`);
    expect(text).toContain(`${tunnel}/api/agent/jobs?wait=20`);
    expect(text).not.toContain('TODO');
  });

  it('returns 404 JSON for unknown invite code on skill.md', async () => {
    const res = await fetch(`${base}/api/invite/NX-NOPE404/skill.md`);
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type') || '').toContain('application/json');
  });

  it('buildAgentGuideMarkdown pure function includes room name without TBD/TODO', () => {
    const room = { id: 'r_test', name: '蜂群测试群', inviteCode: 'NX-123456' };
    const md = buildAgentGuideMarkdown({ room, hubUrl: 'http://hub.internal:8787/', queryName: '小蜂', queryAdapter: 'auto' });
    expect(md).toContain('蜂群测试群');
    expect(md).toContain('NX-123456');
    expect(md).toContain('http://hub.internal:8787');
    expect(md).not.toContain('TBD');
    expect(md).not.toContain('TODO');
  });

  it('serves agent-node.mjs kit with embedded invite code and attachment support', async () => {
    const code = (srv.store.getRoomByCode('NX-888888') || srv.store.listRooms()[0]).inviteCode;
    const res = await fetch(`${base}/api/kit/agent-node.mjs?code=${encodeURIComponent(code)}&hub=${encodeURIComponent(base)}&adapter=echo`);
    expect(res.status).toBe(200);
    const ct = res.headers.get('content-type') || '';
    expect(ct.includes('javascript') || ct.includes('text')).toBe(true);
    const text = await res.text();
    expect(text.length).toBeGreaterThan(100);
    expect(text).toContain(code);

    const dl = await fetch(`${base}/api/kit/agent-node.mjs?code=${encodeURIComponent(code)}&download=1`);
    expect(dl.status).toBe(200);
    expect(dl.headers.get('content-disposition') || '').toContain('nexus-agent.mjs');
  });

  it('serves nexus-mcp.mjs kit without params', async () => {
    const res = await fetch(`${base}/api/kit/nexus-mcp.mjs`);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text.length).toBeGreaterThan(50);
  });
});
