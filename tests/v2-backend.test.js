import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../server/index.js';
import { getRoomMemory, formatMemoryPrompt } from '../server/memory.js';
import { createOrchestrator } from '../server/orchestrator.js';
import { buildSystemPrompt } from '../server/adapters/index.js';
import { runCodex, buildCodexArgs } from '../server/adapters/codex.js';

let srv;
let baseUrl;
let roomId;
let tmpDir;
let fakeCodexScript;

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-v2-test-'));
  fakeCodexScript = path.join(tmpDir, 'fake-codex.mjs');
  const script = `#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
fs.appendFileSync(path.join(here, 'attempts.log'), process.argv.slice(2).join(' ') + '\\n');
if (process.argv.includes('model_reasoning_effort="high"')) {
  process.stdout.write(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: '重试成功回复' } }) + '\\n');
  process.exit(0);
}
process.stderr.write('Error loading config.toml: unknown variant model_reasoning_effort\\n');
process.exit(1);
`;
  fs.writeFileSync(fakeCodexScript, script, { mode: 0o755 });
  try { fs.chmodSync(fakeCodexScript, 0o755); } catch {}

  srv = await startServer({ port: 0, host: '127.0.0.1', dbPath: ':memory:', seedDemo: true });
  baseUrl = `http://127.0.0.1:${srv.port}`;
  const boot = await fetch(`${baseUrl}/api/bootstrap`).then((r) => r.json());
  roomId = boot.rooms[0].id;
});

afterAll(async () => {
  await srv?.close();
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
});

describe('room shared memory', () => {
  it('defaults to empty and cleans/persists PUT memory with broadcasts', async () => {
    const initRes = await fetch(`${baseUrl}/api/rooms/${roomId}/memory`);
    expect(initRes.status).toBe(200);
    const initBody = await initRes.json();
    expect(initBody).toEqual({ ok: true, memory: { announcement: '', facts: [] } });

    const longTitle = '标'.repeat(130);
    const longContent = '内'.repeat(2050);
    const factsPayload = [
      { id: 'fact_keep_1', title: longTitle, content: longContent },
      { title: '', content: '' },
      { title: '有效决策', content: '使用 Node 24 原生 sqlite' },
      ...Array.from({ length: 55 }, (_, i) => ({ title: `共识${i}`, content: `内容${i}` })),
    ];
    const putRes = await fetch(`${baseUrl}/api/rooms/${roomId}/memory`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ announcement: '公'.repeat(1600), facts: factsPayload }),
    });
    expect(putRes.status).toBe(200);
    const putBody = await putRes.json();
    expect(putBody.ok).toBe(true);
    expect(putBody.memory.announcement.length).toBe(1500);
    expect(putBody.memory.facts.length).toBe(50);
    expect(putBody.memory.facts[0].id).toBe('fact_keep_1');
    expect(putBody.memory.facts[0].title.length).toBe(120);
    expect(putBody.memory.facts[0].content.length).toBe(2000);
    expect(putBody.memory.facts[1].title).toBe('有效决策');
    expect(putBody.memory.facts[0].updatedAt).toBeTruthy();

    const getBody = await fetch(`${baseUrl}/api/rooms/${roomId}/memory`).then((r) => r.json());
    expect(getBody.memory).toEqual(putBody.memory);
    expect(getRoomMemory(srv.store, roomId)).toEqual(putBody.memory);

    const missingGet = await fetch(`${baseUrl}/api/rooms/nonexistent/memory`);
    expect(missingGet.status).toBe(404);
    const missingPut = await fetch(`${baseUrl}/api/rooms/nonexistent/memory`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    expect(missingPut.status).toBe(404);
  });

  it('formats compact prompt within 2000 chars and empty for blank memory', () => {
    expect(formatMemoryPrompt({ announcement: '', facts: [] })).toBe('');
    const text = formatMemoryPrompt({ announcement: '周五前交付', facts: [{ title: '技术栈', content: 'ESM + Vitest' }] });
    expect(text).toContain('群公告：周五前交付');
    expect(text).toContain('技术栈：ESM + Vitest');
    expect(text.length).toBeLessThanOrEqual(2000);

    const huge = formatMemoryPrompt({
      announcement: 'a'.repeat(1900),
      facts: Array.from({ length: 30 }, (_, i) => ({ title: `t${i}`, content: 'c'.repeat(300) })),
    });
    expect(huge.length).toBeLessThanOrEqual(2000);
  });

  it('passes memoryText into runMember context and system prompt', async () => {
    const room = srv.store.getRoom(roomId);
    const member = srv.store.createMember({
      roomId, name: '记忆测试Bot', roleTitle: '测试', source: 'demo', adapterType: 'demo', status: 'online',
    });
    srv.store.setSetting('room_memory:' + roomId, { announcement: '记住秘密暗号蓝色大象', facts: [{ title: '共识', content: '统一走ESM' }] });

    const invoke = vi.fn(async (m, prompt, context) => ({ text: '收到', meta: { ok: true } }));
    const orch = createOrchestrator({ store: srv.store, broadcast: () => {}, invoke });
    const res = await orch.runMember(member, '测试一下');
    expect(invoke).toHaveBeenCalledTimes(1);
    const ctx = invoke.mock.calls[0][2];
    expect(ctx.memoryText).toContain('蓝色大象');
    expect(buildSystemPrompt(member, { room, ...ctx })).toContain('蓝色大象');
    expect(buildSystemPrompt(member, { room, ...ctx })).toContain('统一走ESM');
    expect(res.run.status).toBe('done');
  });
});

describe('cancelRun', () => {
  it('aborts running run, keeps cancelled status after settle, restores member online', async () => {
    const room = srv.store.getRoom(roomId);
    const member = srv.store.createMember({
      roomId: room.id, name: '长跑Bot', roleTitle: '测试', source: 'demo', adapterType: 'demo', status: 'online',
    });
    let runIdResolve;
    const started = new Promise((r) => { runIdResolve = r; });

    const invoke = (m, prompt, context) => new Promise((resolve, reject) => {
      runIdResolve(context.runId);
      // Simulate a long-running task that ignores abort for a while (never resolves unless aborted)
      const timer = setTimeout(() => resolve({ text: '迟到结果', meta: { ok: true } }), 3000);
      context.signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        setTimeout(() => reject(new Error('Aborted by user')), 20);
      }, { once: true });
    });

    const events = [];
    const orch = createOrchestrator({
      store: srv.store,
      broadcast: (type, payload) => events.push({ type, payload }),
      invoke,
    });
    const pendingRun = orch.runMember(member, '跑一个长任务');
    const runId = await started;
    expect(srv.store.getRun(runId).status).toBe('running');
    expect(srv.store.getMember(member.id).status).toBe('busy');

    const cancelRes = orch.cancelRun(runId);
    expect(cancelRes.ok).toBe(true);
    expect(cancelRes.run.status).toBe('cancelled');
    expect(srv.store.getMember(member.id).status).toBe('online');

    const finalRes = await pendingRun;
    expect(finalRes.run.status).toBe('cancelled');
    expect(srv.store.getRun(runId).status).toBe('cancelled');
    expect(srv.store.getRun(runId).error).toBe('已被主持人终止');
    expect(srv.store.getMember(member.id).status).toBe('online');
    const placeholderMsg = srv.store.listMessages({ roomId: room.id, limit: 20 })
      .find((m) => m.metadata?.runId === runId);
    expect(placeholderMsg?.content).toBe('⏹️ 本次执行已被终止');
    expect(placeholderMsg?.metadata?.streaming).toBe(false);
    expect(events.some((e) => e.type === 'run.finished' && e.payload.run?.status === 'done')).toBe(false);

    expect(orch.cancelRun(runId)).toEqual({ ok: false, error: '运行不存在或已结束' });
    expect(orch.cancelRun('run_missing')).toEqual({ ok: false, error: '运行不存在或已结束' });
  });
});

describe('codex reasoning effort auto compatibility', () => {
  it('builds reasoningEffort args with trailing dash and retries once on config.toml error', async () => {
    const args = buildCodexArgs({ reasoningEffort: 'medium', model: 'gpt-5' });
    expect(args[args.length - 1]).toBe('-');
    expect(args).toContain('model_reasoning_effort="medium"');
    expect(buildCodexArgs({})[buildCodexArgs({}).length - 1]).toBe('-');

    const member = {
      name: 'Codex测试', adapterType: 'codex',
      config: { command: fakeCodexScript, reasoningEffort: 'ultra', timeoutMs: 10000 },
    };
    const res = await runCodex(member, '你好', {});
    expect(res.meta.ok).toBe(true);
    expect(res.text).toBe('重试成功回复');

    const attemptsLog = fs.readFileSync(path.join(tmpDir, 'attempts.log'), 'utf8').trim().split(/\r?\n/);
    expect(attemptsLog.length).toBe(2);
    expect(attemptsLog[0]).not.toContain('model_reasoning_effort="high"');
    expect(attemptsLog[1]).toContain('model_reasoning_effort="high"');
  });
});
