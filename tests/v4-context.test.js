import { describe, it, expect, vi } from 'vitest';
import { createDatabase } from '../server/db.js';
import { seedWorkspace } from '../server/seed.js';
import { createOrchestrator } from '../server/orchestrator.js';
import { buildSystemPrompt } from '../server/adapters/index.js';
import { runDemo } from '../server/adapters/demo.js';

describe('V4 context assembly & prompt upgrade', () => {
  it('buildSystemPrompt includes memoryText, taskText, formatted history and tail directive in order', () => {
    const member = { id: 'm1', name: 'Atlas', roleTitle: '架构师', config: { persona: '说话冷静直接' } };
    const context = {
      room: { name: '研发作战室', topic: '基础设施升级' },
      memoryText: '【群共享记忆与公告】\n群公告：统一走 ESM 与蓝鲸密码',
      taskText: '- [进行中] 实现防刷限流（负责人：Forge）',
      history: [
        { name: '小林', roleTitle: '主持人', content: '大家看看积分商城怎么防刷' },
        { name: 'Atlas', roleTitle: '架构师', content: '我先梳理下边界', isSelf: true },
      ],
      directive: '本轮你在回应 小林 刚才的发言，直接给结论。',
    };
    const prompt = buildSystemPrompt(member, context);
    expect(typeof prompt).toBe('string');
    expect(prompt).toContain('蓝鲸密码');
    expect(prompt).toContain('实现防刷限流（负责人：Forge）');
    expect(prompt).toContain('小林(主持人)：大家看看积分商城怎么防刷');
    expect(prompt).toContain('Atlas(架构师)（我）：我先梳理下边界');
    expect(prompt).toContain('本轮你在回应 小林 刚才的发言，直接给结论。');

    const iMem = prompt.indexOf('蓝鲸密码');
    const iTask = prompt.indexOf('实现防刷限流');
    const iHis = prompt.indexOf('小林(主持人)');
    const iDir = prompt.indexOf('本轮你在回应');
    expect(iMem).toBeGreaterThan(0);
    expect(iMem).toBeLessThan(iTask);
    expect(iTask).toBeLessThan(iHis);
    expect(iHis).toBeLessThan(iDir);
  });

  it('runMember injects channel-filtered history, open tasks summary and authorName directive', async () => {
    const store = createDatabase(':memory:');
    try {
      seedWorkspace(store);
      const room = store.listRooms()[0];
      const groupChannels = store.listChannels(room.id).filter((c) => c.kind === 'group');
      const hall = groupChannels[0];
      const otherChannel = groupChannels[1];
      const atlas = store.listMembers(room.id).find((m) => m.name === 'Atlas');
      const human = store.createMember({
        roomId: room.id, name: '小林', roleTitle: '群主', source: 'human', adapterType: 'human', status: 'online',
      });

      store.createMessage({
        roomId: room.id, channelId: otherChannel.id, authorMemberId: human.id,
        kind: 'chat', content: '另一个频道的秘密暗号桔子风暴',
      });
      store.createMessage({
        roomId: room.id, channelId: hall.id, authorMemberId: human.id,
        kind: 'chat', content: '主频道里刚才在聊限流令牌桶',
      });
      store.setSetting('room_memory:' + room.id, { announcement: '本周代号紫色海豚', facts: [] });
      store.createTask({
        roomId: room.id, channelId: hall.id, title: '搭建积分防刷网关',
        status: 'doing', assigneeMemberId: atlas.id,
      });
      store.createTask({
        roomId: room.id, channelId: hall.id, title: '已经结项的历史任务不要出现',
        status: 'done', assigneeMemberId: human.id,
      });

      const seen = [];
      const invoke = vi.fn(async (member, prompt, ctx) => {
        seen.push({ systemPrompt: buildSystemPrompt(member, ctx), context: ctx });
        return { text: '收到，先给结论：按令牌桶做。', meta: { ok: true } };
      });
      const orch = createOrchestrator({ store, broadcast: () => {}, invoke });

      await orch.runMember(atlas, `小林 在群里说：\n@Atlas 积分商城防刷怎么做？`, {
        channelId: hall.id, triggerType: 'mention', authorName: '小林',
      });

      expect(invoke).toHaveBeenCalledTimes(1);
      const { systemPrompt, context } = seen[0];
      expect(context.taskText.length).toBeLessThanOrEqual(800);
      expect(context.taskText).toContain('搭建积分防刷网关');
      expect(context.taskText).toContain('负责人：Atlas');
      expect(systemPrompt).toContain('搭建积分防刷网关');
      expect(systemPrompt).not.toContain('已经结项的历史任务不要出现');
      expect(systemPrompt).toContain('紫色海豚');
      expect(systemPrompt).toContain('本轮你在回应 小林 刚才的发言');
      expect(systemPrompt).toContain('主频道里刚才在聊限流令牌桶');
      expect(systemPrompt).not.toContain('桔子风暴');

      // 显式 opts.directive 优先
      await orch.runMember(atlas, '自定义指令测试', {
        channelId: hall.id, triggerType: 'mention', authorName: '小林', directive: '串聊专用指令XYZ：只回复三个字',
      });
      expect(seen[1].systemPrompt).toContain('串聊专用指令XYZ：只回复三个字');
      expect(seen[1].systemPrompt).not.toContain('本轮你在回应 小林 刚才的发言');
    } finally {
      store.close();
    }
  });
});

describe('V4 demo engine de-templating', () => {
  it('replies briefly and naturally to greetings without three-part architecture boilerplate', async () => {
    const member = { name: 'Atlas', roleTitle: '架构师', adapterType: 'demo' };
    const res = await runDemo(member, '你好，欢迎加入群聊', { history: [] });
    expect(res.text.length).toBeLessThan(120);
    expect(res.text).not.toMatch(/接入层|编排层|执行层|核心层|演示角色观点/);
    expect(res.meta).toEqual({ demo: true, ok: true });
  });

  it('generates topic-specific, non-identical replies for architect and developer roles', async () => {
    const architect = { name: 'Atlas', roleTitle: '架构师', adapterType: 'demo' };
    const dev = { name: 'Forge', roleTitle: '研发工程师', adapterType: 'demo' };

    const archRes = await runDemo(architect, '积分商城防刷策略', { history: [] });
    const devRes = await runDemo(dev, '离线文件同步冲突', { history: [] });

    expect(archRes.text).toContain('积分商城');
    expect(archRes.text).toContain('防刷');
    expect(devRes.text).toContain('离线文件');
    expect(devRes.text).toContain('同步');
    expect(devRes.text).toContain('冲突');

    expect(archRes.text).not.toBe(devRes.text);
    expect(archRes.text).not.toContain('离线文件');
    expect(devRes.text).not.toContain('积分商城');
    expect(devRes.text).toMatch(/```[\s\S]{20,}```/);
    expect(archRes.meta.demo).toBe(true);
    expect(devRes.meta).toEqual({ demo: true, ok: true });
  });

  it('connects to other members recent speech from context.history and streams tokens', async () => {
    const dev = { name: 'Forge', roleTitle: '研发工程师', adapterType: 'demo' };
    const context = {
      history: [
        { name: 'Forge', roleTitle: '研发工程师', content: '我先准备本地环境', isSelf: true },
        { name: 'Atlas', roleTitle: '架构师', content: '冲突合并最好基于版本向量而不是最后写入覆盖' },
      ],
    };
    let streamed = '';
    const res = await runDemo(dev, '离线文件同步冲突怎么处理？', context, (chunk) => { streamed += chunk; });
    expect(res.text).toContain('Atlas');
    expect(res.text).toContain('刚才');
    expect(res.text).toContain('版本向量');
    expect(streamed).toBe(res.text);
  });
});
