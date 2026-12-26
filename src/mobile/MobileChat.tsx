import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, AtSign, Check, ChevronDown, Hash, MessageCircle, Send, Sparkles, Users, Workflow } from 'lucide-react';
import { useStore } from '../store';
import { api } from '../api';
import { Avatar } from '../components/Avatar';
import { MentionAvatar } from '../components/MentionAvatar';
import { Markdown } from '../components/Markdown';
import { MobileSheet } from './MobileSheet';
import { formatMobileTime, insertMentionAtCursor, memberSourceLabel } from './mobileThemes';
import type { CSSProperties } from 'react';

interface MobileChatProps {
  active: boolean;
  currentGroupId: string;
  onSelectGroup: (id: string) => void;
  onSwitchTab: (tab: 'members' | 'settings') => void;
  draftRequest: { text: string; nonce: number } | null;
  themeVars: CSSProperties;
}

export function MobileChat({
  active, currentGroupId, onSelectGroup, onSwitchTab, draftRequest, themeVars,
}: MobileChatProps) {
  const {
    ready, connected, rooms, activeRoom, activeRoomId, channels, members, messages,
    humanMember, setActiveRoomId, toast,
  } = useStore();

  const [roomSheetOpen, setRoomSheetOpen] = useState(false);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [showNewPill, setShowNewPill] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const cursorRef = useRef<number | null>(null);
  const stickRef = useRef(true);
  const prevChannelRef = useRef(currentGroupId);
  const prevLastIdRef = useRef<string | null>(null);

  const groupChannels = useMemo(
    () => channels.filter((c) => c.roomId === activeRoomId && c.kind === 'group'),
    [channels, activeRoomId],
  );
  const roomMembers = useMemo(
    () => members.filter((m) => m.roomId === activeRoomId && m.source !== 'human'),
    [members, activeRoomId],
  );

  const channelMessages = useMemo(
    () => messages.filter((m) =>
      m.channelId === currentGroupId
      && !m.replyToId
      && (m.kind === 'chat' || m.kind === 'reply' || m.kind === 'system' || m.kind === 'task_event')),
    [messages, currentGroupId],
  );
  const lastMsg = channelMessages[channelMessages.length - 1];

  const scrollToBottom = (smooth = true) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    stickRef.current = true;
    setShowNewPill(false);
  };

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (prevChannelRef.current !== currentGroupId) {
      prevChannelRef.current = currentGroupId;
      prevLastIdRef.current = lastMsg?.id || null;
      el.scrollTop = el.scrollHeight;
      stickRef.current = true;
      setShowNewPill(false);
      return;
    }
    if (stickRef.current) {
      el.scrollTop = el.scrollHeight;
    } else if (lastMsg && prevLastIdRef.current !== lastMsg.id) {
      setShowNewPill(true);
    }
    prevLastIdRef.current = lastMsg?.id || null;
  }, [currentGroupId, channelMessages.length, lastMsg?.content, lastMsg?.id, active]);

  useEffect(() => {
    if (active && stickRef.current) scrollToBottom(false);
     
  }, [active]);

  const adjustTextarea = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(100, Math.max(38, ta.scrollHeight))}px`;
  };

  useEffect(() => {
    if (draftRequest) {
      setDraft(draftRequest.text);
      requestAnimationFrame(() => {
        const ta = textareaRef.current;
        if (ta) {
          ta.focus();
          const end = draftRequest.text.length;
          try { ta.setSelectionRange(end, end); } catch { /* ignore */ }
          adjustTextarea();
        }
      });
    }
     
  }, [draftRequest?.nonce]);

  const pickMention = (name: string) => {
    const ta = textareaRef.current;
    const pos = ta?.selectionStart ?? cursorRef.current ?? draft.length;
    const { nextText, nextCursor } = insertMentionAtCursor(draft, pos, name);
    setDraft(nextText);
    setMentionOpen(false);
    requestAnimationFrame(() => {
      if (ta) {
        ta.focus();
        try { ta.setSelectionRange(nextCursor, nextCursor); } catch { /* ignore */ }
        cursorRef.current = nextCursor;
        adjustTextarea();
      }
    });
  };

  const mentionFromAvatar = (rawName: string) => {
    const clean = String(rawName || '').replace(/^@+/, '').trim();
    if (!clean) return;
    const ta = textareaRef.current;
    const pos = (ta && document.activeElement === ta) ? (ta.selectionStart ?? draft.length) : draft.length;
    const { nextText, nextCursor } = insertMentionAtCursor(draft, pos, clean);
    setMentionOpen(false);
    setDraft(nextText);
    cursorRef.current = nextCursor;
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        try { el.setSelectionRange(nextCursor, nextCursor); } catch { /* ignore */ }
        adjustTextarea();
        el.scrollIntoView({ block: 'nearest' });
      }
    });
  };

  const send = async () => {
    const content = draft.trim();
    if (!content || sending || !currentGroupId) return;
    setSending(true);
    try {
      await api.sendMessage(currentGroupId, { content, metadata: {} }, humanMember?.id);
      setDraft('');
      stickRef.current = true;
      setShowNewPill(false);
      requestAnimationFrame(() => {
        const ta = textareaRef.current;
        if (ta) { ta.style.height = 'auto'; ta.focus(); }
        scrollToBottom(true);
      });
    } catch (e: any) {
      toast(e?.message || '发送失败，请检查与主机的连接', 'error');
    } finally {
      setSending(false);
    }
  };

  const quickChips = useMemo(() => {
    const chips: { key: string; label: string; text: string }[] = [];
    roomMembers.slice(0, 2).forEach((m, i) => {
      const text = i === 0 ? `@${m.name} 你好` : `@${m.name} 汇报一下进展`;
      chips.push({ key: m.id, label: text, text });
    });
    chips.push({ key: 'all-progress', label: '@all 汇报进度', text: '@all 汇报进度' });
    return chips.slice(0, 3);
  }, [roomMembers]);

  const currentChannel = groupChannels.find((c) => c.id === currentGroupId);

  return (
    <div className="m-chat-page">
      <header className="m-topbar">
        <div className="m-logo">N</div>
        <button type="button" className="m-room-trigger" onClick={() => setRoomSheetOpen(true)}>
          <span className="m-room-name">{activeRoom?.name || 'NEXUS 群聊'}</span>
          <ChevronDown size={14} className="m-muted-icon" />
        </button>
        <button type="button" className="m-host-pill" onClick={() => onSwitchTab('settings')}>
          <span className="m-dot" style={{ background: connected ? 'var(--m-ok)' : 'var(--m-danger)' }} />
          <span className="m-host-text">{connected ? '主机已连' : '未连接'}</span>
        </button>
      </header>

      <div className="m-channel-bar">
        <div className="m-chip-scroll">
          {groupChannels.map((c) => (
            <button
              type="button"
              key={c.id}
              className={`m-channel-chip ${c.id === currentGroupId ? 'active' : ''}`}
              onClick={() => onSelectGroup(c.id)}
            >
              <Hash size={12} />
              <span>{c.name}</span>
            </button>
          ))}
          {groupChannels.length === 0 && <span className="m-channel-empty">暂无群聊频道</span>}
        </div>
        <button type="button" className="m-icon-btn m-channel-members-btn" onClick={() => onSwitchTab('members')} aria-label="成员">
          <Users size={18} />
        </button>
      </div>

      <div className="m-chat-scroll-wrap">
        <div
          ref={scrollRef}
          className="m-msg-scroll"
          onScroll={() => {
            const el = scrollRef.current;
            if (!el) return;
            const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
            const near = dist < 90;
            stickRef.current = near;
            if (near) setShowNewPill(false);
          }}
        >
          {!ready ? (
            <div className="m-skeleton-list">
              {[0, 1, 2].map((i) => (
                <div key={i} className={`m-skeleton-row ${i % 2 ? 'right' : ''}`}>
                  <div className="m-skeleton-avatar" />
                  <div className="m-skeleton-bubble" style={{ width: `${56 - i * 8}%` }} />
                </div>
              ))}
            </div>
          ) : channelMessages.length === 0 ? (
            <div className="m-empty-state">
              <div className="m-empty-icon"><MessageCircle size={28} /></div>
              <div className="m-empty-title">{currentChannel ? `「${currentChannel.name}」还很安静` : '开始第一段对话吧'}</div>
              <div className="m-empty-desc">@ 一位智能体发言，它就会实时回复你</div>
              <button type="button" className="m-btn-primary-soft" onClick={() => setMentionOpen(true)}>
                <AtSign size={14} /> @ 一位智能体试试
              </button>
            </div>
          ) : (
            <div className="m-msg-list">
              {channelMessages.map((m) => {
                if (m.kind === 'system') {
                  return <div key={m.id} className="m-system-msg">{m.content}</div>;
                }
                if (m.kind === 'task_event') {
                  return (
                    <div key={m.id} className="m-task-event">
                      <Workflow size={16} />
                      <div className="m-task-event-body">
                        <Markdown text={m.content} />
                      </div>
                    </div>
                  );
                }
                const author = m.author || members.find((x) => x.id === m.authorMemberId) || null;
                const isOwn = author?.source === 'human' || m.authorMemberId === humanMember?.id;
                const isStreaming = !!m.metadata?.streaming;
                const timeText = formatMobileTime(m.createdAt);
                const isDemo = author?.source === 'demo';
                return (
                  <div key={m.id} className={`m-msg-row ${isOwn ? 'own' : ''}`}>
                    <div className="m-msg-avatar">
                      {isOwn
                        ? <Avatar name="我" color="var(--m-primary)" size={34} />
                        : (
                          <MentionAvatar
                            member={author}
                            name={author?.name || 'N'}
                            size={34}
                            onLongPress={() => mentionFromAvatar(author?.name || '')}
                            title={`长按头像 @${author?.name || ''}`}
                          />
                        )}
                    </div>
                    <div className="m-msg-main">
                      <div className={`m-msg-meta ${isOwn ? 'own' : ''}`}>
                        {!isOwn && (
                          <>
                            <span className="m-msg-author">{author?.name || '成员'}</span>
                            {isDemo && <span className="m-demo-tag">演示</span>}
                          </>
                        )}
                        {isOwn && <span className="m-msg-author">我</span>}
                        <span className="m-msg-time">{timeText}</span>
                      </div>
                      <div className={`m-bubble ${isOwn ? 'own' : ''}`}>
                        {m.content ? <Markdown text={m.content} /> : null}
                        {isStreaming && (
                          m.content
                            ? <span className="m-stream-cursor" />
                            : <span className="m-thinking">正在思考<span className="m-dots">…</span></span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {showNewPill && (
          <button type="button" className="m-new-msg-pill" onClick={() => scrollToBottom(true)}>
            <ArrowDown size={13} /> 有新消息
          </button>
        )}
      </div>

      <div className="m-composer">
        {roomMembers.length > 0 && (
          <div className="m-quick-chips">
            {quickChips.map((q) => (
              <button type="button" key={q.key} className="m-quick-chip" onClick={() => {
                setDraft(q.text);
                requestAnimationFrame(() => {
                  const ta = textareaRef.current;
                  if (ta) {
                    ta.focus();
                    const end = q.text.length;
                    try { ta.setSelectionRange(end, end); } catch { /* ignore */ }
                    adjustTextarea();
                  }
                });
              }}>
                {q.key === 'all-progress' ? <Sparkles size={11} /> : <AtSign size={11} />}
                <span>{q.label.replace(/^@/, '')}</span>
              </button>
            ))}
          </div>
        )}
        <div className="m-input-row">
          <button type="button" className="m-at-btn" onClick={() => setMentionOpen(true)} aria-label="提及成员">
            <AtSign size={19} />
          </button>
          <div className="m-textarea-wrap">
            <textarea
              ref={textareaRef}
              value={draft}
              rows={1}
              placeholder={`发到 #${currentChannel?.name || '群聊'}…`}
              onChange={(e) => {
                const val = e.target.value;
                const pos = e.target.selectionStart;
                const prevLen = draft.length;
                cursorRef.current = pos;
                setDraft(val);
                adjustTextarea();
                if (val.length === prevLen + 1 && pos > 0 && val[pos - 1] === '@' && roomMembers.length > 0) {
                  setMentionOpen(true);
                }
              }}
              onFocus={() => { stickRef.current = true; setTimeout(() => scrollToBottom(false), 200); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !(e.nativeEvent as any).isComposing) {
                  e.preventDefault();
                  send();
                }
              }}
            />
          </div>
          <button
            type="button"
            className="m-send-btn"
            disabled={!draft.trim() || sending || !currentGroupId}
            onClick={send}
            aria-label="发送"
          >
            <Send size={17} />
          </button>
        </div>
      </div>

      <MobileSheet
        open={roomSheetOpen}
        title="切换房间"
        subtitle="实时同步不同房间的消息与成员"
        onClose={() => setRoomSheetOpen(false)}
        themeVars={themeVars}
      >
        <div className="m-sheet-list">
          {rooms.map((r) => {
            const selected = r.id === activeRoomId;
            return (
              <button
                type="button"
                key={r.id}
                className={`m-sheet-item ${selected ? 'active' : ''}`}
                onClick={() => {
                  setActiveRoomId(r.id);
                  const firstGroup = channels.find((c) => c.roomId === r.id && c.kind === 'group');
                  if (firstGroup) onSelectGroup(firstGroup.id);
                  setRoomSheetOpen(false);
                }}
              >
                <div className="m-room-avatar">{r.name.slice(0, 1)}</div>
                <div className="m-sheet-item-text">
                  <div className="m-sheet-item-title">{r.name}</div>
                  {r.topic && <div className="m-sheet-item-sub">{r.topic}</div>}
                </div>
                {selected && <Check size={18} color="var(--m-primary)" />}
              </button>
            );
          })}
        </div>
      </MobileSheet>

      <MobileSheet
        open={mentionOpen}
        title="提及智能体"
        subtitle="选择成员插入 @ 提醒，对方收到后会自动回复"
        onClose={() => setMentionOpen(false)}
        themeVars={themeVars}
      >
        {roomMembers.length === 0 ? (
          <div className="m-sheet-empty">当前房间还没有智能体成员</div>
        ) : (
          <div className="m-sheet-list">
            {roomMembers.map((m) => (
              <button type="button" key={m.id} className="m-sheet-item" onClick={() => pickMention(m.name)}>
                <Avatar member={m} size={38} />
                <div className="m-sheet-item-text">
                  <div className="m-sheet-item-title-row">
                    <span className="m-sheet-item-title">{m.name}</span>
                    <span className="m-sheet-item-sub">{memberSourceLabel(m)}</span>
                  </div>
                  <div className="m-sheet-item-sub">{m.roleTitle || '智能体'}</div>
                </div>
                <span className="m-dot" style={{
                  background: m.status === 'online' ? 'var(--m-ok)' : m.status === 'busy' ? 'var(--m-warn)' : 'var(--m-line)',
                }} />
              </button>
            ))}
          </div>
        )}
      </MobileSheet>
    </div>
  );
}
