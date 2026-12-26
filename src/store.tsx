import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { apiFetch, setAdminToken } from './utils/http';
import { capMessagesByRoom, mergeByIdPreservingNewer, resolveActiveChannelId } from './storeHelpers';
import { takeUpdateNotice } from './lib/liveUpdate';
import type { BootstrapData, Channel, Member, Message, NetworkInfo, Room, RoundtableState, RunItem, TaskItem } from './types';

export interface Toast { id: number; text: string; type?: 'ok' | 'error' | 'info' }

interface StoreShape {
  ready: boolean; connected: boolean;
  rooms: Room[]; activeRoom: Room | null; activeRoomId: string;
  channels: Channel[]; members: Member[]; tasks: TaskItem[]; messages: Message[]; runs: RunItem[];
  humanMember: Member | null; network: NetworkInfo | null; roundtable: RoundtableState;
  view: 'chat' | 'forum' | 'board'; activeChannelId: string | null;
  selectedMemberId: string | null; toasts: Toast[];
  setView: (v: 'chat' | 'forum' | 'board') => void;
  setActiveChannelId: (id: string) => void;
  selectChannel: (id: string, kind?: 'group' | 'forum') => void;
  setActiveRoomId: (id: string) => void;
  setSelectedMemberId: (id: string | null) => void;
  toast: (text: string, type?: 'ok' | 'error' | 'info') => void;
  refresh: () => Promise<void>;
}

type ChannelSelection = Record<string, { chat: string | null; forum: string | null }>;

const IDLE_ROUNDTABLE: RoundtableState = {
  active: false, round: 0, maxRounds: 0, queue: [], currentIndex: 0, currentMemberId: null, paused: false,
};

const Ctx = createContext<StoreShape | null>(null);

function upsert<T extends { id: string }>(list: T[], item: T, prepend = false): T[] {
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx === -1) return prepend ? [item, ...list] : [...list, item];
  const next = [...list];
  next[idx] = { ...list[idx], ...item };
  return next;
}

function upsertMany<T extends { id: string }>(list: T[], incoming: T[]): T[] {
  let next = list;
  for (const item of incoming) next = upsert(next, item);
  return next;
}

function sortMessages(list: Message[]): Message[] {
  return [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [connected, setConnected] = useState(false);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [activeRoomId, setActiveRoomIdState] = useState('');
  const [channels, setChannels] = useState<Channel[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [runs, setRuns] = useState<RunItem[]>([]);
  const [humanMember, setHumanMember] = useState<Member | null>(null);
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [roundtables, setRoundtables] = useState<Record<string, RoundtableState>>({});
  const [view, setView] = useState<'chat' | 'forum' | 'board'>('chat');
  const [channelSelection, setChannelSelection] = useState<ChannelSelection>({});
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(1);

  const activeRoomIdRef = useRef('');
  const channelsRef = useRef<Channel[]>([]);
  const roomsRef = useRef<Room[]>([]);
  const wasDisconnected = useRef(false);

  useEffect(() => { activeRoomIdRef.current = activeRoomId; }, [activeRoomId]);
  useEffect(() => { channelsRef.current = channels; }, [channels]);
  useEffect(() => { roomsRef.current = rooms; }, [rooms]);

  const toast = useCallback((text: string, type: 'ok' | 'error' | 'info' = 'ok') => {
    const id = toastId.current++;
    setToasts((t) => [...t.slice(-3), { id, text, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600);
  }, []);

  const applyBootstrap = useCallback((d: BootstrapData, opts?: { merge?: boolean }) => {
    const merge = !!opts?.merge;
    const adminToken = (d as BootstrapData & { adminToken?: string }).adminToken;
    if (adminToken) setAdminToken(adminToken);

    setRooms((prev) => {
      const next = merge ? upsertMany(prev, d.rooms) : d.rooms;
      roomsRef.current = next;
      return next;
    });
    setActiveRoomIdState((cur) => {
      const next = cur || d.room?.id || d.rooms[0]?.id || '';
      activeRoomIdRef.current = next;
      return next;
    });
    setChannels((prev) => {
      const next = merge ? upsertMany(prev, d.channels) : d.channels;
      channelsRef.current = next;
      return next;
    });
    setMembers((prev) => (merge ? mergeByIdPreservingNewer(d.members, prev) : d.members));
    setTasks((prev) => (merge ? mergeByIdPreservingNewer(d.tasks, prev) : d.tasks));
    setMessages((prev) => {
      const incoming = sortMessages(d.messages || []);
      const merged = merge ? mergeByIdPreservingNewer(incoming, prev) : incoming;
      return capMessagesByRoom(merged, 600);
    });
    setRuns((prev) => (merge ? upsertMany(prev, d.runs).slice(0, 80) : d.runs));
    setHumanMember(d.humanMember);
    setNetwork(d.network);
    if (d.roundtable) {
      const rtRoomId = d.room?.id || activeRoomIdRef.current;
      if (rtRoomId) setRoundtables((prev) => ({ ...prev, [rtRoomId]: d.roundtable! }));
    }
    setReady(true);
  }, []);

  const refresh = useCallback(async () => {
    const d = await api.bootstrap();
    applyBootstrap(d, { merge: true });
  }, [applyBootstrap]);

  const syncAfterReconnect = useCallback(async () => {
    try {
      await refresh();
    } catch (e: any) {
      console.warn('[store] 断线重连补拉失败：', e?.message || e);
    }
  }, [refresh]);

  useEffect(() => {
    refresh().then(() => {
      const updatedVersion = takeUpdateNotice();
      if (updatedVersion) toast(`界面已热更新到 v${updatedVersion}`);
    }).catch((e) => toast(`连接中枢失败：${e.message}`, 'error'));
  }, [refresh, toast]);

  const setActiveRoomId = useCallback((id: string) => {
    activeRoomIdRef.current = id;
    setActiveRoomIdState(id);
    setChannelSelection((prev) => {
      const cur = prev[id];
      const chat = resolveActiveChannelId(channelsRef.current, id, 'group', cur?.chat);
      const forum = resolveActiveChannelId(channelsRef.current, id, 'forum', cur?.forum);
      if (cur && cur.chat === chat && cur.forum === forum) return prev;
      return { ...prev, [id]: { chat, forum } };
    });
  }, []);

  const selectChannel = useCallback((id: string, kindHint?: 'group' | 'forum') => {
    const real = channelsRef.current.find((c) => c.id === id);
    const kind: 'group' | 'forum' = real?.kind || kindHint || 'group';
    const roomId = real?.roomId || activeRoomIdRef.current;
    if (!roomId) return;
    setChannelSelection((prev) => {
      const cur = prev[roomId] || { chat: null, forum: null };
      if (kind === 'forum' && cur.forum === id) return prev;
      if (kind !== 'forum' && cur.chat === id) return prev;
      return {
        ...prev,
        [roomId]: kind === 'forum' ? { ...cur, forum: id } : { ...cur, chat: id },
      };
    });
  }, []);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const fetchRoomChannels = async (roomId: string) => {
      try {
        const res = await apiFetch(`/api/rooms/${encodeURIComponent(roomId)}/channels`);
        if (!res.ok) return;
        const chs = (await res.json()) as Channel[];
        if (!Array.isArray(chs)) return;
        setChannels((prev) => {
          const next = upsertMany(prev, chs);
          channelsRef.current = next;
          return next;
        });
      } catch {
        // ignore channel fetch failure; next bootstrap/reconnect will merge
      }
    };

    const connectWs = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${location.host}/ws/client`);
      ws.onopen = () => {
        setConnected(true);
        if (wasDisconnected.current) {
          wasDisconnected.current = false;
          void syncAfterReconnect();
        }
      };
      ws.onclose = () => {
        setConnected(false);
        wasDisconnected.current = true;
        if (!stopped) timer = setTimeout(connectWs, 2500);
      };
      ws.onmessage = (ev) => {
        let data: any;
        try { data = JSON.parse(ev.data); } catch { return; }
        if (data.type === 'message.created' && data.message) {
          setMessages((list) => capMessagesByRoom(upsert(list, data.message), 600));
        } else if (data.type === 'message.updated' && data.message) {
          setMessages((list) => capMessagesByRoom(upsert(list, data.message), 600));
        } else if (data.type === 'member.updated' && data.member) {
          setMembers((list) => upsert(list, data.member));
        } else if (data.type === 'member.deleted') {
          setMembers((list) => list.filter((m) => m.id !== data.memberId));
          setSelectedMemberId((cur) => (cur === data.memberId ? null : cur));
        } else if (data.type === 'task.created' && data.task) {
          setTasks((list) => upsert(list, data.task));
        } else if (data.type === 'task.updated' && data.task) {
          setTasks((list) => upsert(list, data.task));
        } else if (data.type === 'channel.created' && data.channel) {
          setChannels((list) => upsert(list, data.channel));
        } else if (data.type === 'room.updated' && data.room) {
          const room = data.room as Room;
          const isNewRoom = data.created === true || !roomsRef.current.some((r) => r.id === room.id);
          setRooms((list) => {
            const next = upsert(list, room);
            roomsRef.current = next;
            return next;
          });
          if (isNewRoom) void fetchRoomChannels(room.id);
        } else if (data.type === 'run.started' && data.run) {
          setRuns((list) => upsert(list, data.run, true).slice(0, 80));
        } else if (data.type === 'run.finished' && data.run) {
          setRuns((list) => upsert(list, data.run, true).slice(0, 80));
        } else if (data.type === 'roundtable.state' && data.state) {
          const roomId = data.roomId || activeRoomIdRef.current;
          if (roomId) {
            setRoundtables((prev) => ({ ...prev, [roomId]: data.state }));
          }
          if (roomId === activeRoomIdRef.current && data.state.channelId) {
            const ch = channelsRef.current.find((c) => c.id === data.state.channelId);
            if (ch && ch.roomId === roomId && ch.kind === 'group') {
              setChannelSelection((prev) => {
                const cur = prev[roomId] || { chat: null, forum: null };
                if (cur.chat === ch.id) return prev;
                return { ...prev, [roomId]: { ...cur, chat: ch.id } };
              });
            }
          }
        }
      };
    };
    connectWs();
    return () => {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
      if (ws) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onclose = null;
        ws.close();
      }
    };
  }, [syncAfterReconnect]);

  const activeRoom = useMemo(() => rooms.find((r) => r.id === activeRoomId) || rooms[0] || null, [rooms, activeRoomId]);
  const currentRoomId = activeRoom?.id || '';
  const roundtable = useMemo(() => roundtables[currentRoomId] || IDLE_ROUNDTABLE, [roundtables, currentRoomId]);

  const activeChannelId = useMemo(() => {
    const sel = channelSelection[currentRoomId];
    if (view === 'forum') return resolveActiveChannelId(channels, currentRoomId, 'forum', sel?.forum);
    return resolveActiveChannelId(channels, currentRoomId, 'group', sel?.chat);
  }, [channels, currentRoomId, view, channelSelection]);

  const setActiveChannelIdCompat = useCallback((id: string) => {
    selectChannel(id, view === 'forum' ? 'forum' : 'group');
  }, [selectChannel, view]);

  const value = useMemo<StoreShape>(() => ({
    ready, connected, rooms, activeRoom, activeRoomId: currentRoomId, channels, members, tasks, messages, runs,
    humanMember, network, roundtable, view, activeChannelId, selectedMemberId, toasts,
    setView, setActiveChannelId: setActiveChannelIdCompat,
    selectChannel, setActiveRoomId, setSelectedMemberId, toast, refresh,
  }), [ready, connected, rooms, activeRoom, currentRoomId, channels, members, tasks, messages, runs, humanMember, network, roundtable, view, activeChannelId, selectedMemberId, toasts, setActiveChannelIdCompat, selectChannel, setActiveRoomId, toast, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore outside provider');
  return v;
}
