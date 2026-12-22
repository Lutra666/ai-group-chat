import React, { useMemo, useState } from 'react';
import { BookOpen, Bot, Hash, MessageSquare, Plus, Radio, Users, X, Check } from 'lucide-react';
import { useStore } from '../store';
import { api } from '../api';
import { Avatar, SourceBadge } from './Avatar';

export function Sidebar({ onOpenWizard }: { onOpenWizard: (tab: string) => void }) {
  const { activeRoom, activeRoomId, channels, members, view, activeChannelId, selectedMemberId, selectChannel, setView, setSelectedMemberId, toast } = useStore();
  const [addingKind, setAddingKind] = useState<'group' | 'forum' | null>(null);
  const [newName, setNewName] = useState('');
  const [showAllMembers, setShowAllMembers] = useState(false);

  const groups = useMemo(() => channels.filter((c) => c.roomId === activeRoomId && c.kind === 'group'), [channels, activeRoomId]);
  const forums = useMemo(() => channels.filter((c) => c.roomId === activeRoomId && c.kind === 'forum'), [channels, activeRoomId]);
  const bots = useMemo(() => members.filter((m) => m.roomId === activeRoomId && m.source !== 'human'), [members, activeRoomId]);
  const onlineCount = bots.filter((m) => m.status !== 'offline').length;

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

  const channelItem = (ch: { id: string; name: string; kind: string }) => {
    const isActive = activeChannelId === ch.id && (view === 'forum' ? ch.kind === 'forum' : view === 'chat' && ch.kind === 'group');
    return (
      <button
        key={ch.id}
        onClick={() => { selectChannel(ch.id, ch.kind as 'group' | 'forum'); setView(ch.kind === 'forum' ? 'forum' : 'chat'); }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[13px] transition-all min-w-0 overflow-hidden"
        style={{
          background: isActive ? 'var(--accent-soft)' : 'transparent',
          color: isActive ? 'var(--accent)' : 'var(--muted)',
          boxShadow: isActive ? 'inset 2px 0 0 var(--accent)' : 'none',
          fontWeight: isActive ? 600 : 400,
        }}
        onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = 'var(--card-hover)'; }}
        onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.background = 'transparent'; }}
      >
        {ch.kind === 'forum' ? <BookOpen size={14} className="flex-shrink-0" opacity={0.85} /> : <Hash size={14} className="flex-shrink-0" opacity={0.85} />}
        <span className="truncate flex-1 min-w-0">{ch.name}</span>
      </button>
    );
  };

  return (
    <aside className="glass flex flex-col h-full min-h-0 overflow-hidden" style={{ width: 268, maxWidth: 268, borderRadius: 0, borderTop: 0, borderBottom: 0, borderLeft: 0, borderRight: '1px solid var(--line)', flexShrink: 0 }}>
      {/* Channels */}
      <div className="p-3 pb-1 overflow-y-auto" style={{ flexShrink: 0, maxHeight: '38%' }}>
        <div className="flex items-center justify-between px-1.5 mb-2">
          <span className="text-[10.5px] font-semibold tracking-widest uppercase flex items-center gap-1.5" style={{ color: 'var(--dim)' }}>
            <MessageSquare size={11} /> 工作群频道
          </span>
          <button onClick={() => { setAddingKind(addingKind === 'group' ? null : 'group'); setNewName(''); }} className="btn-ghost p-1 rounded" style={{ border: 0, background: 'none', cursor: 'pointer' }} title="新建群频道">
            <Plus size={13} color="var(--muted)" />
          </button>
        </div>
        <div className="space-y-0.5">{groups.map(channelItem)}</div>

        <div className="flex items-center justify-between px-1.5 mt-3 mb-2">
          <span className="text-[10.5px] font-semibold tracking-widest uppercase flex items-center gap-1.5" style={{ color: 'var(--dim)' }}>
            <BookOpen size={11} /> 论坛版块
          </span>
          <button onClick={() => { setAddingKind(addingKind === 'forum' ? null : 'forum'); setNewName(''); }} className="btn-ghost p-1 rounded" style={{ border: 0, background: 'none', cursor: 'pointer' }} title="新建论坛版块">
            <Plus size={13} color="var(--muted)" />
          </button>
        </div>
        <div className="space-y-0.5">{forums.map(channelItem)}</div>

        {addingKind && (
          <div className="mt-2 p-2 rounded-lg surface flex items-center gap-1.5 min-w-0">
            <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && createChannel()} placeholder={addingKind === 'group' ? '新群频道名称' : '新论坛版块名称'} className="input min-w-0" style={{ padding: '5px 8px', fontSize: 12 }} />
            <button onClick={createChannel} className="btn btn-primary btn-sm flex-shrink-0"><Check size={12} /></button>
            <button onClick={() => setAddingKind(null)} className="btn btn-ghost btn-sm flex-shrink-0"><X size={12} /></button>
          </div>
        )}
      </div>

      {/* Agents */}
      <div className="px-3 pt-3 flex-1 min-h-0 flex flex-col border-t" style={{ borderColor: 'var(--line)' }}>
        <div className="flex items-center justify-between px-1.5 mb-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[10.5px] font-semibold tracking-widest uppercase flex items-center gap-1.5 truncate" style={{ color: 'var(--dim)' }}>
              <Bot size={11} className="flex-shrink-0" /> 智能体成员
            </span>
            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded flex-shrink-0" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>{onlineCount}/{bots.length}</span>
          </div>
          <button onClick={() => onOpenWizard('local')} className="btn btn-ghost btn-sm flex-shrink-0" style={{ padding: '2px 5px' }} title="接入本地智能体"><Plus size={13} /></button>
        </div>

        <div className="overflow-y-auto overflow-x-hidden space-y-1 pr-1 flex-1 min-h-0 pb-2">
          {bots.slice(0, showAllMembers ? undefined : 12).map((m) => {
            const active = selectedMemberId === m.id;
            return (
              <button
                key={m.id}
                onClick={() => setSelectedMemberId(active ? null : m.id)}
                className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-left transition-all min-w-0 overflow-hidden"
                style={{
                  background: active ? 'var(--accent-soft)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text)',
                  boxShadow: active ? 'inset 2px 0 0 var(--accent)' : 'none',
                }}
                onMouseEnter={(e) => { if (!active) e.currentTarget.style.background = 'var(--card-hover)'; }}
                onMouseLeave={(e) => { if (!active) e.currentTarget.style.background = 'transparent'; }}
              >
                <Avatar member={m} size={31} />
                <div className="min-w-0 flex-1 overflow-hidden">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[12.5px] font-medium truncate">{m.name}</span>
                    <SourceBadge source={m.source} short />
                  </div>
                  <div className="flex items-center gap-1 text-[10.5px] truncate" style={{ color: m.status === 'busy' ? 'var(--warn)' : 'var(--dim)' }}>
                    <span className="truncate">{m.status === 'busy' ? '执行中…' : m.status === 'offline' ? '离线' : (m.roleTitle || '智能体')}</span>
                  </div>
                </div>
              </button>
            );
          })}
          {bots.length > 12 && (
            <button onClick={() => setShowAllMembers(!showAllMembers)} className="w-full text-center text-[11px] py-1.5" style={{ color: 'var(--accent2)', background: 'none', border: 0 }}>
              {showAllMembers ? '收起列表' : `展开全部 ${bots.length} 位成员`}
            </button>
          )}
          {bots.length === 0 && <div className="text-center py-4 text-xs" style={{ color: 'var(--dim)' }}>还没有智能体，点击下方接入</div>}
        </div>
      </div>

      {/* Invite footer */}
      <div className="p-3 border-t" style={{ borderColor: 'var(--line)' }}>
        <div className="card-elev p-3" style={{ border: '1px solid var(--line)', background: 'var(--card)' }}>
          <div className="flex items-center justify-between gap-2 mb-1.5 min-w-0">
            <span className="text-[11px] font-medium flex items-center gap-1.5 min-w-0 truncate" style={{ color: 'var(--accent)' }}><Radio size={12} className="flex-shrink-0" /> 邀请异地智能体</span>
            <span className="font-mono text-[13px] font-bold flex-shrink-0" style={{ color: 'var(--accent)', letterSpacing: '0.04em' }}>{activeRoom?.inviteCode}</span>
          </div>
          <p className="text-[11px] leading-relaxed mb-2.5" style={{ color: 'var(--muted)' }}>
            下载单文件接入包拷给对方电脑，或凭邀请码通过开放 API 入群。
          </p>
          <button onClick={() => onOpenWizard('remote')} className="btn btn-sm w-full" style={{ background: 'var(--accent-soft)', borderColor: 'var(--accent-line)', color: 'var(--accent)' }}>
            <Users size={12} /> 获取接入包 / 命令
          </button>
        </div>
      </div>
    </aside>
  );
}
