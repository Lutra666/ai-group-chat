import { describe, expect, it } from 'vitest';
import { createDatabase } from '../server/db.js';
import { seedWorkspace } from '../server/seed.js';
import { startServer } from '../server/index.js';

describe('seedWorkspace default members', () => {
  it('生产默认种子仅创建群主，不植入演示成员', () => {
    const store = createDatabase(':memory:');
    try {
      const { room } = seedWorkspace(store, { includeDemo: false });
      const members = store.listMembers(room.id);
      expect(members.map((m) => m.source)).toEqual(['human']);
      expect(members.some((m) => m.source === 'demo')).toBe(false);
    } finally {
      store.close();
    }
  });

  it('显式 includeDemo / seedDemo=true 保留演示成员（供测试与演示）', async () => {
    const store = createDatabase(':memory:');
    try {
      const { room } = seedWorkspace(store);
      expect(store.listMembers(room.id).filter((m) => m.source === 'demo')).toHaveLength(4);
    } finally {
      store.close();
    }
    const srv = await startServer({ port: 0, host: '127.0.0.1', dbPath: ':memory:', discovery: false });
    try {
      const room = srv.store.listRooms()[0];
      expect(srv.store.listMembers(room.id).some((m) => m.source === 'demo')).toBe(false);
    } finally {
      await srv.close();
    }
  }, 30000);
});
