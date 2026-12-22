import { describe, it, expect } from 'vitest';
import { createDatabase } from '../server/db.js';
import { seedWorkspace } from '../server/seed.js';
import { createSwarmManager } from '../server/swarm.js';

function makeHarness(extra = {}) {
  const store = createDatabase(':memory:');
  seedWorkspace(store);
  const room = store.listRooms()[0];
  const broadcasts = [];
  const broadcast = (type, payload) => broadcasts.push({ type, payload });
  return { store, room, broadcast, broadcasts, ...extra };
}

async function waitForSwarmDone(manager, id, timeoutMs = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const s = manager.listSwarms().find((x) => x.id === id);
    if (s && (s.status === 'done' || s.status === 'error')) return s;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error('蜂群未在预期时间内完成');
}

describe('Swarm 2.0', () => {
  it('crossReview=true (reuse + demo): runs cross review phase and rewrites bee outputs', async () => {
    const { store, room, broadcast } = makeHarness();
    const calls = [];
    let reviewCalls = 0;
    const orchestrator = {
      async runMember(member, prompt) {
        calls.push(prompt);
        if (prompt.includes('交叉互评')) {
          reviewCalls += 1;
          // Simulate one bee failing review -> must keep draft
          if (reviewCalls === 2) throw new Error('模拟互评超时');
          return {
            text: `【互评摘要】他人漏洞：缺少边界；融合要点：互补\n【修订后方案】${member.roleTitle}修订后最终方案`,
            meta: { ok: true },
          };
        }
        return { text: `${member.roleTitle}初稿内容：完整详细方案超过十个字`, meta: { ok: true } };
      },
    };
    const manager = createSwarmManager({ store, orchestrator, broadcast });
    try {
      const start = await manager.startSwarm({
        roomId: room.id, goal: '设计社区团购履约系统', roles: ['scout', 'critic', 'architect'],
        useExisting: true, crossReview: true,
      });
      expect(start.bees).toHaveLength(3);
      const done = await waitForSwarmDone(manager, start.id);
      expect(done.status).toBe('done');
      expect(done.phase).toBe('done');
      expect(reviewCalls).toBe(3);
      expect(done.summary).toContain('设计社区团购履约系统');
      expect(done.summary).toContain('本报告经过 初稿 → 交叉互评 → 汇总 三阶段打磨');

      // 2 bees revised, 1 failed review and kept its draft
      const revised = done.bees.filter((b) => b.output.includes('修订后最终方案'));
      const fallback = done.bees.filter((b) => b.output === b.draft);
      expect(revised).toHaveLength(2);
      expect(fallback).toHaveLength(1);
      for (const b of done.bees) {
        expect(b.draft).toContain('初稿内容');
        expect(b.status).toBe('done');
      }
      expect(revised[0].reviewNote.length).toBeGreaterThan(0);
      expect(revised[0].reviewNote.length).toBeLessThanOrEqual(500);
    } finally {
      store.close();
    }
  });

  it('engine openai: validates model, invokes mock invokeDirect concurrently with openai adapter members', async () => {
    const { store, room, broadcast } = makeHarness();
    let active = 0;
    let maxConcurrent = 0;
    const seenMembers = [];
    const invokeDirect = async (member, prompt) => {
      seenMembers.push(member);
      active += 1;
      maxConcurrent = Math.max(maxConcurrent, active);
      await new Promise((r) => setTimeout(r, 40));
      active -= 1;
      return { text: `OpenAI方案输出：${member.name} 针对目标的完整回答文本（prompt长度${prompt.length}）`, meta: { ok: true } };
    };
    const orchestrator = { async runMember() { throw new Error('openai 引擎不应走 runMember'); } };
    const manager = createSwarmManager({ store, orchestrator, broadcast, invokeDirect });
    try {
      await expect(manager.startSwarm({
        roomId: room.id, goal: '测试目标', engine: 'openai', openaiConfig: { baseUrl: 'https://api.example.com/v1', model: '' },
      })).rejects.toThrow('请填写蜂群 OpenAI 模型名称');

      const start = await manager.startSwarm({
        roomId: room.id, goal: '用统一模型出方案', roles: ['scout', 'architect', 'builder', 'critic'],
        engine: 'openai', openaiConfig: { baseUrl: 'https://api.example.com/v1', apiKey: 'sk-test', model: 'gpt-test' },
      });
      const done = await waitForSwarmDone(manager, start.id);
      expect(done.status).toBe('done');
      expect(done.bees.every((b) => b.status === 'done' && b.output.includes('OpenAI方案输出'))).toBe(true);
      expect(maxConcurrent).toBeGreaterThan(1);
      expect(seenMembers.length).toBeGreaterThanOrEqual(4);
      for (const m of seenMembers) {
        expect(m.adapterType).toBe('openai');
        expect(m.config.model).toBe('gpt-test');
      }
      expect(done.summary).toContain('用统一模型出方案');
    } finally {
      store.close();
    }
  });

  it('engine dsh: uses virtual dsh members via invokeDirect and records runs without runMember', async () => {
    const { store, room, broadcast } = makeHarness();
    const adapterTypes = [];
    const invokeDirect = async (member, prompt) => {
      adapterTypes.push(member.adapterType);
      await new Promise((r) => setTimeout(r, 20));
      return { text: `DSH产出：${member.roleTitle}的高密度结论，内容超过十个字符。`, meta: { ok: true } };
    };
    const orchestrator = { async runMember() { throw new Error('dsh 引擎不应走 runMember'); } };
    const manager = createSwarmManager({ store, orchestrator, broadcast, invokeDirect });
    try {
      const start = await manager.startSwarm({
        roomId: room.id, goal: '用DSH蜂群做代码审查', roles: ['critic', 'tester'], engine: 'dsh', crossReview: true,
      });
      const done = await waitForSwarmDone(manager, start.id);
      expect(done.status).toBe('done');
      expect(adapterTypes.length).toBe(4); // 2 draft + 2 review
      expect(adapterTypes.every((t) => t === 'dsh')).toBe(true);
      expect(done.bees.every((b) => b.reviewNote && b.draft)).toBe(true);
      const runs = store.listRuns(room.id);
      expect(runs.length).toBeGreaterThanOrEqual(4);
    } finally {
      store.close();
    }
  });

  it('exportMarkdown and toTasks (with idempotent second call and fallback parsing)', async () => {
    const { store, room, broadcast, broadcasts } = makeHarness();
    const orchestrator = {
      async runMember(member) {
        return { text: `${member.roleTitle}的可执行结论：1234567890abcdef`, meta: { ok: true } };
      },
    };
    const manager = createSwarmManager({ store, orchestrator, broadcast });
    try {
      expect(manager.exportMarkdown('missing')).toBeNull();
      const start = await manager.startSwarm({
        roomId: room.id, goal: '打造校园二手书交易平台', roles: ['scout', 'critic'], crossReview: false,
      });
      const done = await waitForSwarmDone(manager, start.id);

      const md = manager.exportMarkdown(done.id);
      expect(md).toBeTruthy();
      expect(md).toContain('打造校园二手书交易平台');
      expect(md).toContain('用时');
      expect(md).toContain('蜂群汇总报告');
      for (const b of done.bees) expect(md).toContain(b.output);

      const beforeCount = store.listTasks(room.id).length;
      const tasks1 = manager.toTasks(done.id);
      expect(tasks1.length).toBeGreaterThan(0);
      expect(tasks1.length).toBeLessThanOrEqual(5);
      expect(tasks1[0].priority).toBe('medium');
      expect(store.listTasks(room.id).length).toBe(beforeCount + tasks1.length);

      const tasks2 = manager.toTasks(done.id);
      expect(tasks2.map((t) => t.id)).toEqual(tasks1.map((t) => t.id));
      expect(store.listTasks(room.id).length).toBe(beforeCount + tasks1.length);
      expect(broadcasts.filter((b) => b.type === 'task.created').length).toBe(1 + tasks1.length);

      // Fallback branch: summary without action items section -> per-bee tasks
      done.summary = '没有行动建议小节的手工摘要';
      delete done.exportedTaskIds;
      const fallbackTasks = manager.toTasks(done.id);
      expect(fallbackTasks).toHaveLength(done.bees.filter((b) => b.status === 'done').length);
      expect(fallbackTasks[0].title).toContain('落实');
      expect(fallbackTasks[0].title).toContain('打造校园二手书');
    } finally {
      store.close();
    }
  });
});
