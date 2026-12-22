import { describe, it, expect } from 'vitest';
import { createDatabase } from '../server/db.js';

describe('SQLite store', () => {
  it('creates rooms with channels and persists members, messages, reactions and tasks', () => {
    const store = createDatabase(':memory:');
    const room = store.createRoom({ name: '测试作战室', mode: 'focus' });
    expect(room.inviteToken).toBeTruthy();
    const group = store.createChannel({ roomId: room.id, kind: 'group', name: '作战大厅' });
    const forum = store.createChannel({ roomId: room.id, kind: 'forum', name: '讨论区' });
    expect(store.listChannels(room.id)).toHaveLength(2);

    const bot = store.createMember({
      roomId: room.id,
      name: 'Atlas',
      roleTitle: '架构师',
      source: 'demo',
      adapterType: 'demo',
    });
    expect(store.getMember(bot.id).name).toBe('Atlas');

    const msg = store.createMessage({
      roomId: room.id,
      channelId: group.id,
      authorMemberId: bot.id,
      content: '你好，架构已就绪',
      kind: 'chat',
    });
    expect(store.listMessages(group.id)[0].content).toBe('你好，架构已就绪');

    const reacted = store.toggleReaction(msg.id, bot.id, '🔥');
    expect(reacted.reactions).toEqual([{ emoji: '🔥', count: 1 }]);
    const unreacted = store.toggleReaction(msg.id, bot.id, '🔥');
    expect(unreacted.reactions).toEqual([]);

    const task = store.createTask({ roomId: room.id, title: '设计数据库', assigneeMemberId: bot.id });
    expect(task.status).toBe('todo');
    expect(store.updateTask(task.id, { status: 'doing' }).status).toBe('doing');

    const run = store.createRun({ roomId: room.id, memberId: bot.id, prompt: 'hi', status: 'running' });
    expect(store.updateRun(run.id, { status: 'done', output: 'ok' }).status).toBe('done');
    expect(store.listRuns(room.id)[0].output).toBe('ok');

    store.setSetting('foo', { a: 1 });
    expect(store.getSetting('foo')).toEqual({ a: 1 });
    store.close();
  });
});
