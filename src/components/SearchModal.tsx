import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Hash, MessageSquare, Search, X } from 'lucide-react';
import { useStore } from '../store';
import type { Message } from '../types';

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function Highlighted({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const parts = text.split(new RegExp(`(${escapeRegExp(q)})`, 'gi'));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === q.toLowerCase() ? (
          <mark
            key={i}
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)', borderRadius: 3, padding: '0 2px' }}
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

function buildSnippet(content: string, query: string): string {
  if (!content) return '';
  const q = query.trim();
  if (!q) return content.slice(0, 120) + (content.length > 120 ? '…' : '');
  const idx = content.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return content.slice(0, 120) + (content.length > 120 ? '…' : '');
  const start = Math.max(0, idx - 60);
  const end = Math.min(content.length, idx + q.length + 60);
  return (start > 0 ? '…' : '') + content.slice(start, end) + (end < content.length ? '…' : '');
}

function formatTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function SearchModal({ onClose }: { onClose: () => void }) {
  const { activeRoomId, channels, messages, members, selectChannel, setView } = useStore();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const channelMap = useMemo(() => {
    const map = new Map<string, (typeof channels)[number]>();
    channels.forEach((c) => map.set(c.id, c));
    return map;
  }, [channels]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const roomMsgs = messages.filter((m) => (m.roomId || activeRoomId) === activeRoomId);
    const sorted = [...roomMsgs].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    if (!q) return sorted.slice(0, 8);
    return sorted
      .filter((m) => {
        const authorName = m.author?.name || members.find((mb) => mb.id === m.authorMemberId)?.name || '';
        return (
          (m.content || '').toLowerCase().includes(q) ||
          (m.title || '').toLowerCase().includes(q) ||
          authorName.toLowerCase().includes(q)
        );
      })
      .slice(0, 40);
  }, [messages, activeRoomId, query, members]);

  useEffect(() => { setSelectedIndex(0); }, [query]);

  const jumpTo = (msg: Message) => {
    const ch = channelMap.get(msg.channelId);
    if (ch) {
      selectChannel(ch.id, ch.kind);
      setView(ch.kind === 'forum' ? 'forum' : 'chat');
    }
    onClose();
    const primaryId = msg.replyToId || msg.parentId || msg.id;
    setTimeout(() => {
      const el =
        document.getElementById('msg-' + primaryId) ||
        document.getElementById('msg-' + msg.id);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.dispatchEvent(new CustomEvent('nexus:flash-message', { detail: { id: (el || msg).id.replace(/^msg-/, '') } }));
    }, 350);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => (results.length ? (i + 1) % results.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = results[selectedIndex];
      if (target) jumpTo(target);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 720 }} onClick={(e) => e.stopPropagation()}>
        {/* 顶部搜索框 */}
        <div className="px-5 pt-4 pb-3 border-b" style={{ borderColor: 'var(--line)' }}>
          <div className="flex items-center gap-3 px-3 py-2.5 rounded-lg border" style={{ background: 'var(--input-bg)', borderColor: 'var(--line-strong)' }}>
            <Search size={19} color="var(--accent)" className="flex-shrink-0" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder="搜索当前空间的消息内容、标题或成员名…"
              className="flex-1 bg-transparent outline-none text-base border-0"
              style={{ color: 'var(--text)' }}
            />
            <button onClick={onClose} className="btn btn-ghost btn-sm" title="关闭 (Esc)" type="button">
              <X size={16} />
            </button>
          </div>
          <div className="flex items-center justify-between mt-2.5 text-xs" style={{ color: 'var(--muted)' }}>
            <span>
              {query.trim()
                ? `找到 ${results.length} 条匹配结果（最多显示 40 条）`
                : '最近消息（输入关键词开始搜索）'}
            </span>
            <span className="flex items-center gap-3" style={{ color: 'var(--dim)' }}>
              <span>↑↓ 选择</span>
              <span className="flex items-center gap-1"><CornerDownLeft size={11} /> 跳转</span>
              <span>Esc 关闭</span>
            </span>
          </div>
        </div>

        {/* 结果列表 */}
        <div className="p-3 overflow-y-auto flex-1 space-y-1.5">
          {results.length === 0 ? (
            <div className="py-14 text-center text-sm" style={{ color: 'var(--muted)' }}>
              <MessageSquare size={28} className="mx-auto mb-2 opacity-50" />
              没有找到与「{query.trim()}」相关的消息
            </div>
          ) : (
            results.map((msg, idx) => {
              const ch = channelMap.get(msg.channelId);
              const authorName = msg.author?.name || members.find((m) => m.id === msg.authorMemberId)?.name || '系统';
              const snippet = buildSnippet(msg.content || msg.title || '', query);
              const active = idx === selectedIndex;
              return (
                <div
                  key={msg.id}
                  onClick={() => jumpTo(msg)}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className="surface surface-hover p-3 cursor-pointer transition-colors"
                  style={
                    active
                      ? { borderColor: 'var(--accent-line)', background: 'var(--accent-soft)' }
                      : undefined
                  }
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="chip chip-cyan flex items-center gap-1 flex-shrink-0">
                        {ch?.kind === 'forum' ? <MessageSquare size={11} /> : <Hash size={11} />}
                        {ch?.name || '未知频道'}
                      </span>
                      <span className="font-medium truncate" style={{ color: 'var(--text)' }}>{authorName}</span>
                    </div>
                    <span className="flex-shrink-0" style={{ color: 'var(--dim)' }}>{formatTime(msg.createdAt)}</span>
                  </div>
                  {msg.title ? (
                    <div className="text-sm font-semibold mb-1" style={{ color: 'var(--text)' }}>
                      <Highlighted text={msg.title} query={query} />
                    </div>
                  ) : null}
                  {snippet ? (
                    <div className="text-xs leading-relaxed break-all" style={{ color: active ? 'var(--text)' : 'var(--muted)' }}>
                      <Highlighted text={snippet} query={query} />
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
