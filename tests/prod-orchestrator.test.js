import { describe, it, expect, afterEach } from 'vitest';
import { createDatabase } from '../server/db.js';
import { createOrchestrator } from '../server/orchestrator.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitUntil(fn, timeoutMs = 3000) {
  const start = Date.now();
  while (true) {
    const val = fn();
    if (val) return val;
    if (Date.now() - start > timeoutMs) throw new Error('waitUntil timed out');
    await sleep(15);
  }
}

describe('production orchestrator robustness', () => {
  const stores = [];
  const makeStore = () => {
    const store = createDatabase(':memory:');
    stores.push(store);
    return store;
  };

  afterEach(() => {
    while (stores.length) {
      try { stores.pop().close(); } catch {}
    }
  });

  function baseRoom(store) {
    const room = store.createRoom({ name: '生产健壮性测试', mode: 'focus' });
    const channel = store.createChannel({ roomId: room.id, kind: 'group', name: '大厅' });
    const human = store.createMember({ roomId: room.id, name: '主持人', source: 'human', status: 'online' });
    return { room, channel, human };
  }

  it('persists chainDepth on placeholder/final messages and stops mutual mentions at depth limit', async () => {
    const store = makeStore();
    const { room, channel, human } = baseRoom(store);
    const a = store.createMember({ roomId: room.id, name: 'Alpha', source: 'demo', adapterType: 'demo', status: 'online' });
    const b = store.createMember({ roomId: room.id, name: 'Beta', source: 'demo', adapterType: 'demo', status: 'online' });
    const events = [];
    const invokeCalls = [];
    const invoke = async (member) => {
      invokeCalls.push(member.id);
      return {
        text: member.id === a.id ? '@Beta 请继续评审方案' : '@Alpha 请继续补充实现',
        meta: { ok: true },
      };
    };
    const orch = createOrchestrator({
      store, broadcast: (type, payload) => events.push({ type, payload }), invoke,
    });

    const root = store.createMessage({
      roomId: room.id, channelId: channel.id, authorMemberId: human.id, kind: 'chat', content: '@Alpha 开始协作',
      metadata: { chainDepth: 0 },
    });
    await orch.handleMessage(root);

    const aReply = await waitUntil(() => store.listMessages({ roomId: room.id, limit: 50 })
      .find((m) => m.authorMemberId === a.id && !m.metadata?.streaming));
    expect(aReply.content).toContain('@Beta');
    expect(aReply.metadata.chainDepth).toBe(1);
    const aPlaceholderEvent = events.find((e) => e.type === 'message.created' && e.payload.message?.metadata?.runId === aReply.metadata.runId);
    expect(aPlaceholderEvent?.payload.message?.metadata?.chainDepth).toBe(1);

    await orch.handleMessage(aReply);
    const bReply = await waitUntil(() => store.listMessages({ roomId: room.id, limit: 50 })
      .find((m) => m.authorMemberId === b.id && !m.metadata?.streaming));
    expect(bReply.content).toContain('@Alpha');
    expect(bReply.metadata.chainDepth).toBe(2);

    await orch.handleMessage(bReply);
    await sleep(150);

    // chainDepth >= 2 blocks further agent-to-agent triggers: only A(depth 1) and B(depth 2) ran.
    expect(invokeCalls).toEqual([a.id, b.id]);
    const agentMsgs = store.listMessages({ roomId: room.id, limit: 100 })
      .filter((m) => m.authorMemberId === a.id || m.authorMemberId === b.id);
    expect(agentMsgs).toHaveLength(2);
    expect(agentMsgs.every((m) => m.metadata.chainDepth >= 1 && m.metadata.chainDepth <= 2)).toBe(true);

    // Direct runMember with explicit chainDepth also persists it.
    const direct = await orch.runMember(a, '独立调用', { channelId: channel.id, chainDepth: 5 });
    expect(direct.message.metadata.chainDepth).toBe(5);
    expect(store.getMessage(direct.message.id).metadata.chainDepth).toBe(5);
  });

  it('does not mark cancelled tasks as review and sends no completion notice', async () => {
    const store = makeStore();
    const { room, channel } = baseRoom(store);
    const member = store.createMember({ roomId: room.id, name: '长跑员', source: 'demo', adapterType: 'demo', status: 'online' });
    let startedRunId = null;
    let notifyStarted;
    const started = new Promise((r) => { notifyStarted = r; });

    const invoke = (m, prompt, context) => new Promise((resolve, reject) => {
      startedRunId = context.runId;
      notifyStarted();
      const timer = setTimeout(() => resolve({ text: '迟到的成功结果', meta: { ok: true } }), 5000);
      context.signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        setTimeout(() => reject(new Error('aborted')), 10);
      }, { once: true });
    });

    const orch = createOrchestrator({ store, broadcast: () => {}, invoke });
    const task = store.createTask({
      roomId: room.id, channelId: channel.id, title: '长耗时交付任务', assigneeMemberId: member.id,
    });

    const pending = orch.runTask(task.id);
    await started;
    await waitUntil(() => store.getTask(task.id).status === 'doing');
    expect(orch.cancelRun(startedRunId).ok).toBe(true);
    const res = await pending;

    expect(res.meta?.cancelled).toBe(true);
    const after = store.getTask(task.id);
    expect(after.status).not.toBe('review');
    expect(after.status).toBe('todo');
    expect(after.result || '').toBe('');
    const texts = store.listMessages({ roomId: room.id, limit: 50 }).map((m) => m.content);
    expect(texts.some((t) => t.includes('已提交结果') || t.includes('执行完成') || t.includes('请验收'))).toBe(false);
    expect(store.getRun(startedRunId).status).toBe('cancelled');
  });

  it('keeps failed or throwing task executions out of review and never rejects runTask', async () => {
    const store = makeStore();
    const { room, channel } = baseRoom(store);
    const member = store.createMember({ roomId: room.id, name: '执行员', source: 'demo', adapterType: 'demo', status: 'online' });
    let mode = 'metaError';
    const invoke = async () => {
      if (mode === 'throw') throw new Error('模型 CLI 崩溃');
      if (mode === 'metaError') return { text: '部分失败输出', meta: { ok: false, error: 'bad exit' } };
      return { text: '成功交付内容', meta: { ok: true } };
    };
    const orch = createOrchestrator({ store, broadcast: () => {}, invoke, logger: { error: () => {} } });

    for (const m of ['metaError', 'throw']) {
      mode = m;
      const task = store.createTask({
        roomId: room.id, channelId: channel.id, title: `失败任务-${m}`, assigneeMemberId: member.id,
      });
      const res = await orch.runTask(task.id);
      expect(res?.meta?.ok).toBe(false);
      const after = store.getTask(task.id);
      expect(after.status).not.toBe('review');
      expect(after.status).toBe('todo');
      expect(after.result || '').toBe('');
    }
    expect(store.listMessages({ roomId: room.id, limit: 50 })
      .filter((m) => m.content.includes('已退回待办'))).toHaveLength(2);

    // Unexpected store failure after run completion must be swallowed by runTask.
    mode = 'ok';
    const task3 = store.createTask({
      roomId: room.id, channelId: channel.id, title: '存储异常任务', assigneeMemberId: member.id,
    });
    const origUpdateTask = store.updateTask.bind(store);
    store.updateTask = (id, patch = {}) => {
      if (id === task3.id && patch.status === 'review') throw new Error('disk write failed');
      return origUpdateTask(id, patch);
    };
    await expect(orch.runTask(task3.id)).resolves.toBeNull();
    store.updateTask = origUpdateTask;

    // Normal success path still enters review with concise notice.
    mode = 'ok';
    const task4 = store.createTask({
      roomId: room.id, channelId: channel.id, title: '正常任务', assigneeMemberId: member.id,
    });
    await orch.runTask(task4.id);
    expect(store.getTask(task4.id).status).toBe('review');
    expect(store.listMessages({ roomId: room.id, limit: 50 })
      .some((m) => m.content === '任务「正常任务」已提交结果，请验收。')).toBe(true);
  });

  it('cleans up memberChains entries and keeps consecutive/queued runs working after rejections', async () => {
    const store = makeStore();
    const { room, channel } = baseRoom(store);
    const member = store.createMember({ roomId: room.id, name: '链式Bot', source: 'demo', adapterType: 'demo', status: 'online' });
    let calls = 0;
    const invoke = async (m, prompt) => {
      calls += 1;
      if (calls <= 8 && calls % 4 === 2) throw new Error('偶发失败');
      await sleep(5);
      return { text: `回答:${prompt}`, meta: { ok: true } };
    };
    const orch = createOrchestrator({ store, broadcast: () => {}, invoke, logger: { error: () => {} } });

    // Parallel burst on same member exercises the promise chain; sequential follow-ups verify cleanup.
    const burst = await Promise.all(Array.from({ length: 8 }, (_, i) => orch.runMember(member, `p${i}`, { channelId: channel.id })));
    expect(burst).toHaveLength(8);
    for (let i = 0; i < 12; i++) {
      const res = await orch.runMember(member, `seq-${i}`, { channelId: channel.id, chainDepth: 1 });
      expect(res.run.status).toBe('done');
      expect(res.message.metadata.chainDepth).toBe(1);
    }
    expect(store.getMember(member.id).status).toBe('online');
    expect(store.listRuns(room.id).filter((r) => r.status === 'running')).toHaveLength(0);
  });
});
