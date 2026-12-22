export interface ChannelLike {
  id: string;
  roomId: string;
  kind: 'group' | 'forum';
}

function itemTimestamp(item: { createdAt?: string; updatedAt?: string }): string {
  const c = item.createdAt || '';
  const u = item.updatedAt || '';
  return u > c ? u : c;
}

/**
 * Merge server list into local list by id without losing in-flight / WS-pushed items.
 * For same id, the version with newer updatedAt/createdAt wins; result sorted by createdAt stably.
 */
export function mergeByIdPreservingNewer<
  T extends { id: string; createdAt?: string; updatedAt?: string },
>(serverList: T[], localList: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of serverList) map.set(item.id, item);
  for (const local of localList) {
    const server = map.get(local.id);
    if (!server) {
      map.set(local.id, local);
    } else if (itemTimestamp(local) > itemTimestamp(server)) {
      map.set(local.id, local);
    }
  }
  const merged = Array.from(map.values());
  return merged
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const ca = a.item.createdAt || '';
      const cb = b.item.createdAt || '';
      if (ca !== cb) return ca < cb ? -1 : 1;
      return a.index - b.index;
    })
    .map((x) => x.item);
}

/**
 * Keep at most perRoomMax newest messages per roomId (by createdAt), sorted by createdAt.
 */
export function capMessagesByRoom<T extends { id: string; roomId: string; createdAt: string }>(
  messages: T[],
  perRoomMax = 600,
): T[] {
  if (perRoomMax <= 0) return [];
  const byRoom = new Map<string, { item: T; index: number }[]>();
  messages.forEach((item, index) => {
    const list = byRoom.get(item.roomId);
    const entry = { item, index };
    if (list) list.push(entry);
    else byRoom.set(item.roomId, [entry]);
  });
  const keep = new Set<string>();
  for (const entries of byRoom.values()) {
    entries.sort((a, b) => {
      if (a.item.createdAt !== b.item.createdAt) return a.item.createdAt < b.item.createdAt ? -1 : 1;
      return a.index - b.index;
    });
    for (const e of entries.slice(-perRoomMax)) keep.add(e.item.id);
  }
  return messages.filter((m) => keep.has(m.id));
}

/**
 * Resolve active channel id strictly within (roomId, kind), falling back to first matching channel.
 */
export function resolveActiveChannelId(
  channels: ChannelLike[],
  roomId: string | null | undefined,
  kind: 'group' | 'forum',
  preferredId: string | null | undefined,
): string | null {
  if (!roomId) return null;
  const matching = channels.filter((c) => c.roomId === roomId && c.kind === kind);
  if (preferredId && matching.some((c) => c.id === preferredId)) return preferredId;
  return matching[0]?.id || null;
}
