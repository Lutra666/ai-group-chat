import { describe, it, expect } from 'vitest';
import { startServer } from '../server/index.js';

describe('swarm orchestration', () => {
  it('runs bees in parallel, synthesizes a report into group chat and board task', async () => {
    const srv = await startServer({ port: 0, host: '127.0.0.1', dbPath: ':memory:', seedDemo: true });
    try {
      const base = `http://127.0.0.1:${srv.port}`;
      const room = srv.store.listRooms()[0];
      const res = await fetch(`${base}/api/rooms/${room.id}/swarms`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: '打造一个校园闲置交易小程序', roles: ['scout', 'critic'], useExisting: true }),
      }).then((r) => r.json());
      expect(res.ok).toBe(true);
      expect(res.swarm.bees).toHaveLength(2);

      let swarm;
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 200));
        const list = await fetch(`${base}/api/swarms?roomId=${room.id}`).then((r) => r.json());
        swarm = list.swarms[0];
        if (swarm.status === 'done') break;
      }
      expect(swarm.status).toBe('done');
      expect(swarm.bees.every((b) => b.status === 'done' && b.output.length > 10)).toBe(true);
      expect(swarm.summary).toContain('校园闲置交易小程序');

      const hall = srv.store.listChannels(room.id).find((c) => c.kind === 'group');
      const msgs = srv.store.listMessages(hall.id);
      expect(msgs.some((m) => m.metadata?.swarmReport && m.content.includes('蜂群汇总报告'))).toBe(true);
      expect(srv.store.listTasks(room.id).some((t) => t.title.includes('蜂群协作') && t.status === 'review')).toBe(true);
    } finally {
      await srv.close();
    }
  }, 20000);
});
