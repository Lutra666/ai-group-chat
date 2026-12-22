import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign, Check, ClipboardList, CornerUpLeft, HelpCircle, ListPlus, Loader2, MessagesSquare, Pause, Pin, Play,
  RotateCcw, Send, SkipForward, Sparkles, Square, X,
} from 'lucide-react';
import { useStore } from '../store';
import { api } from '../api';
import type { Member, Message, TaskItem } from '../types';
import { Avatar, SourceBadge } from './Avatar';
import { Markdown } from './Markdown';

const timeStr = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

function TaskFromMessageModal({ message, onClose }: { message: Message; onClose: () => void }) {
  const { members, activeRoomId, toast } = useStore();
  const bots = members.filter((m) => m.roomId === activeRoomId && m.source !== 'human');
  const [title, setTitle] = useState(message.title || message.content.replace(/[#*`]/g, '').slice(0, 36));
  const [assignee, setAssignee] = useState('');
  const [autoRun, setAutoRun] = useState(true);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      await api.messageToTask(message.id, { title: title.trim(), assigneeMemberId: assignee || null, autoRun });
      toast(autoRun && assignee ? '任务已创建并指派智能体执行' : '已转为看板任务');
      onClose();
    } catch (e: any) { toast(e.message, 'error'); }
    setBusy(false);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
        <div className="p-5 border-b flex items-center justify-between" style={{ borderColor: 'var(--line)' }}>
          <div className="font-semibold flex items-center gap-2"><ListPlus size={16} color="var(--accent)" /> 消息转为任务</div>
          <button onClick={onClose} className="btn btn-ghost btn-sm"><X size={15} /></button>
        </div>
        <div className="p-5 space-y-4">
          <div><label className="label">任务标题</label><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div>
            <label className="label">指派给智能体（可选）</label>
            <select className="input" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">暂不指派（仅在看板记录）</option>
              {bots.map((m) => <option key={m.id} value={m.id}>{m.name} · {m.roleTitle}</option>)}
            </select>
          </div>
          <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--muted)' }}>
            <input type="checkbox" checked={autoRun} onChange={(e) => setAutoRun(e.target.checked)} disabled={!assignee} />
            创建后立即让该智能体开始执行（完成后自动回传群里）
          </label>
        </div>
        <div className="p-4 border-t flex justify-end gap-2" style={{ borderColor: 'var(--line)' }}>
          <button onClick={onClose} className="btn">取消</button>
          <button onClick={submit} disabled={busy || !title.trim()} className="btn btn-primary">{busy ? '创建中…' : '创建任务'}</button>
        </div>
      </div>
    </div>
  );
}

const TASK_STATUS_META: Record<TaskItem['status'], { label: string; chip: string; color: string }> = {
  doing: { label: '进行中', chip: 'chip-cyan', color: 'var(--accent2)' },
  review: { label: '待验收', chip: 'chip-amber', color: 'var(--warn)' },
  done: { label: '已完成', chip: 'chip-lime', color: 'var(--accent)' },
  todo: { label: '待办', chip: '', color: 'var(--muted)' },
};

function TaskActionButtons({ taskId, compact = false }: { taskId: string; compact?: boolean }) {
  const { toast } = useStore();
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);

  const patchTask = async (kind: 'approve' | 'reject') => {
    if (busy) return;
    setBusy(kind);
    try {
      const res = await fetch('/api/tasks/' + taskId, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(kind === 'approve' ? { status: 'done' } : { status: 'doing', runAgent: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      toast(kind === 'approve' ? '已验收通过，任务完成' : '已打回并通知智能体修改');
    } catch (e: any) {
      toast(e.message || '任务操作失败', 'error');
    }
    setBusy(null);
  };

  return (
    <div className={`flex items-center gap-1.5 flex-shrink-0 ${compact ? '' : 'flex-wrap'}`}>
      <button
        onClick={() => patchTask('approve')}
        disabled={!!busy}
        className="btn btn-primary btn-sm"
        style={{ fontSize: 11, padding: '3px 8px' }}
        title="验收通过并完成该任务"
      >
        <Check size={11} /> {busy === 'approve' ? '处理中…' : '通过验收'}
      </button>
      <button
        onClick={() => patchTask('reject')}
        disabled={!!busy}
        className="btn btn-sm"
        style={{ fontSize: 11, padding: '3px 8px' }}
        title="打回任务并通知智能体修改"
      >
        <RotateCcw size={11} /> {busy === 'reject' ? '打回中…' : '打回修改'}
      </button>
    </div>
  );
}

function MessageItem({ m, allMessages, onReply, onTask, highlight }: {
  m: Message; allMessages: Message[]; onReply: (m: Message) => void; onTask: (m: Message) => void; highlight?: boolean;
}) {
  const { humanMember, toast, members, tasks } = useStore();
  const [openThread, setOpenThread] = useState(false);
  const isHuman = m.author?.source === 'human' || m.authorMemberId === humanMember?.id;
  const authorMember = m.author || members.find((x) => x.id === m.authorMemberId);
  const replies = useMemo(() => allMessages.filter((x) => x.replyToId === m.id || (x.parentId === m.id && x.id !== m.id)), [allMessages, m.id]);
  const quoted = m.replyToId ? allMessages.find((x) => x.id === m.replyToId) : null;
  const linkedTask = m.metadata?.taskId && !m.metadata?.streaming
    ? tasks.find((t) => t.id === m.metadata.taskId)
    : null;
  const taskMeta = linkedTask ? (TASK_STATUS_META[linkedTask.status] || TASK_STATUS_META.todo) : null;

  useEffect(() => { if (highlight) setOpenThread(true); }, [highlight]);

  const react = async (emoji: string) => {
    try { await api.react(m.id, emoji, humanMember?.id || 'me'); } catch (e: any) { toast(e.message, 'error'); }
  };
  const togglePin = async () => {
    try { await api.updateMessage(m.id, { pinned: !m.pinned }); } catch (e: any) { toast(e.message, 'error'); }
  };

  return (
    <div className={`msg-row msg-enter ${isHuman ? 'msg-row-human' : ''}`} id={`msg-${m.id}`}>
      <div className="flex gap-3 items-start">
        <Avatar member={authorMember || null} name={m.author?.name || (m.authorMemberId ? 'AI' : 'SYS')} size={34} color={m.metadata?.color} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <span className="font-semibold text-[13px]">{m.author?.name || (authorMember?.name || '系统')}</span>
            {authorMember && <SourceBadge source={authorMember.source} short />}
            {m.author?.roleTitle && <span className="text-[11px]" style={{ color: 'var(--dim)' }}>{m.author.roleTitle}</span>}
            <span className="font-mono text-[10.5px]" style={{ color: 'var(--dim)' }}>{timeStr(m.createdAt)}</span>
            {m.pinned && <span className="chip chip-lime" style={{ fontSize: 10 }}><Pin size={9} /> 置顶</span>}
            {m.metadata?.streaming && <span className="chip chip-amber" style={{ fontSize: 10 }}>执行中</span>}
          </div>

          {quoted && (
            <div className="mb-2 px-3 py-1.5 rounded-md text-xs border-l-2 truncate" style={{ background: 'var(--card)', borderColor: 'var(--accent2)', color: 'var(--muted)' }}>
              回复 @{quoted.author?.name || '成员'}：{quoted.content.slice(0, 90)}
            </div>
          )}

          <div className={m.metadata?.streaming ? 'streaming-caret' : ''} style={{ fontSize: 14, lineHeight: 1.75 }}>
            <Markdown text={m.content} />
          </div>

          {linkedTask && taskMeta && (
            <div className="surface mt-2 px-3 py-2 flex items-center justify-between gap-2.5 flex-wrap" style={{ background: 'var(--card-hover)', borderColor: 'var(--line)' }}>
              <div className="flex items-center gap-2 min-w-0 text-xs">
                <ClipboardList size={13} className="flex-shrink-0" color={taskMeta.color} />
                <span className={`chip ${taskMeta.chip} flex-shrink-0`} style={{ fontSize: 10, padding: '1px 7px' }}>{taskMeta.label}</span>
                <span className="truncate font-medium" style={{ color: 'var(--muted)' }} title={linkedTask.title}>{linkedTask.title}</span>
              </div>
              {(linkedTask.status === 'review' || linkedTask.status === 'doing') && (
                <TaskActionButtons taskId={linkedTask.id} compact />
              )}
            </div>
          )}

          {(m.reactions.length > 0 || m.metadata?.durationMs) && (
            <div className="flex items-center gap-2 mt-2 flex-wrap">
              {m.reactions.map((r) => (
                <button key={r.emoji} onClick={() => react(r.emoji)} className="chip" style={{ cursor: 'pointer' }}>{r.emoji} {r.count}</button>
              ))}
              {m.metadata?.durationMs && !m.metadata?.streaming && (
                <span className="font-mono text-[10px]" style={{ color: 'var(--dim)' }}>{(m.metadata.durationMs / 1000).toFixed(1)}s</span>
              )}
            </div>
          )}

          {/* Reply thread summary */}
          {replies.length > 0 && (
            <div className="mt-2">
              <button onClick={() => setOpenThread(!openThread)} className="text-[11.5px] flex items-center gap-1.5" style={{ color: 'var(--accent2)', background: 'none', border: 0, padding: 0 }}>
                <CornerUpLeft size={11} /> {openThread ? '收起回复' : `展开 ${replies.length} 条回复`}
              </button>
              {openThread && (
                <div className="mt-2 pl-3 space-y-2 border-l" style={{ borderColor: 'var(--accent2-line)' }}>
                  {replies.map((r) => (
                    <div key={r.id} className="flex gap-2 items-start">
                      <Avatar member={r.author || members.find((x) => x.id === r.authorMemberId)} size={24} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 text-[11px] mb-0.5">
                          <span className="font-medium" style={{ color: 'var(--text)' }}>{r.author?.name || '成员'}</span>
                          <span style={{ color: 'var(--dim)' }}>{timeStr(r.createdAt)}</span>
                        </div>
                        <Markdown text={r.content} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {!m.metadata?.streaming && (
          <div className="msg-actions flex items-center gap-0.5 flex-shrink-0">
            <button onClick={() => react('👍')} className="btn btn-ghost btn-sm" title="点赞">👍</button>
            <button onClick={() => react('🔥')} className="btn btn-ghost btn-sm" title="加火">🔥</button>
            <button onClick={() => onReply(m)} className="btn btn-ghost btn-sm" title="回复"><CornerUpLeft size={13} /></button>
            <button onClick={togglePin} className="btn btn-ghost btn-sm" title="置顶"><Pin size={13} color={m.pinned ? 'var(--accent)' : undefined} /></button>
            <button onClick={() => onTask(m)} className="btn btn-ghost btn-sm" title="转为任务"><ListPlus size={13} /></button>
          </div>
        )}
      </div>
    </div>
  );
}

function SystemMessage({ m }: { m: Message }) {
  const { tasks } = useStore();
  const linkedTask = m.metadata?.taskId ? tasks.find((t) => t.id === m.metadata.taskId) : null;
  if (m.kind === 'system') {
    return (
      <div className="flex items-center justify-center gap-3 my-4 px-6">
        <div className="flex-1 h-px" style={{ background: 'var(--line)' }} />
        <div className="text-[11px] px-3 py-1 rounded-full text-center max-w-[80%] truncate" title={m.content} style={{ background: 'var(--card)', border: '1px solid var(--line)', color: 'var(--muted)' }}>
          {m.content}
        </div>
        <div className="flex-1 h-px" style={{ background: 'var(--line)' }} />
      </div>
    );
  }
  return (
    <div className="my-3 px-4 py-2.5 rounded-xl flex items-center justify-between gap-3" style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent-line)', borderRadius: 'var(--radius)' }}>
      <div className="flex items-center gap-2.5 text-xs min-w-0" style={{ color: 'var(--text)' }}>
        <Sparkles size={14} className="flex-shrink-0" color="var(--accent)" />
        <span>{m.content}</span>
      </div>
      {m.metadata?.taskId && (
        linkedTask?.status === 'review'
          ? <TaskActionButtons taskId={linkedTask.id} compact />
          : <span className="chip chip-lime flex-shrink-0">已同步看板</span>
      )}
    </div>
  );
}

export function ChatView() {
  const { activeRoom, activeRoomId, channels, activeChannelId, messages, members, runs, humanMember, roundtable, toast, selectChannel } = useStore();
  const [input, setInput] = useState('');
  const [decompose, setDecompose] = useState(false);
  const [sending, setSending] = useState(false);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [taskFrom, setTaskFrom] = useState<Message | null>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [runElapsed, setRunElapsed] = useState(0);
  // Roundtable launcher
  const [rtTopic, setRtTopic] = useState('');
  const [rtRounds, setRtRounds] = useState(2);
  const [rtSelected, setRtSelected] = useState<string[]>([]);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);

  const channel = channels.find((c) => c.id === activeChannelId);
  const bots = useMemo(() => members.filter((m) => m.roomId === activeRoomId && m.source !== 'human'), [members, activeRoomId]);
  const rootMessages = useMemo(() => messages.filter((m) => m.channelId === activeChannelId && !m.replyToId && m.kind !== 'reply' && m.kind !== 'post'), [messages, activeChannelId]);
  const pinned = rootMessages.filter((m) => m.pinned);
  const activeRuns = runs.filter((r) => r.roomId === activeRoomId && r.status === 'running');
  const currentSpeaker = roundtable.currentMemberId ? members.find((m) => m.id === roundtable.currentMemberId) : null;
  const onlineBots = bots.filter((m) => m.status !== 'offline');

  useEffect(() => { if (!rtSelected.length) setRtSelected(bots.filter((b) => b.status !== 'offline').slice(0, 4).map((b) => b.id)); }, [bots.length]);

  useEffect(() => {
    if (nearBottom.current && scrollRef.current) {
      scrollRef.current.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
    }
  }, [rootMessages.length, messages.length, activeChannelId]);

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const onFlash = (e: Event) => {
      const id = (e as CustomEvent<{ id?: string }>).detail?.id;
      if (!id) return;
      const el = document.getElementById('msg-' + id);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('flash-highlight');
      const timer = setTimeout(() => {
        el.classList.remove('flash-highlight');
        timers.delete(timer);
      }, 2500);
      timers.add(timer);
    };
    window.addEventListener('nexus:flash-message', onFlash);
    return () => {
      window.removeEventListener('nexus:flash-message', onFlash);
      timers.forEach(clearTimeout);
    };
  }, []);

  const hasActiveRuns = activeRuns.length > 0;
  useEffect(() => {
    if (!hasActiveRuns) { setRunElapsed(0); return; }
    const startedAt = Date.now();
    setRunElapsed(0);
    const timer = setInterval(() => {
      setRunElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [hasActiveRuns]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (el) nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
  };

  const filteredMentions = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return bots.filter((m) => m.name.toLowerCase().includes(q) || m.roleTitle.toLowerCase().includes(q)).slice(0, 7);
  }, [mentionQuery, bots]);

  const onInputChange = (val: string) => {
    setInput(val);
    const el = textareaRef.current;
    const pos = el?.selectionStart ?? val.length;
    const before = val.slice(0, pos);
    const m = before.match(/(?:^|\s)@([^\s@]*)$/);
    if (m) { setMentionQuery(m[1]); setMentionIndex(0); } else setMentionQuery(null);
  };

  const insertMention = (m: Member) => {
    const el = textareaRef.current;
    const pos = el?.selectionStart ?? input.length;
    const before = input.slice(0, pos).replace(/@[^\s@]*$/, `@${m.name} `);
    setInput(before + input.slice(pos));
    setMentionQuery(null);
    setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const send = async () => {
    if (!input.trim() || !activeChannelId || sending) return;
    setSending(true);
    const text = input.trim();
    setInput(''); setMentionQuery(null);
    nearBottom.current = true;
    try {
      if (replyingTo) {
        await api.replyMessage(replyingTo.id, { content: text, autoDiscuss: true, metadata: { targetMemberIds: undefined } });
        setHighlightId(replyingTo.id);
        setReplyingTo(null);
      } else {
        await api.sendMessage(activeChannelId, { content: text, metadata: { decompose } }, humanMember?.id);
      }
      setDecompose(false);
    } catch (e: any) { toast(e.message, 'error'); setInput(text); }
    setSending(false);
  };

  const startRoundtable = async () => {
    if (!rtTopic.trim()) return toast('请填写圆桌议题', 'error');
    if (!rtSelected.length) return toast('请至少选择一位智能体', 'error');
    try {
      await api.roundtableStart(activeRoomId, { topic: rtTopic.trim(), maxRounds: rtRounds, memberIds: rtSelected, channelId: activeChannelId });
      toast('圆桌讨论已开启');
    } catch (e: any) { toast(e.message, 'error'); }
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Channel context hero */}
      <div className="px-4 pt-3 flex-shrink-0">
        <div className="channel-hero card-elev px-5 py-4 relative overflow-hidden" style={{ background: 'linear-gradient(120deg, var(--accent-soft), var(--card) 62%)', border: '1px solid var(--line)' }}>
          <div className="flex items-center justify-between gap-5 flex-wrap">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="font-display font-bold text-[18px] tracking-tight" style={{ color: 'var(--text)' }}># {channel?.name || '作战大厅'}</span>
                <span className="chip chip-lime" style={{ fontSize: 10.5 }}>{activeRoom?.mode === 'roundtable' ? '圆桌模式' : '精准模式'}</span>
              </div>
              <p className="text-[12.5px] mt-1.5 truncate" style={{ color: 'var(--muted)' }}>{channel?.description || '点选成员头像或 @名称 发起协作'}</p>
            </div>
            <div className="flex items-center gap-3.5 flex-shrink-0">
              <div className="flex items-center pl-2">
                {(onlineBots.length ? onlineBots : bots).slice(0, 4).map((m, i) => (
                  <div key={m.id} style={{ marginLeft: i === 0 ? 0 : -8, position: 'relative', zIndex: 4 - i, borderRadius: '50%', boxShadow: '0 0 0 2px var(--card)' }} title={m.name}>
                    <Avatar member={m} size={32} />
                  </div>
                ))}
                {onlineBots.length > 4 && (
                  <div className="font-mono text-[10.5px] font-semibold flex items-center justify-center rounded-full" style={{ width: 32, height: 32, marginLeft: -8, position: 'relative', zIndex: 0, background: 'var(--elev)', color: 'var(--accent)', border: '1px solid var(--accent-line)', boxShadow: '0 0 0 2px var(--card)' }}>
                    +{onlineBots.length - 4}
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11.5px] font-medium" style={{ color: 'var(--text)' }}>
                  <span className={`dot ${onlineBots.length ? 'dot-online' : 'dot-offline'}`} />
                  {onlineBots.length} 位智能体在线
                </div>
                <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--muted)' }}>{activeRoom?.mode === 'roundtable' ? '多轮研讨 · 有序发言' : '精准 @ 协作 · 实时响应'}</div>
              </div>
            </div>
          </div>
          {channels.filter((c) => c.roomId === activeRoomId && c.kind === 'group').length > 1 && (
            <div className="flex items-center gap-1.5 mt-3 pt-3 border-t overflow-x-auto" style={{ borderColor: 'var(--line)' }}>
              {channels.filter((c) => c.roomId === activeRoomId && c.kind === 'group').map((c) => (
                <button key={c.id} onClick={() => selectChannel(c.id, 'group')} className={`chip ${c.id === activeChannelId ? 'chip-lime' : ''}`} style={{ cursor: 'pointer', flexShrink: 0, fontSize: 10.5 }}>
                  # {c.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Roundtable active HUD */}
      {roundtable.active && (
        <div className="mx-4 mt-3 px-4 py-3 corner-card flex-shrink-0" style={{ background: 'var(--accent2-soft)', border: '1px solid var(--accent2-line)', borderRadius: 'var(--radius)' }}>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <MessagesSquare size={16} color="var(--accent2)" />
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">圆桌议题：{roundtable.topic} {roundtable.paused && <span className="chip chip-amber ml-1">已暂停</span>}</div>
                <div className="text-[11px] font-mono mt-0.5" style={{ color: 'var(--muted)' }}>
                  第 {roundtable.round} / {roundtable.maxRounds} 轮 · 当前发言：{currentSpeaker?.name || '准备中…'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="flex items-center gap-1 mr-2">
                {roundtable.queue.map((id, i) => {
                  const m = members.find((x) => x.id === id);
                  const isCur = id === roundtable.currentMemberId;
                  return (
                    <div key={`${id}-${i}`} style={{ opacity: isCur ? 1 : i < roundtable.currentIndex && roundtable.round === 1 ? 0.55 : 0.85, outline: isCur ? '2px solid var(--accent2)' : 'none', borderRadius: 9 }}>
                      <Avatar member={m} size={26} />
                    </div>
                  );
                })}
              </div>
              <button onClick={() => api.roundtableAction(activeRoomId, { action: roundtable.paused ? 'resume' : 'pause' })} className="btn btn-sm">
                {roundtable.paused ? <Play size={12} /> : <Pause size={12} />} {roundtable.paused ? '继续' : '暂停'}
              </button>
              <button onClick={() => api.roundtableAction(activeRoomId, { action: 'next' })} className="btn btn-sm" title="跳过当前发言"><SkipForward size={12} /></button>
              <button onClick={() => api.roundtableAction(activeRoomId, { action: 'stop' })} className="btn btn-sm btn-danger"><Square size={11} /> 结束</button>
            </div>
          </div>
        </div>
      )}

      {/* Messages */}
      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-5 py-4 min-h-0">
        <div className="max-w-[880px] mx-auto space-y-2.5">
          {activeRoom?.mode === 'roundtable' && !roundtable.active && (
            <div className="p-4 mb-4 corner-card card-elev" style={{ background: 'var(--card)', border: '1px solid var(--accent2-line)', borderRadius: 'var(--radius)' }}>
              <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
                <div className="font-semibold text-sm flex items-center gap-2"><MessagesSquare size={15} color="var(--accent2)" /> 发起一场多智能体圆桌讨论</div>
                <span className="text-[11px]" style={{ color: 'var(--dim)' }}>智能体将按顺序阅读彼此发言并轮流输出</span>
              </div>
              <div className="flex gap-2 mb-3">
                <input className="input" placeholder="输入讨论议题，例如：AI 群聊未来会成为主流工作入口吗？" value={rtTopic} onChange={(e) => setRtTopic(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && startRoundtable()} />
                <select className="input" style={{ width: 110 }} value={rtRounds} onChange={(e) => setRtRounds(Number(e.target.value))}>
                  {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} 轮发言</option>)}
                </select>
              </div>
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {bots.map((m) => {
                    const on = rtSelected.includes(m.id);
                    return (
                      <button key={m.id} onClick={() => setRtSelected(on ? rtSelected.filter((x) => x !== m.id) : [...rtSelected, m.id])} className={`chip ${on ? 'chip-cyan' : ''}`} style={{ cursor: 'pointer', padding: '4px 9px' }}>
                        {m.name}
                      </button>
                    );
                  })}
                </div>
                <button onClick={startRoundtable} className="btn btn-primary btn-sm"><Play size={12} /> 开始圆桌</button>
              </div>
            </div>
          )}

          {pinned.length > 0 && (
            <div className="mb-3 p-3 rounded-xl" style={{ background: 'var(--accent-soft)', border: '1px dashed var(--accent-line)', borderRadius: 'var(--radius)' }}>
              <div className="text-[10.5px] font-semibold px-1 mb-1.5 flex items-center gap-1" style={{ color: 'var(--accent)' }}><Pin size={10} /> 已置顶 · {pinned.length}</div>
              {pinned.slice(0, 2).map((m) => <div key={m.id} className="text-xs px-1 py-0.5 truncate" style={{ color: 'var(--text)' }}>{m.author?.name}：{m.content}</div>)}
            </div>
          )}

          <div className="flex items-center gap-3 text-[10.5px] py-3 font-mono" style={{ color: 'var(--dim)' }}>
            <div className="flex-1 h-px" style={{ background: 'var(--line)' }} />
            <span>会话已同步 · {rootMessages.length} 条消息</span>
            <div className="flex-1 h-px" style={{ background: 'var(--line)' }} />
          </div>

          {rootMessages.map((m) =>
            m.kind === 'system' || m.kind === 'task_event'
              ? <SystemMessage key={m.id} m={m} />
              : <MessageItem key={m.id} m={m} allMessages={messages} onReply={(msg) => { setReplyingTo(msg); textareaRef.current?.focus(); }} onTask={setTaskFrom} highlight={highlightId === m.id} />
          )}
        </div>
      </div>

      {/* Running strip */}
      {activeRuns.length > 0 && (
        <div className="px-5 pb-2">
          <div className="max-w-[880px] mx-auto px-3 py-2 rounded-lg flex items-center gap-3 flex-wrap" style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent-line)' }}>
            <Loader2 size={13} className="spin" color="var(--accent)" />
            <span className="text-xs font-medium" style={{ color: 'var(--accent)' }}>
              {activeRuns.map((r) => `${members.find((m) => m.id === r.memberId)?.name || '智能体'}`).join('、')} 正在思考与执行…
            </span>
            <div className="flex-1 min-w-[80px] h-0.5 rounded-full shimmer-bar" style={{ background: 'var(--accent-line)' }} />
            <span className="font-mono text-[11px] flex-shrink-0" style={{ color: 'var(--accent)' }}>已运行 {runElapsed}s</span>
          </div>
        </div>
      )}

      {/* Composer */}
      <div className="px-5 pb-4 pt-2 relative flex-shrink-0">
        <div className="max-w-[880px] mx-auto relative">
          {mentionQuery !== null && filteredMentions.length > 0 && (
            <div className="card-elev absolute left-3 bottom-full mb-2 rounded-xl p-1.5 z-30 w-72 shadow-2xl" style={{ background: 'var(--elev)', border: '1px solid var(--line-strong)' }}>
              <div className="text-[10px] px-2 py-1 font-mono" style={{ color: 'var(--dim)' }}>提及智能体 · 回车选择</div>
              {filteredMentions.map((m, i) => (
                <button key={m.id} onClick={() => insertMention(m)} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left min-w-0" style={{ background: i === mentionIndex ? 'var(--accent-soft)' : 'transparent', color: i === mentionIndex ? 'var(--accent)' : 'var(--text)' }}>
                  <Avatar member={m} size={24} />
                  <span className="text-xs font-medium truncate">{m.name}</span>
                  <span className="text-[10.5px] ml-auto truncate" style={{ color: 'var(--dim)' }}>{m.roleTitle}</span>
                </button>
              ))}
            </div>
          )}

          <div className="card-elev" style={{ padding: '14px 16px', border: '1px solid var(--line)' }}>
            {replyingTo && (
              <div className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg mb-2.5" style={{ background: 'var(--accent2-soft)', color: 'var(--accent2)', border: '1px solid var(--accent2-line)' }}>
                <span className="truncate">正在回复 @{replyingTo.author?.name}：{replyingTo.content.slice(0, 60)}</span>
                <button onClick={() => setReplyingTo(null)} style={{ background: 'none', border: 0, color: 'var(--accent2)', cursor: 'pointer' }}><X size={13} /></button>
              </div>
            )}
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => onInputChange(e.target.value)}
              onKeyDown={(e) => {
                if (mentionQuery !== null && filteredMentions.length) {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIndex((i) => (i + 1) % filteredMentions.length); return; }
                  if (e.key === 'ArrowUp') { e.preventDefault(); setMentionIndex((i) => (i - 1 + filteredMentions.length) % filteredMentions.length); return; }
                  if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && mentionQuery !== '')) { e.preventDefault(); insertMention(filteredMentions[mentionIndex]); return; }
                  if (e.key === 'Escape') setMentionQuery(null);
                }
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
              }}
              rows={2}
              placeholder={activeRoom?.mode === 'roundtable' && roundtable.active ? '随时输入观点插话（不打断当前排队顺序）…' : `在 #${channel?.name || '群聊'} 发消息，输入 @ 点名智能体，Shift+Enter 换行…`}
              className="w-full bg-transparent outline-none resize-none text-[14px] leading-relaxed"
              style={{ maxHeight: 180, color: 'var(--text)', lineHeight: 1.65 }}
            />
            <div className="flex items-center justify-between gap-2 pt-2.5 mt-1.5 border-t" style={{ borderColor: 'var(--line)' }}>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button onClick={() => { setInput(input + (input.endsWith(' ') || !input ? '@' : ' @')); textareaRef.current?.focus(); }} className="btn btn-ghost btn-sm" title="提及成员">
                  <AtSign size={13} />
                </button>
                <button onClick={() => window.dispatchEvent(new CustomEvent('nexus:open-shortcuts'))} className="btn btn-ghost btn-sm" title="快捷键一览">
                  <HelpCircle size={13} />
                </button>
                <button onClick={() => { setDecompose(!decompose); if (!input) setInput('请拆解目标：'); }} className={`chip ${decompose ? 'chip-lime' : ''}`} style={{ cursor: 'pointer', padding: '4px 8px' }} title="主持人编排：自动拆解为多个子任务并指派看板">
                  <Sparkles size={11} /> 主持人拆解 {decompose ? '· 开' : ''}
                </button>
                <div className="hidden lg:flex items-center gap-1.5 ml-2">
                  {['@Atlas 请评审一下当前架构', '@all 用一句话汇报进度'].map((q) => (
                    <button key={q} onClick={() => { setInput(q + ' '); textareaRef.current?.focus(); }} className="text-[10.5px] px-2 py-1 rounded-md" style={{ color: 'var(--muted)', background: 'var(--input-bg)', border: '1px solid var(--line)', cursor: 'pointer' }}>
                      {q}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <span className="text-[10px] hidden sm:inline font-mono" style={{ color: 'var(--dim)' }}>Enter ↵</span>
                <button onClick={send} disabled={!input.trim() || sending} className="btn btn-primary" style={{ padding: '6px 16px' }}>
                  <Send size={13} /> 发送
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {taskFrom && <TaskFromMessageModal message={taskFrom} onClose={() => setTaskFrom(null)} />}
    </div>
  );
}
