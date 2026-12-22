import { describe, it, expect } from 'vitest';
import {
  mergeByIdPreservingNewer,
  capMessagesByRoom,
  resolveActiveChannelId,
} from '../src/storeHelpers.ts';

describe('prod-frontend storeHelpers', () => {
  it('mergeByIdPreservingNewer 合并 server 与 local，保留更新版本与刚到的 WS 消息 C', () => {
    const server = [
      { id: 'A', createdAt: '2026-12-22T10:00:00.000Z', content: 'server-A' },
      { id: 'B', createdAt: '2026-12-22T10:01:00.000Z', updatedAt: '2026-12-22T10:01:00.000Z', content: 'server-B' },
    ];
    const local = [
      { id: 'B', createdAt: '2026-12-22T10:01:00.000Z', updatedAt: '2026-12-22T10:05:00.000Z', content: 'local-newer-B' },
      { id: 'C', createdAt: '2026-12-22T10:06:00.000Z', content: 'ws-C' },
    ];
    const merged = mergeByIdPreservingNewer(server, local);
    const ids = merged.map((m) => m.id);
    expect(ids).toContain('A');
    expect(ids).toContain('B');
    expect(ids).toContain('C');
    expect(merged).toHaveLength(3);
    expect(merged.find((m) => m.id === 'B').content).toBe('local-newer-B');
    expect(merged.find((m) => m.id === 'A').content).toBe('server-A');
  });

  it('mergeByIdPreservingNewer 在 local 较旧时采用 server 版本', () => {
    const server = [{ id: 'X', createdAt: '2026-12-22T10:00:00.000Z', updatedAt: '2026-12-22T11:00:00.000Z', v: 'server' }];
    const local = [{ id: 'X', createdAt: '2026-12-22T10:00:00.000Z', updatedAt: '2026-12-22T10:30:00.000Z', v: 'local' }];
    expect(mergeByIdPreservingNewer(server, local)[0].v).toBe('server');
  });

  it('capMessagesByRoom 每个房间裁剪到上限 600 且保留每房最新', () => {
    const all = [];
    for (const roomId of ['r1', 'r2']) {
      for (let i = 0; i < 700; i++) {
        all.push({
          id: `${roomId}-${i}`,
          roomId,
          createdAt: new Date(Date.UTC(2026, 11, 22, 0, 0, i)).toISOString(),
        });
      }
    }
    // 打乱顺序确保按 createdAt 裁剪而非数组下标
    const shuffled = [...all].reverse();
    const capped = capMessagesByRoom(shuffled, 600);
    expect(capped).toHaveLength(1200);
    for (const roomId of ['r1', 'r2']) {
      const roomMsgs = capped.filter((m) => m.roomId === roomId);
      expect(roomMsgs).toHaveLength(600);
      const indices = roomMsgs.map((m) => Number(m.id.split('-')[1]));
      expect(Math.min(...indices)).toBe(100);
      expect(Math.max(...indices)).toBe(699);
    }
  });

  it('resolveActiveChannelId 防止跨房间与跨 kind 污染', () => {
    const channels = [
      { id: 'g1', roomId: 'roomA', kind: 'group' },
      { id: 'f1', roomId: 'roomA', kind: 'forum' },
      { id: 'g2', roomId: 'roomB', kind: 'group' },
      { id: 'f2', roomId: 'roomB', kind: 'forum' },
      { id: 'g2b', roomId: 'roomB', kind: 'group' },
    ];
    // preferred 属于其他房间 -> 回退当前房 group 首个
    expect(resolveActiveChannelId(channels, 'roomB', 'group', 'g1')).toBe('g2');
    // preferred kind 不符（forum id 放进 chat）-> 回退当前房 group 首个
    expect(resolveActiveChannelId(channels, 'roomB', 'group', 'f2')).toBe('g2');
    // preferred 合法 -> 保留
    expect(resolveActiveChannelId(channels, 'roomB', 'group', 'g2b')).toBe('g2b');
    // forum 槽位校验
    expect(resolveActiveChannelId(channels, 'roomB', 'forum', 'g2')).toBe('f2');
    // 房间无对应 kind 频道或 roomId 为空
    expect(resolveActiveChannelId(channels, 'roomC', 'group', 'g1')).toBeNull();
    expect(resolveActiveChannelId(channels, '', 'group', 'g1')).toBeNull();
  });
});
