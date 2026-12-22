import { describe, it, expect } from 'vitest';
import { createDatabase } from '../server/db.js';
import { seedWorkspace } from '../server/seed.js';
import {
  extractTerms,
  scoreMessageRelevance,
  buildRollingSummary,
  createRagContext,
} from '../server/memory-rag.js';

describe('memory-rag pure helpers', () => {
  it('extractTerms removes wrappers/mentions/urls and extracts Chinese & English terms', () => {
    const basic = extractTerms('数据库用什么方案部署？');
    expect(basic).toContain('数据库');
    expect(basic).toContain('部署');
    expect(basic.length).toBeLessThanOrEqual(20);

    const wrapped = extractTerms('小林 在群里说：\n@Atlas 请告诉 https://example.com/a 关于 PostgreSQL 迁移的约束');
    expect(wrapped).toContain('postgresql');
    expect(wrapped.some((t) => t.includes('example'))).toBe(false);
    expect(wrapped.some((t) => t.includes('Atlas'))).toBe(false);
  });

  it('scoreMessageRelevance ranks related content above unrelated content', () => {
    const terms = extractTerms('我们之前决定数据库用什么方案？');
    const related = scoreMessageRelevance(
      '重要决策：持久化存储统一采用 PostgreSQL 数据库，禁止使用本地文本文件存订单',
      terms,
    );
    const unrelated = scoreMessageRelevance('今天食堂的午饭不错，下午一起去散步吧', terms);
    expect(related).toBeGreaterThan(2);
    expect(related).toBeGreaterThan(unrelated);
    expect(scoreMessageRelevance('完全无关的内容', terms)).toBe(0);
  });

  it('buildRollingSummary keeps decisions, bounds old conclusions and stays compact', () => {
    const prev = ['- 旧1：架构定为模块化单体', '- 旧2：必须保留审计日志', '- 旧3：优先保证稳定性', '- 旧4：多余行'].join('\n');
    const msgs = [
      { name: 'Atlas', content: '我们决定采用 PostgreSQL 作为统一存储方案，不要再用文本文件。' },
      { name: 'Forge', content: '收到，我负责把订单仓储层改掉，本周五前上线。' },
      { name: 'Nora', content: '今天天气不错，大家中午吃什么呀？' },
      { name: 'Sentry', content: '测试约束必须覆盖回滚场景，不能跳过迁移验证。' },
      { name: 'Atlas', content: '补充说明：缓存层先不加，保持简单。' },
      { name: 'Forge', content: '日常联调进度同步，接口已经通了大部分，剩下一点收尾工作正在处理。' },
    ];
    const summary = buildRollingSummary(prev, msgs);
    expect(summary).toContain('PostgreSQL');
    expect(summary).toContain('- ');
    expect(summary).not.toContain('旧4');
    expect(summary.split('\n').filter((l) => l.startsWith('- 旧')).length).toBeLessThanOrEqual(3);
    expect(summary.length).toBeLessThanOrEqual(1000);
  });
});

describe('createRagContext integration', () => {
  function seedRoomWithHistory() {
    const store = createDatabase(':memory:');
    seedWorkspace(store);
    const room = store.listRooms()[0];
    const hall = store.listChannels(room.id).find((c) => c.kind === 'group');
    const members = store.listMembers(room.id);
    const atlas = members.find((m) => m.name === 'Atlas');
    const forge = members.find((m) => m.name === 'Forge');
    const base = Date.now();
    let decisionMsg = null;
    for (let i = 0; i < 40; i++) {
      const isDecision = i === 2;
      const msg = store.createMessage({
        roomId: room.id,
        channelId: hall.id,
        authorMemberId: isDecision ? atlas.id : forge.id,
        kind: 'chat',
        content: isDecision
          ? '重要决策：持久化存储统一采用 PostgreSQL 数据库，禁止使用本地文本文件存订单'
          : `日常闲聊第 ${i} 条：今天前端按钮配色又调了一下，下午茶点了柠檬茶，窗外天气晴朗。`,
        createdAt: new Date(base + i * 1000).toISOString(),
      });
      if (isDecision) decisionMsg = msg;
    }
    for (let i = 0; i < 30; i++) {
      store.createMessage({
        roomId: room.id,
        channelId: hall.id,
        authorMemberId: i % 2 ? forge.id : atlas.id,
        kind: 'chat',
        content: `后续闲聊第 ${i} 条：午饭讨论了附近新开的面馆，顺便聊了周末骑行路线。`,
        createdAt: new Date(base + (40 + i) * 1000).toISOString(),
      });
    }
    return { store, room, decisionMsg };
  }

  it('retrieves relevant older messages with FTS/JS scoring and excludes recent 22', () => {
    const { store, room, decisionMsg } = seedRoomWithHistory();
    try {
      const rag = createRagContext({ store });
      const hits = rag.searchRelevant(room.id, '我们之前决定数据库用什么方案？', 5);
      expect(hits.length).toBeGreaterThan(0);
      expect(hits[0].id).toBe(decisionMsg.id);
      expect(hits[0].content).toContain('PostgreSQL');
      expect(hits[0].score).toBeGreaterThanOrEqual(2);
      expect(hits[0].authorName).toBe('Atlas');

      const recentIds = new Set(
        store.db.prepare(
          "SELECT id FROM messages WHERE room_id = ? AND kind != 'system' ORDER BY created_at DESC, rowid DESC LIMIT 22",
        ).all(room.id).map((r) => r.id),
      );
      for (const hit of hits) expect(recentIds.has(hit.id)).toBe(false);

      const block = rag.getExtraPromptBlock(room.id, '数据库用什么方案？');
      expect(block).toContain('PostgreSQL');
      expect(block).toContain('相关历史消息检索');
      expect(rag.isFtsEnabled).toBe(true);
      // Incremental sync must also be idempotent.
      expect(rag.syncFts()).toBe(true);
    } finally {
      store.close();
    }
  });

  it('generates and caches rolling summary idempotently for long rooms', () => {
    const { store, room } = seedRoomWithHistory();
    try {
      const rag = createRagContext({ store });
      const summary1 = rag.updateRollingSummary(room.id);
      expect(summary1.length).toBeGreaterThan(10);
      const saved1 = store.getSetting(`room_summary:${room.id}`);
      expect(saved1).toBeTruthy();
      expect(saved1.text).toBe(summary1);
      expect(saved1.lastCoveredId).toBeTruthy();

      const summary2 = rag.updateRollingSummary(room.id);
      const saved2 = store.getSetting(`room_summary:${room.id}`);
      expect(saved2.lastCoveredId).toBe(saved1.lastCoveredId);
      expect(saved2.updatedAt).toBe(saved1.updatedAt);
      expect(summary2).toBe(summary1);

      const block = rag.getExtraPromptBlock(room.id, '数据库用什么方案？');
      expect(block).toContain('早期讨论滚动摘要');
      expect(block.length).toBeLessThan(2700);
    } finally {
      store.close();
    }
  });
});
