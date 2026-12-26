import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, Hash, Plus, Radio, Search, X } from 'lucide-react';
import { useStore } from '../store';
import { api } from '../api';
import type { Message } from '../types';
import { MentionAvatar } from './MentionAvatar';
import { RoomSwitcher } from './RoomSwitcher';

const LAST_READ_KEY = 'nexus:channel-last-read';

function loadLastRead(): Record<string, string> {
  try {
    const raw = localStorage.getItem(LAST_READ_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function saveLastRead(map: Record<string, string>) {
  try {
    localStorage.setItem(LAST_READ_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota / permission errors
  }
}

function shortTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  if (sameDay) return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (d.getFullYear() === y.getFullYear() && d.getMonth() === y.getMonth() && d.getDate() === y.getDate()) return '昨天';
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}/${d.getDate()}`;
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

function previewOf(content: string): string {
  return String(content || '')
    .replace(/```[\s\S]*?```/g, '[代码]')
    .replace(/[#*`>_~[\]()]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 46);
}

export function Sidebar({
  onOpenWizard,
  onSelectMember,
  onMentionMember,
}: {
  onOpenWizard: (tab: string) => void;
  onSelectMember?: (memberId: string) => void;
  onMentionMember?: (name: string) => void;
}) {
  const {
    activeRoom, activeRoomId, channels, members, messages, view, activeChannelId,
    selectedMemberId, selectChannel, setView, setSelectedMemberId, toast,
  } = useStore();
  const [addingKind, setAddingKind] = useState<'group' | 'forum' | null>(null);
  const [newName, setNewName] = useState('');
  const [lastRead, setLastRead] = useState<Record<string, string>>(loadLastRead);
  const [query, setQuery] = useState('');

  const latestByChannel = useMemo(() => {
    const map: Record<string, string> = {};
    for (const m of messages) {
      if (!m.channelId) continue;
      if (!map[m.channelId] || m.createdAt > map[m.channelId]) map[m.channelId] = m.createdAt;
    }
    return map;
  }, [messages]);

  const latestMsgByChannel = useMemo(() => {
    const map: Record<string, Message> = {};
    for (const m of messages) {
      if (!m.channelId) continue;
      if (m.kind === 'system' || m.kind === 'task_event' || m.metadata?.streaming) continue;
      if (!map[m.channelId] || m.createdAt > map[m.channelId].createdAt) map[m.channelId] = m;
    }
    return map;
  }, [messages]);

  useEffect(() => {
    const activeCh = channels.find((c) => c.id === activeChannelId);
    const viewingActive = !!activeCh && ((view === 'forum' && activeCh.kind === 'forum') || (view === 'chat' && activeCh.kind === 'group'));
    setLastRead((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const cid of Object.keys(latestByChannel)) {
        const latest = latestByChannel[cid];
        if (!(cid in next)) {
          next[cid] = latest;
          changed = true;
        } else if (cid === activeChannelId && viewingActive && next[cid] !== latest && latest > next[cid]) {
          next[cid] = latest;
          changed = true;
        }
      }
      if (!changed) return prev;
      saveLastRead(next);
      return next;
    });
  }, [activeChannelId, view, messages, channels, latestByChannel]);

  const markChannelRead = (channelId: string) => {
    const target = latestByChannel[channelId] || new Date().toISOString();
    setLastRead((prev) => {
      if (prev[channelId] && prev[channelId] >= target) return prev;
      const next = { ...prev, [channelId]: target };
      saveLastRead(next);
      return next;
    });
  };

  const groupsAll = useMemo(() => channels.filter((c) => c.roomId === activeRoomId && c.kind === 'group'), [channels, activeRoomId]);
  const forumsAll = useMemo(() => channels.filter((c) => c.roomId === activeRoomId && c.kind === 'forum'), [channels, activeRoomId]);
  const botsAll = useMemo(() => members.filter((m) => m.roomId === activeRoomId && m.source !== 'human'), [members, activeRoomId]);

  const q = query.trim().toLowerCase();
  const groups = q ? groupsAll.filter((c) => c.name.toLowerCase().includes(q)) : groupsAll;
  const forums = q ? forumsAll.filter((c) => c.name.toLowerCase().includes(q)) : forumsAll;
  const bots = q ? botsAll.filter((m) => `${m.name} ${m.roleTitle}`.toLowerCase().includes(q)) : botsAll;

  const createChannel = async () => {
    if (!addingKind || !newName.trim() || !activeRoomId) return;
    try {
      const ch = await api.createChannel(activeRoomId, { name: newName.trim(), kind: addingKind });
      selectChannel(ch.id, addingKind);
      setView(addingKind === 'forum' ? 'forum' : 'chat');
      setNewName(''); setAddingKind(null);
      toast('频道已创建');
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const unreadCountFor = (channelId: string) => {
    const baseline = lastRead[channelId];
    if (!baseline) return 0;
    let count = 0;
    for (const m of messages) {
      if (m.channelId !== channelId) continue;
      if (m.kind === 'system' || m.metadata?.streaming) continue;
      if (m.createdAt > baseline) count++;
    }
    return count;
  };

  const channelItem = (ch: { id: string; name: string; kind: string }) => {
    const isActive = activeChannelId === ch.id && (view === 'forum' ? ch.kind === 'forum' : view === 'chat' && ch.kind === 'group');
    const unread = isActive ? 0 : unreadCountFor(ch.id);
    const latest = latestMsgByChannel[ch.id];
    const preview = latest
      ? `${latest.author?.name ? `${latest.author.name}：` : ''}${previewOf(latest.content)}`
      : (ch.kind === 'forum' ? '论坛版块 · 暂无主题帖' : '暂无消息，点击开始聊天');
    return (
      <button
        key={ch.id}
        type="button"
        className={`conv-item ${ch.kind === 'forum' ? 'forum' : ''} ${isActive ? 'active' : ''}`}
        onClick={() => { markChannelRead(ch.id); selectChannel(ch.id, ch.kind as 'group' | 'forum'); setView(ch.kind === 'forum' ? 'forum' : 'chat'); }}
      >
        <span className="conv-icon">{ch.kind === 'forum' ? <BookOpen size={18} /> : <Hash size={19} />}</span>
        <span className="conv-main">
          <span className="conv-top">
            <span className="conv-name">{ch.name}</span>
            <span className="conv-time">{shortTime(latest?.createdAt || latestByChannel[ch.id])}</span>
          </span>
          <span className="conv-bottom">
            <span className="conv-preview">{preview}</span>
            {unread > 0 && <span className="conv-unread">{unread > 99 ? '99+' : unread}</span>}
          </span>
        </span>
      </button>
    );
  };

  const selectMember = (id: string) => {
    if (onSelectMember) onSelectMember(id);
    else setSelectedMemberId(id);
  };

  return (
    <aside className="conv-panel">
      <div className="conv-head">
        <div className="conv-room"><RoomSwitcher /></div>
      </div>

      <div className="conv-search">
        <div className="conv-search-box">
          <Search size={15} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索频道、智能体"
            aria-label="搜索频道、智能体"
          />
          {query && (
            <button type="button" className="side-add" style={{ width: 20, height: 20 }} onClick={() => setQuery('')} aria-label="清空搜索">
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      <div className="conv-scroll">
        <div className="conv-section">
          <span className="conv-section-title">群聊频道</span>
          <button type="button" onClick={() => { setAddingKind(addingKind === 'group' ? null : 'group'); setNewName(''); }} className="side-add" title="新建群频道" aria-label="新建群频道">
            <Plus size={14} />
          </button>
        </div>
        {addingKind === 'group' && (
          <div className="conv-add-row">
            <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && createChannel()} placeholder="新群频道名称" className="input" style={{ padding: '5px 8px', fontSize: 12, height: 30 }} />
            <button type="button" onClick={createChannel} className="btn btn-primary btn-sm flex-shrink-0" aria-label="创建"><Check size={12} /></button>
            <button type="button" onClick={() => setAddingKind(null)} className="btn btn-ghost btn-sm flex-shrink-0" aria-label="取消"><X size={12} /></button>
          </div>
        )}
        <div className="space-y-0.5">{groups.map(channelItem)}</div>

        <div className="conv-section" style={{ marginTop: 6 }}>
          <span className="conv-section-title">论坛版块</span>
          <button type="button" onClick={() => { setAddingKind(addingKind === 'forum' ? null : 'forum'); setNewName(''); }} className="side-add" title="新建论坛版块" aria-label="新建论坛版块">
            <Plus size={14} />
          </button>
        </div>
        {addingKind === 'forum' && (
          <div className="conv-add-row">
            <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && createChannel()} placeholder="新论坛版块名称" className="input" style={{ padding: '5px 8px', fontSize: 12, height: 30 }} />
            <button type="button" onClick={createChannel} className="btn btn-primary btn-sm flex-shrink-0" aria-label="创建"><Check size={12} /></button>
            <button type="button" onClick={() => setAddingKind(null)} className="btn btn-ghost btn-sm flex-shrink-0" aria-label="取消"><X size={12} /></button>
          </div>
        )}
        <div className="space-y-0.5">{forums.map(channelItem)}</div>

        <div className="conv-section" style={{ marginTop: 6 }}>
          <span className="conv-section-title">智能体 · {botsAll.length}</span>
          <button type="button" onClick={() => onOpenWizard('local')} className="side-add" title="接入本地智能体" aria-label="接入本地智能体"><Plus size={14} /></button>
        </div>
        <div className="space-y-0.5">
          {bots.map((m) => {
            const active = selectedMemberId === m.id;
            const statusText = m.status === 'busy' ? '执行中…' : m.status === 'offline' ? '离线' : (m.roleTitle || '智能体');
            return (
              <button
                key={m.id}
                type="button"
                className={`conv-item ${active ? 'active' : ''}`}
                onClick={() => selectMember(m.id)}
                title={`${m.name} · ${m.roleTitle || '智能体'}（长按头像可 @）`}
              >
                <MentionAvatar member={m} size={38} onLongPress={() => onMentionMember?.(m.name)} title={`长按头像 @${m.name}`} />
                <span className="conv-main">
                  <span className="conv-top">
                    <span className="conv-name" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      {m.name}
                      {m.source === 'demo' && <span className="conv-mini-tag">演示</span>}
                    </span>
                  </span>
                  <span className="conv-bottom">
                    <span className="conv-preview" style={{ color: m.status === 'busy' ? 'var(--warn)' : undefined }}>{statusText}</span>
                  </span>
                </span>
              </button>
            );
          })}
          {botsAll.length === 0 && (
            <div className="text-center py-4 text-xs flex flex-col items-center gap-2" style={{ color: 'var(--dim)' }}>
              <span>还没有智能体</span>
              <button type="button" onClick={() => onOpenWizard('local')} className="btn btn-sm"><Plus size={12} /> 添加智能体</button>
            </div>
          )}
        </div>

        {q && groups.length === 0 && forums.length === 0 && bots.length === 0 && (
          <div className="text-center py-8 text-xs" style={{ color: 'var(--dim)' }}>没有找到匹配的频道或成员</div>
        )}
      </div>

      <div className="conv-foot">
        <button type="button" onClick={() => onOpenWizard('remote')} className="conv-invite">
          <span className="conv-invite-icon"><Radio size={16} /></span>
          <span className="flex-1 min-w-0">
            <span className="block text-[12.5px] font-medium">邀请成员与接入智能体</span>
            <span className="block font-mono text-[11px] truncate" style={{ color: 'var(--dim)' }}>邀请码 {activeRoom?.inviteCode || '—'}</span>
          </span>
        </button>
      </div>
    </aside>
  );
}
