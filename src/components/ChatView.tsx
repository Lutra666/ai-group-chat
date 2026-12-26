import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign, Check, ClipboardList, CornerUpLeft, Crosshair, Hash, ListPlus, Loader2, MessageCircle,
  MessagesSquare, Pause, Pin, Play, RotateCcw, Search, Send, SkipForward, Sparkles, Square, Swords,
  ThumbsUp, Users, X,
} from 'lucide-react';
import { useStore } from '../store';
import { api } from '../api';
import type { Member, Message, TaskItem } from '../types';
import { Avatar, SourceBadge } from './Avatar';
import { MentionAvatar } from './MentionAvatar';
import { Markdown } from './Markdown';
import { ToolMessageBlock } from './ToolMessageBlock';
import { ConfirmDialog } from './Modal';
import { apiFetch } from '../utils/http';
import { insertMentionAtCursor } from '../lib/mentions';

const timeStr = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

function dayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'unknown';
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const diff = Math.round((today - start) / 86400000);
  if (diff === 0) return '今天';
  if (diff === 1) return '昨天';
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`;
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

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
  done: { label: '已完成', chip: 'chip-lime', color: 'var(--ok)' },
  todo: { label: '待办', chip: '', color: 'var(--muted)' },
};

function TaskActionButtons({ taskId, compact = false }: { taskId: string; compact?: boolean }) {
  const { toast } = useStore();
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [confirmReject, setConfirmReject] = useState(false);

  const patchTask = async (kind: 'approve' | 'reject') => {
    if (busy) return;
    setBusy(kind);
    try {
      const res = await apiFetch('/api/tasks/' + taskId, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(kind === 'approve' ? { status: 'done' } : { status: 'doing', runAgent: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      toast(kind === 'approve' ? '已验收通过，任务完成' : '已打回并通知智能体修改');
      setConfirmReject(false);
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
        title="验收通过并完成该任务"
      >
        <Check size={11} /> {busy === 'approve' ? '处理中…' : '通过验收'}
      </button>
      <button
        onClick={() => setConfirmReject(true)}
        disabled={!!busy}
        className="btn btn-sm"
        title="打回任务并通知智能体修改"
      >
        <RotateCcw size={11} /> {busy === 'reject' ? '打回中…' : '打回修改'}
      </button>
      {confirmReject && (
        <ConfirmDialog
          message="确定将该任务退回给智能体重新执行吗？可重新补充修改要求。"
          confirmText="打回修改"
          loading={busy === 'reject'}
          onCancel={() => setConfirmReject(false)}
          onConfirm={() => patchTask('reject')}
        />
      )}
    </div>
  );
}

function MessageItem({ m, allMessages, onReply, onTask, onOpenMember, onMentionMember, highlight, grouped }: {
  m: Message;
  allMessages: Message[];
  onReply: (m: Message) => void;
  onTask: (m: Message) => void;
  onOpenMember?: (memberId: string) => void;
  onMentionMember?: (name: string) => void;
  highlight?: boolean;
  grouped?: boolean;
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

  const avatarNode = (
    <Avatar member={authorMember || null} name={m.author?.name || (m.authorMemberId ? 'AI' : 'SYS')} size={34} color={m.metadata?.color} />
  );

  return (
    <div className={`msg-row msg-enter ${isHuman ? 'msg-row-human' : ''} ${grouped ? 'msg-row-grouped' : ''}`} id={`msg-${m.id}`}>
      <div className="msg-row-inner">
        <div className="msg-avatar-slot">
          {!grouped && (
            authorMember && !isHuman
              ? (
                <button
                  type="button"
                  className="msg-avatar-btn"
                  title={`查看 ${authorMember.name} 的资料（长按头像 @ 他）`}
                  onClick={() => onOpenMember?.(authorMember.id)}
                >
                  <MentionAvatar
                    member={authorMember}
                    size={34}
                    onLongPress={() => onMentionMember?.(authorMember.name)}
                    title={`长按头像 @${authorMember.name}`}
                  />
                </button>
              )
              : avatarNode
          )}
        </div>

        <div className="msg-content">
          {!grouped && (
            <div className="msg-meta">
              <span className="msg-meta-name">{m.author?.name || (authorMember?.name || '系统')}</span>
              {!isHuman && authorMember && <SourceBadge source={authorMember.source} short />}
              {!isHuman && m.author?.roleTitle && <span>{m.author.roleTitle}</span>}
              <span className="msg-meta-time">{timeStr(m.createdAt)}</span>
              {m.pinned && <span className="chip chip-lime" style={{ fontSize: 10 }}><Pin size={9} /> 置顶</span>}
              {m.metadata?.streaming && <span className="chip chip-amber" style={{ fontSize: 10 }}>执行中</span>}
            </div>
          )}

          <div className={`msg-bubble ${isHuman ? 'msg-bubble-self' : 'msg-bubble-other'}`}>
            {quoted && (
              <div className="msg-quote">
                回复 @{quoted.author?.name || '成员'}：{quoted.content.slice(0, 90)}
              </div>
            )}
            <div className={m.metadata?.streaming ? 'streaming-caret' : ''}>
              <Markdown text={m.content} />
            </div>
          </div>

          <ToolMessageBlock message={m} />

          {linkedTask && taskMeta && (
            <div className="msg-task-card">
              <div className="flex items-center gap-2 min-w-0">
                <ClipboardList size={14} className="flex-shrink-0" color={taskMeta.color} />
                <span className="text-[11px] font-medium flex-shrink-0" style={{ color: taskMeta.color }}>{taskMeta.label}</span>
                <span className="truncate font-medium" title={linkedTask.title}>{linkedTask.title}</span>
              </div>
              {(linkedTask.status === 'review' || linkedTask.status === 'doing') && (
                <TaskActionButtons taskId={linkedTask.id} compact />
              )}
            </div>
          )}

          {(m.reactions.length > 0 || m.metadata?.durationMs) && (
            <div className="msg-reactions">
              {m.reactions.map((r) => (
                <button key={r.emoji} type="button" onClick={() => react(r.emoji)} className="msg-reaction-btn">{r.emoji} {r.count}</button>
              ))}
              {m.metadata?.durationMs && !m.metadata?.streaming && (
                <span className="font-mono text-[10px]" style={{ color: 'var(--dim)' }}>{(m.metadata.durationMs / 1000).toFixed(1)}s</span>
              )}
            </div>
          )}

          {replies.length > 0 && (
            <div className="msg-thread">
              <button type="button" onClick={() => setOpenThread(!openThread)} className="msg-thread-toggle">
                <CornerUpLeft size={11} /> {openThread ? '收起回复' : `展开 ${replies.length} 条回复`}
              </button>
              {openThread && (
                <div className="msg-thread-list">
                  {replies.map((r) => (
                    <div key={r.id} className="msg-thread-item">
                      <Avatar member={r.author || members.find((x) => x.id === r.authorMemberId)} size={24} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 text-[11px] mb-0.5">
                          <span className="font-medium" style={{ color: 'var(--text)' }}>{r.author?.name || '成员'}</span>
                          <span style={{ color: 'var(--dim)' }}>{timeStr(r.createdAt)}</span>
                        </div>
                        <div className="text-[13px] leading-relaxed"><Markdown text={r.content} /></div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {!m.metadata?.streaming && (
          <div className="msg-actions">
            <button type="button" onClick={() => react('👍')} className="btn btn-ghost btn-sm" title="点赞" aria-label="点赞"><ThumbsUp size={13} /></button>
            <button type="button" onClick={() => onReply(m)} className="btn btn-ghost btn-sm" title="回复" aria-label="回复"><CornerUpLeft size={13} /></button>
            <button type="button" onClick={togglePin} className="btn btn-ghost btn-sm" title="置顶" aria-label="置顶"><Pin size={13} color={m.pinned ? 'var(--accent)' : undefined} /></button>
            <button type="button" onClick={() => onTask(m)} className="btn btn-ghost btn-sm" title="转为任务" aria-label="转为任务"><ListPlus size={13} /></button>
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
      <div className="msg-system-row">
        <div className="msg-system-pill" title={m.content}>{m.content}</div>
      </div>
    );
  }
  return (
    <div className="msg-task-event">
      <div className="flex items-center gap-2 text-xs min-w-0" style={{ color: 'var(--text)' }}>
        <Sparkles size={14} className="flex-shrink-0" color="var(--accent)" />
        <span className="truncate">{m.content}</span>
      </div>
      {m.metadata?.taskId && (
        linkedTask?.status === 'review'
          ? <TaskActionButtons taskId={linkedTask.id} compact />
          : <span className="chip chip-lime flex-shrink-0">已同步看板</span>
      )}
    </div>
  );
}

export function ChatView({
  infoOpen,
  onToggleInfo,
  onOpenMember,
  mentionRequest,
}: {
  infoOpen?: boolean;
  onToggleInfo?: () => void;
  onOpenMember?: (memberId: string) => void;
  mentionRequest?: { name: string; nonce: number } | null;
}) {
  const { activeRoom, activeRoomId, channels, activeChannelId, messages, members, runs, humanMember, roundtable, toast } = useStore();
  const [confirmStopRt, setConfirmStopRt] = useState(false);
  const [stoppingRt, setStoppingRt] = useState(false);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [input, setInput] = useState('');
  const [decompose, setDecompose] = useState(false);
  const [sending, setSending] = useState(false);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [taskFrom, setTaskFrom] = useState<Message | null>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [runElapsed, setRunElapsed] = useState(0);
  const [rtTopic, setRtTopic] = useState('');
  const [rtRounds, setRtRounds] = useState(2);
  const [rtSelected, setRtSelected] = useState<string[]>([]);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const inputValueRef = useRef('');

  useEffect(() => { inputValueRef.current = input; }, [input]);

  const insertMentionByName = (rawName: string) => {
    const name = String(rawName || '').replace(/^@+/, '').trim();
    if (!name) return;
    const ta = textareaRef.current;
    const prev = inputValueRef.current;
    const pos = (ta && document.activeElement === ta) ? (ta.selectionStart ?? prev.length) : prev.length;
    const { nextText, nextCursor } = insertMentionAtCursor(prev, pos, name);
    inputValueRef.current = nextText;
    setInput(nextText);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        try { el.setSelectionRange(nextCursor, nextCursor); } catch { /* ignore */ }
      }
    });
  };

  useEffect(() => {
    if (mentionRequest?.name) insertMentionByName(mentionRequest.name);
  }, [mentionRequest?.nonce]);

  const activeChannel = channels.find((c) => c.id === activeChannelId && c.kind === 'group');
  const bots = useMemo(() => members.filter((m) => m.roomId === activeRoomId && m.source !== 'human'), [members, activeRoomId]);
  const botsOnline = bots.filter((m) => m.status !== 'offline').length;
  const rootMessages = useMemo(() => messages.filter((m) => m.channelId === activeChannelId && !m.replyToId && m.kind !== 'reply' && m.kind !== 'post'), [messages, activeChannelId]);

  const renderedMessages = useMemo(() => {
    const GROUP_WINDOW_MS = 5 * 60 * 1000;
    const keyOf = (m: Message) => m.authorMemberId || m.author?.id || 'sys';
    let prevNormal: Message | null = null;
    let prevDay = '';
    return rootMessages.map((m) => {
      const dk = dayKey(m.createdAt);
      const showDate = dk !== prevDay;
      const dateLabel = showDate ? dayLabel(m.createdAt) : '';
      prevDay = dk;
      const isContent = m.kind !== 'system' && m.kind !== 'task_event';
      let grouped = false;
      if (isContent && prevNormal) {
        const gap = new Date(m.createdAt).getTime() - new Date(prevNormal.createdAt).getTime();
        const canGroup = !m.pinned && !prevNormal.pinned && !m.metadata?.streaming && !prevNormal.metadata?.streaming;
        if (!showDate && canGroup && keyOf(m) === keyOf(prevNormal) && gap >= 0 && gap <= GROUP_WINDOW_MS) grouped = true;
      }
      prevNormal = isContent ? m : null;
      return { m, grouped, showDate, dateLabel };
    });
  }, [rootMessages]);

  const pinned = rootMessages.filter((m) => m.pinned);
  const activeRuns = runs.filter((r) => r.roomId === activeRoomId && r.status === 'running');
  const currentSpeaker = roundtable.currentMemberId ? members.find((m) => m.id === roundtable.currentMemberId) : null;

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

  const switchMode = async (mode: 'focus' | 'roundtable') => {
    if (!activeRoom || activeRoom.mode === mode || switchingMode) return;
    setSwitchingMode(true);
    try {
      await api.updateRoom(activeRoom.id, { mode });
      toast(mode === 'focus' ? '已切换至「精准协作」：@成员名 或指派任务即可触发' : '已切换至「圆桌讨论」：设置议题开始多智能体轮转');
    } catch (e: any) { toast(e.message, 'error'); }
    setSwitchingMode(false);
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

  const stopRoundtable = async () => {
    if (stoppingRt) return;
    setStoppingRt(true);
    try {
      await api.roundtableAction(activeRoomId, { action: 'stop' });
      toast('圆桌讨论已结束');
      setConfirmStopRt(false);
    } catch (e: any) { toast(e.message || '操作失败', 'error'); }
    setStoppingRt(false);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <header className="chat-header">
        <div className="chat-header-main">
          <div className="chat-title-block">
            <div className="chat-title">
              <span style={{ color: 'var(--accent)', display: 'inline-flex', flexShrink: 0 }}><Hash size={17} /></span>
              <span className="chat-title-text">{activeChannel?.name || '群聊'}</span>
            </div>
            <div className="chat-sub">
              <span className={`dot ${botsOnline ? 'dot-online' : 'dot-offline'}`} style={{ width: 6, height: 6 }} />
              <span style={{ flexShrink: 0 }}>{botsOnline} 人在线</span>
              <span style={{ color: 'var(--dim)', flexShrink: 0 }}>·</span>
              <span className="chat-sub-desc">{activeChannel?.description || '点选成员或输入 @ 名称发起协作'}</span>
            </div>
          </div>
        </div>
        <div className="chat-header-actions">
          <div className="chat-seg" role="tablist" aria-label="协作模式">
            <button
              type="button"
              className={`chat-seg-btn ${activeRoom?.mode === 'focus' ? 'active' : ''}`}
              onClick={() => switchMode('focus')}
              title="精准协作：@ 成员名或指派任务触发"
            >
              <Crosshair size={12} /> 精准协作
            </button>
            <button
              type="button"
              className={`chat-seg-btn ${activeRoom?.mode === 'roundtable' ? 'active' : ''}`}
              onClick={() => switchMode('roundtable')}
              title="圆桌讨论：多智能体围绕议题轮流发言"
            >
              <MessagesSquare size={12} /> 圆桌
            </button>
          </div>
          <button type="button" className="chat-icon-btn" title="搜索消息（Ctrl+K）" aria-label="搜索消息" onClick={() => window.dispatchEvent(new CustomEvent('nexus:open-search'))}>
            <Search size={17} />
          </button>
          <button type="button" className="chat-icon-btn" title="多智能体对话（串聊）" aria-label="多智能体对话" onClick={() => window.dispatchEvent(new CustomEvent('nexus:open-dialogue'))}>
            <Swords size={17} />
          </button>
          {onToggleInfo && (
            <button
              type="button"
              className={`chat-icon-btn ${infoOpen ? 'active' : ''}`}
              title="群信息与成员"
              aria-label="群信息与成员"
              onClick={onToggleInfo}
            >
              <Users size={17} />
            </button>
          )}
        </div>
      </header>

      {roundtable.active && (
        <div className="mx-4 mt-2.5 px-3 py-2 surface flex items-center justify-between gap-3 flex-shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <MessagesSquare size={15} color="var(--accent)" className="flex-shrink-0" />
            <div className="text-xs truncate">
              <span className="font-semibold">{roundtable.topic || '圆桌讨论'}</span>
              <span className="ml-2 text-[11px]" style={{ color: 'var(--muted)' }}>
                第 {roundtable.round}/{roundtable.maxRounds} 轮 · {currentSpeaker?.name || '准备中…'}
              </span>
              {roundtable.paused && <span className="chip chip-amber ml-2" style={{ fontSize: 10 }}>已暂停</span>}
            </div>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button onClick={() => api.roundtableAction(activeRoomId, { action: roundtable.paused ? 'resume' : 'pause' })} className="btn btn-sm">
              {roundtable.paused ? <Play size={12} /> : <Pause size={12} />} {roundtable.paused ? '继续' : '暂停'}
            </button>
            <button onClick={() => api.roundtableAction(activeRoomId, { action: 'next' })} className="btn btn-sm" title="跳过当前发言"><SkipForward size={12} /></button>
            <button onClick={() => setConfirmStopRt(true)} className="btn btn-sm btn-danger"><Square size={11} /> 结束</button>
          </div>
        </div>
      )}

      <div ref={scrollRef} onScroll={handleScroll} className="chat-body">
        <div className="chat-list">
          {activeRoom?.mode === 'roundtable' && !roundtable.active && (
            <div className="surface p-4 mb-3">
              <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
                <div className="font-semibold text-sm flex items-center gap-2"><MessagesSquare size={15} color="var(--accent)" /> 发起一场多智能体圆桌讨论</div>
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
                      <button key={m.id} onClick={() => setRtSelected(on ? rtSelected.filter((x) => x !== m.id) : [...rtSelected, m.id])} className={`chip ${on ? 'chip-lime' : ''}`} style={{ cursor: 'pointer', padding: '4px 9px' }}>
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
            <div className="chat-pinned">
              <div className="chat-pinned-head">
                <Pin size={11} color="var(--accent)" /> 置顶消息 <span style={{ color: 'var(--dim)' }}>· {pinned.length}</span>
              </div>
              {pinned.slice(0, 2).map((m) => (
                <div key={m.id} className="chat-pinned-row">
                  <span style={{ color: 'var(--dim)' }}>{m.author?.name || '成员'}：</span>{m.content}
                </div>
              ))}
            </div>
          )}

          {rootMessages.length === 0 && (
            <div className="chat-empty">
              <div className="chat-empty-icon"><MessageCircle size={24} /></div>
              <div className="text-[13px]">这里还没有消息，发一条开始协作</div>
              <div className="flex items-center gap-1.5 flex-wrap justify-center">
                {['@all 用一句话汇报进度', '@Atlas 请评审一下当前架构'].map((q) => (
                  <button key={q} type="button" onClick={() => { setInput(q + ' '); textareaRef.current?.focus(); }} className="chat-empty-suggest">
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {renderedMessages.map(({ m, grouped, showDate, dateLabel }) => (
            <React.Fragment key={m.id}>
              {showDate && dateLabel && <div className="chat-date-divider">{dateLabel}</div>}
              {m.kind === 'system' || m.kind === 'task_event'
                ? <SystemMessage m={m} />
                : (
                  <MessageItem
                    m={m}
                    grouped={grouped}
                    allMessages={messages}
                    onReply={(msg) => { setReplyingTo(msg); textareaRef.current?.focus(); }}
                    onTask={setTaskFrom}
                    onOpenMember={onOpenMember}
                    onMentionMember={insertMentionByName}
                    highlight={highlightId === m.id}
                  />
                )}
            </React.Fragment>
          ))}
        </div>
      </div>

      {activeRuns.length > 0 && (
        <div className="px-5 pb-2">
          <div className="max-w-[940px] mx-auto px-3 py-2 rounded-xl flex items-center gap-3 flex-wrap" style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent-line)' }}>
            <Loader2 size={13} className="spin" color="var(--accent)" />
            <span className="text-xs font-medium" style={{ color: 'var(--accent)' }}>
              {activeRuns.map((r) => `${members.find((m) => m.id === r.memberId)?.name || '智能体'}`).join('、')} 正在思考与执行…
            </span>
            <div className="flex-1 min-w-[80px] h-0.5 rounded-full shimmer-bar" style={{ background: 'var(--accent-line)' }} />
            <span className="font-mono text-[11px] flex-shrink-0" style={{ color: 'var(--accent)' }}>已运行 {runElapsed}s</span>
          </div>
        </div>
      )}

      <div className="composer-dock">
        <div className="composer-wrap">
          {mentionQuery !== null && filteredMentions.length > 0 && (
            <div className="composer-popover">
              <div className="text-[10px] px-2 py-1" style={{ color: 'var(--dim)' }}>提及智能体 · 回车选择</div>
              {filteredMentions.map((m, i) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => insertMention(m)}
                  className="composer-popover-item"
                  style={{ background: i === mentionIndex ? 'var(--accent-soft)' : 'transparent', color: i === mentionIndex ? 'var(--accent)' : 'var(--text)' }}
                >
                  <Avatar member={m} size={24} />
                  <span className="text-xs font-medium truncate">{m.name}</span>
                  <span className="text-[10.5px] ml-auto truncate" style={{ color: 'var(--dim)' }}>{m.roleTitle}</span>
                </button>
              ))}
            </div>
          )}

          <div className="composer-box">
            {replyingTo && (
              <div className="composer-reply">
                <span className="truncate">回复 @{replyingTo.author?.name}：{replyingTo.content.slice(0, 60)}</span>
                <button type="button" onClick={() => setReplyingTo(null)} style={{ background: 'none', border: 0, color: 'var(--muted)', cursor: 'pointer' }} aria-label="取消回复"><X size={13} /></button>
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
              placeholder={activeRoom?.mode === 'roundtable' && roundtable.active ? '随时输入观点插话（不打断当前排队顺序）…' : '发送消息，输入 @ 点名智能体，Shift + Enter 换行…'}
            />
            <div className="composer-toolbar">
              <div className="composer-tools">
                <button type="button" onClick={() => { setInput(input + (input.endsWith(' ') || !input ? '@' : ' @')); textareaRef.current?.focus(); }} className="composer-tool" title="提及成员" aria-label="提及成员">
                  <AtSign size={16} />
                </button>
                <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('nexus:open-dialogue'))} className="composer-tool" title="多智能体对话（串聊）" aria-label="多智能体对话">
                  <Swords size={16} />
                </button>
                <button type="button" onClick={() => { setDecompose(!decompose); if (!input) setInput('请拆解目标：'); }} className={`tool-toggle ${decompose ? 'active' : ''}`} title="主持人编排：自动拆解为多个子任务并指派看板">
                  <Sparkles size={13} /> 主持人拆解
                </button>
              </div>
              <button onClick={send} disabled={!input.trim() || sending} className="composer-send">
                <Send size={14} /> 发送
              </button>
            </div>
          </div>
        </div>
      </div>

      {confirmStopRt && (
        <ConfirmDialog
          title="结束圆桌讨论"
          message="确定结束当前进行中的圆桌讨论吗？"
          confirmText="结束讨论"
          danger
          loading={stoppingRt}
          onCancel={() => setConfirmStopRt(false)}
          onConfirm={stopRoundtable}
        />
      )}
      {taskFrom && <TaskFromMessageModal message={taskFrom} onClose={() => setTaskFrom(null)} />}
    </div>
  );
}
