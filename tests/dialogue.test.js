import { describe, it, expect, afterEach } from 'vitest';
import { createDatabase } from '../server/db.js';
import { createDialogueManager } from '../server/dialogue.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitUntil(fn, timeoutMs = 3000) {
  const start = Date.now();
  while (!fn()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitUntil timed out');
    await sleep(20);
  }
}

function setup({ runImpl } = {}) {
  const store = createDatabase(':memory:');
  const room = store.createRoom({ name: '串聊测试群', topic: '测试' });
  const group = store.createChannel({ roomId: room.id, kind: 'group', name: '大厅' });
  store.createChannel({ roomId: room.id, kind: 'forum', name: '论坛' });
  const human = store.createMember({ roomId: room.id, name: '主持人', source: 'human', status: 'online' });
  const a = store.createMember({ roomId: room.id, name: 'Alpha', source: 'demo', status: 'online' });
  const b = store.createMember({ roomId: room.id, name: 'Beta', source: 'demo', status: 'online' });
  const c = store.createMember({ roomId: room.id, name: 'Gamma', source: 'demo', status: 'online' });
  const events = [];
  const calls = [];
  const broadcast = (type, payload) => events.push({ type, payload });
  const orchestrator = {
    runMember: async (member, prompt, opts) => {
      calls.push({ memberId: member.id, name: member.name, prompt, opts });
      if (runImpl) return runImpl({ member, prompt, opts, callIndex: calls.length - 1 });
      const text = `${member.name}的观点（第 ${calls.length} 次发言）`;
      store.createMessage({
        roomId: room.id, channelId: opts.channelId, authorMemberId: member.id, kind: 'chat', content: text,
      });
      return { text, meta: { ok: true } };
    },
  };
  const manager = createDialogueManager({ store, orchestrator, broadcast });
  const cleanup = () => store.close();
  return { store, room, group, human, a, b, c, events, calls, manager, cleanup };
}

describe('dialogue manager', () => {
  const cleanups = [];
  afterEach(() => {
    while (cleanups.length) cleanups.pop()();
  });

  it('synchronously starts debate, alternates speakers and passes previous speech into next prompt', async () => {
    const ctx = setup();
    cleanups.push(ctx.cleanup);
    const { a, b } = ctx;

    const state = ctx.manager.startDialogue({
      roomId: ctx.room.id,
      topic: '远程优先还是坐班好',
      memberIds: [a.id, a.id, b.id],
      rounds: 2,
      mode: 'debate',
    });
    expect(state.active).toBe(true);
    expect(state.memberIds).toEqual([a.id, b.id]);
    expect(state.channelId).toBe(ctx.group.id);
    expect(state.maxRounds).toBe(2);

    await waitUntil(() => ctx.manager.getState(ctx.room.id).active === false);

    expect(ctx.calls).toHaveLength(4);
    expect(ctx.calls.map((x) => x.name)).toEqual(['Alpha', 'Beta', 'Alpha', 'Beta']);
    expect(ctx.calls[1].prompt).toContain('Alpha');
    expect(ctx.calls[1].prompt).toContain('Alpha的观点（第 1 次发言）');
    expect(ctx.calls[1].prompt).toContain('上一位发言者');
    expect(ctx.calls[0].prompt).toContain('核心立场');
    for (const call of ctx.calls) {
      expect(call.opts.triggerType).toBe('dialogue');
      expect(call.opts.chainDepth).toBe(0);
      expect(call.opts.silent).toBe(false);
      expect(call.opts.channelId).toBe(ctx.group.id);
    }

    const finalState = ctx.manager.getState(ctx.room.id);
    expect(finalState.turnsDone).toBe(4);
    expect(finalState.paused).toBe(false);
    expect(finalState.currentMemberId).toBe(null);
    expect(ctx.events.some((e) => e.type === 'dialogue.state')).toBe(true);

    const messages = ctx.store.listMessages(ctx.group.id, { limit: 50 });
    const systemTexts = messages.filter((m) => m.kind === 'system').map((m) => m.content);
    expect(systemTexts.some((t) => t.includes('⚔️ 观点交锋开始') && t.includes('远程优先还是坐班好'))).toBe(true);
    expect(systemTexts.filter((t) => t.includes('🏁 串聊结束'))).toHaveLength(1);
  });

  it('pauses subsequent turns and stops cleanly without further runMember calls or duplicate finish notices', async () => {
    let releaseSecond;
    const secondGate = new Promise((r) => { releaseSecond = r; });
    const ctx = setup({
      runImpl: async ({ member, callIndex }) => {
        if (callIndex === 1) await secondGate;
        return { text: `${member.name}的观点-${callIndex + 1}`, meta: { ok: true } };
      },
    });
    cleanups.push(ctx.cleanup);

    ctx.manager.startDialogue({
      roomId: ctx.room.id,
      topic: '协同设计新方案',
      memberIds: [ctx.a.id, ctx.b.id],
      rounds: 3,
      mode: 'collab',
    });
    await waitUntil(() => ctx.calls.length === 2);
    ctx.manager.action(ctx.room.id, 'pause');
    releaseSecond();
    await sleep(380);
    expect(ctx.calls).toHaveLength(2);
    expect(ctx.manager.getState(ctx.room.id).paused).toBe(true);
    expect(ctx.manager.getState(ctx.room.id).active).toBe(true);

    const stopped = ctx.manager.action(ctx.room.id, 'stop');
    expect(stopped.active).toBe(false);
    expect(stopped.paused).toBe(false);
    expect(stopped.currentMemberId).toBe(null);
    const countAtStop = ctx.calls.length;

    // Calling stop again must be safe and must not emit a second stop notice.
    ctx.manager.action(ctx.room.id, 'stop');
    await sleep(500);
    expect(ctx.calls).toHaveLength(countAtStop);
    expect(ctx.manager.getState(ctx.room.id).active).toBe(false);

    const stopMsgs = ctx.store.listMessages(ctx.group.id, { limit: 50 })
      .filter((m) => m.kind === 'system' && m.content.includes('⏹️ 串聊已被主持人结束'));
    expect(stopMsgs).toHaveLength(1);
  });

  it('validates members, topic and room, and returns inactive state safely when unknown', () => {
    const ctx = setup();
    cleanups.push(ctx.cleanup);

    expect(ctx.manager.getState(ctx.room.id).active).toBe(false);
    expect(ctx.manager.action(ctx.room.id, 'stop').active).toBe(false);
    expect(ctx.manager.action(ctx.room.id, 'pause').active).toBe(false);

    expect(() => ctx.manager.startDialogue({
      roomId: ctx.room.id, topic: '议题', memberIds: [ctx.a.id], rounds: 2,
    })).toThrow('请至少选择 2 位智能体参与串聊');
    expect(() => ctx.manager.startDialogue({
      roomId: ctx.room.id, topic: '议题', memberIds: [ctx.a.id, ctx.human.id], rounds: 2,
    })).toThrow('请至少选择 2 位智能体参与串聊');
    expect(() => ctx.manager.startDialogue({
      roomId: ctx.room.id, topic: '   ', memberIds: [ctx.a.id, ctx.b.id], rounds: 2,
    })).toThrow();
    expect(() => ctx.manager.startDialogue({
      roomId: 'missing-room', topic: '议题', memberIds: [ctx.a.id, ctx.b.id], rounds: 2,
    })).toThrow();
    expect(ctx.calls).toHaveLength(0);
  });

  it('replaces an active dialogue and finishes the new generation cleanly', async () => {
    const ctx = setup();
    cleanups.push(ctx.cleanup);

    ctx.manager.startDialogue({ roomId: ctx.room.id, topic: '旧议题', memberIds: [ctx.a.id, ctx.b.id], rounds: 4 });
    const next = ctx.manager.startDialogue({ roomId: ctx.room.id, topic: '新议题', memberIds: [ctx.a.id, ctx.b.id, ctx.c.id], rounds: 1, mode: 'collab' });
    expect(next.maxRounds).toBe(1);
    expect(next.mode).toBe('collab');

    await waitUntil(() => ctx.manager.getState(ctx.room.id).active === false);
    await sleep(350);
    expect(ctx.calls).toHaveLength(4); // 1 次旧循环首发 + 新循环 3 人各 1 次
    expect(ctx.calls.slice(1).map((c) => c.name)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(ctx.calls.slice(1).every((c) => !c.prompt.includes('议题：旧议题'))).toBe(true);
  });
});
