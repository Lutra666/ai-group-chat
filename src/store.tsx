import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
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
  selectChannel: (id: string, kind: 'group' | 'forum') => void;
  setActiveRoomId: (id: string) => void;
  setSelectedMemberId: (id: string | null) => void;
  toast: (text: string, type?: 'ok' | 'error' | 'info') => void;
  refresh: () => Promise<void>;
}

const Ctx = createContext<StoreShape | null>(null);

function upsert<T extends { id: string }>(list: T[], item: T, prepend = false): T[] {
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx === -1) return prepend ? [item, ...list] : [...list, item];
  const next = [...list];
  next[idx] = { ...list[idx], ...item };
  return next;
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [connected, setConnected] = useState(false);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [activeRoomId, setActiveRoomId] = useState('');
  const [channels, setChannels] = useState<Channel[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [runs, setRuns] = useState<RunItem[]>([]);
  const [humanMember, setHumanMember] = useState<Member | null>(null);
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [roundtable, setRoundtable] = useState<RoundtableState>({ active: false, round: 0, maxRounds: 0, queue: [], currentIndex: 0, currentMemberId: null, paused: false });
  const [view, setView] = useState<'chat' | 'forum' | 'board'>('chat');
  const [channelByView, setChannelByView] = useState<{ chat: string | null; forum: string | null }>({ chat: null, forum: null });
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(1);

  const toast = useCallback((text: string, type: 'ok' | 'error' | 'info' = 'ok') => {
    const id = toastId.current++;
    setToasts((t) => [...t.slice(-3), { id, text, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600);
  }, []);

  const applyBootstrap = useCallback((d: BootstrapData) => {
    setRooms(d.rooms);
    setActiveRoomId((cur) => cur || d.room?.id || d.rooms[0]?.id || '');
    setChannels(d.channels);
    setMembers(d.members);
    setTasks(d.tasks);
    setMessages(d.messages.sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
    setRuns(d.runs);
    setHumanMember(d.humanMember);
    setNetwork(d.network);
    if (d.roundtable) setRoundtable(d.roundtable);
    setChannelByView((prev) => {
      const gs = d.channels.filter((c) => c.roomId === d.room?.id && c.kind === 'group');
      const fs = d.channels.filter((c) => c.roomId === d.room?.id && c.kind === 'forum');
      return {
        chat: prev.chat && gs.some((c) => c.id === prev.chat) ? prev.chat : gs[0]?.id || null,
        forum: prev.forum && fs.some((c) => c.id === prev.forum) ? prev.forum : fs[0]?.id || null,
      };
    });
    setReady(true);
  }, []);

  const refresh = useCallback(async () => {
    const d = await api.bootstrap();
    applyBootstrap(d);
  }, [applyBootstrap]);

  useEffect(() => { refresh().catch((e) => toast(`连接中枢失败：${e.message}`, 'error')); }, [refresh, toast]);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let stopped = false;
    let timer: any;
    const connectWs = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${location.host}/ws/client`);
      ws.onopen = () => setConnected(true);
      ws.onclose = () => {
        setConnected(false);
        if (!stopped) timer = setTimeout(connectWs, 2500);
      };
      ws.onmessage = (ev) => {
        let data: any;
        try { data = JSON.parse(ev.data); } catch { return; }
        if (data.type === 'message.created' && data.message) {
          setMessages((list) => upsert(list, data.message));
        } else if (data.type === 'message.updated' && data.message) {
          setMessages((list) => upsert(list, data.message));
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
          setRooms((list) => upsert(list, data.room));
        } else if (data.type === 'run.started' && data.run) {
          setRuns((list) => upsert(list, data.run, true).slice(0, 80));
        } else if (data.type === 'run.finished' && data.run) {
          setRuns((list) => upsert(list, data.run, true).slice(0, 80));
        } else if (data.type === 'roundtable.state') {
          setRoundtable(data.state);
          if (data.state?.channelId) {
            setChannelByView((prev) => ({ ...prev, chat: data.state.channelId }));
          }
        }
      };
    };
    connectWs();
    return () => { stopped = true; clearTimeout(timer); ws?.close(); };
  }, []);

  const activeRoom = useMemo(() => rooms.find((r) => r.id === activeRoomId) || rooms[0] || null, [rooms, activeRoomId]);
  const activeChannelId = view === 'forum' ? channelByView.forum : channelByView.chat;

  // Make setActiveChannelId work for explicit group/forum selection
  const selectChannel = useCallback((id: string, kind: 'group' | 'forum') => {
    setChannelByView((prev) => (kind === 'forum' ? { ...prev, forum: id } : { ...prev, chat: id }));
  }, []);

  const value = useMemo<StoreShape>(() => ({
    ready, connected, rooms, activeRoom, activeRoomId: activeRoom?.id || '', channels, members, tasks, messages, runs,
    humanMember, network, roundtable, view, activeChannelId, selectedMemberId, toasts,
    setView, setActiveChannelId: (id: string) => selectChannel(id, view === 'forum' ? 'forum' : 'group'),
    selectChannel, setActiveRoomId, setSelectedMemberId, toast, refresh,
  }), [ready, connected, rooms, activeRoom, channels, members, tasks, messages, runs, humanMember, network, roundtable, view, activeChannelId, selectedMemberId, toasts, setActiveRoomId, setSelectedMemberId, toast, refresh, selectChannel]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore outside provider');
  return v;
}
