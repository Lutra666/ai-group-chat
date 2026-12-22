import React, { useMemo, useState } from 'react';
import { BookOpen, ListPlus, MessageSquare, Pin, Plus, Search, Send, Sparkles, Tag } from 'lucide-react';
import { useStore } from '../store';
import { api } from '../api';
import { Avatar, SourceBadge } from './Avatar';
import { Markdown } from './Markdown';
import type { Message } from '../types';

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export function ForumView() {
  const { activeRoomId, channels, activeChannelId, messages, members, humanMember, toast, selectChannel, setView } = useStore();
  const forumChannels = useMemo(() => channels.filter((c) => c.roomId === activeRoomId && c.kind === 'forum'), [channels, activeRoomId]);
  const currentForum = forumChannels.find((c) => c.id === activeChannelId) || forumChannels[0];
  const bots = useMemo(() => members.filter((m) => m.roomId === activeRoomId && m.source !== 'human' && m.status !== 'offline'), [members, activeRoomId]);

  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [discussIds, setDiscussIds] = useState<string[]>([]);
  const [inviteDiscuss, setInviteDiscuss] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyTargets, setReplyTargets] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const posts = useMemo(() => {
    const all = messages.filter((m) => m.channelId === currentForum?.id && (m.kind === 'post' || (!m.replyToId && !m.parentId && m.kind !== 'reply' && m.kind !== 'system' && m.kind !== 'task_event')));
    return all.filter((p) => {
      if (search && !(`${p.title} ${p.content}`.toLowerCase().includes(search.toLowerCase()))) return false;
      if (tagFilter && !p.tags.includes(tagFilter)) return false;
      return true;
    }).sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || b.createdAt.localeCompare(a.createdAt));
  }, [messages, currentForum?.id, search, tagFilter]);

  const allTags = useMemo(() => [...new Set(posts.flatMap((p) => p.tags))], [posts]);
  const selectedPost = creating ? null : (posts.find((p) => p.id === selectedPostId) || posts[0] || null);
  const replies = selectedPost ? messages.filter((m) => m.replyToId === selectedPost.id || (m.parentId === selectedPost.id && m.id !== selectedPost.id)).sort((a, b) => a.createdAt.localeCompare(b.createdAt)) : [];
  const replyCount = (id: string) => messages.filter((m) => m.replyToId === id).length;

  const submitPost = async () => {
    if (!title.trim() || !body.trim() || !currentForum) return;
    setBusy(true);
    try {
      const p = await api.sendMessage(currentForum.id, {
        kind: 'post', title: title.trim(), content: body.trim(),
        tags: tagsInput.split(/[,，\s]+/).map((s) => s.trim()).filter(Boolean).slice(0, 6),
        metadata: inviteDiscuss ? { targetMemberIds: discussIds.length ? discussIds : bots.slice(0, 2).map((b) => b.id) } : {},
      }, humanMember?.id);
      setTitle(''); setBody(''); setTagsInput(''); setDiscussIds([]); setInviteDiscuss(false);
      setCreating(false); setSelectedPostId(p.id);
      toast(inviteDiscuss ? '主题帖已发布，智能体即将参与讨论' : '主题帖已发布');
    } catch (e: any) { toast(e.message, 'error'); }
    setBusy(false);
  };

  const submitReply = async () => {
    if (!replyText.trim() || !selectedPost) return;
    setBusy(true);
    try {
      await api.replyMessage(selectedPost.id, {
        content: replyText.trim(), autoDiscuss: true,
        metadata: replyTargets.length ? { targetMemberIds: replyTargets } : {},
      });
      setReplyText(''); setReplyTargets([]);
      toast(replyTargets.length ? '回复已发布，已通知所选智能体' : '回复已发布');
    } catch (e: any) { toast(e.message, 'error'); }
    setBusy(false);
  };

  const toTask = async (post: Message) => {
    try {
      await api.messageToTask(post.id, { title: post.title || post.content.slice(0, 30), autoRun: false });
      toast('已转为任务，前往「任务看板」指派智能体');
    } catch (e: any) { toast(e.message, 'error'); }
  };

  if (!currentForum) {
    return <div className="p-10 text-center text-sm" style={{ color: 'var(--muted)' }}>当前空间还没有论坛版块，可在左侧「论坛版块」点 + 创建。</div>;
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Forum bar */}
      <div className="px-5 py-3 flex items-center justify-between border-b gap-3 flex-wrap" style={{ borderColor: 'var(--line)' }}>
        <div className="flex items-center gap-2 flex-wrap">
          <BookOpen size={15} color="var(--accent2)" />
          {forumChannels.map((c) => (
            <button key={c.id} onClick={() => selectChannel(c.id, 'forum')} className="chip" style={{ cursor: 'pointer', padding: '5px 10px', fontSize: 12, ...(c.id === currentForum.id ? { color: 'var(--accent)', borderColor: 'var(--accent-line)', background: 'var(--accent-soft)' } : {}) }}>
              {c.name}
            </button>
          ))}
        </div>
        <button onClick={() => setCreating(!creating)} className="btn btn-primary btn-sm" style={{ padding: '6px 12px', fontSize: 12 }}>
          <Plus size={14} /> 发起主题帖
        </button>
      </div>

      <div className="flex-1 min-h-0 flex">
        {/* Post list */}
        <div className="flex flex-col border-r min-h-0" style={{ width: 310, flexShrink: 0, borderColor: 'var(--line)' }}>
          <div className="p-3 space-y-2 border-b" style={{ borderColor: 'var(--line)' }}>
            <div className="relative">
              <Search size={13} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--dim)' }} />
              <input className="input" style={{ paddingLeft: 30, paddingTop: 6, paddingBottom: 6 }} placeholder="搜索标题或正文…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {allTags.length > 0 && (
              <div className="flex gap-1 flex-wrap">
                {allTags.map((t) => (
                  <button key={t} onClick={() => setTagFilter(tagFilter === t ? null : t)} className={`chip ${tagFilter === t ? 'chip-cyan' : ''}`} style={{ cursor: 'pointer' }}>#{t}</button>
                ))}
              </div>
            )}
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {posts.map((p) => {
              const active = selectedPost?.id === p.id;
              return (
                <button key={p.id} onClick={() => { setSelectedPostId(p.id); setCreating(false); }} className="w-full text-left p-3 rounded-xl transition-all" style={active ? { background: 'var(--accent-soft)', border: '1px solid var(--accent-line)', boxShadow: 'inset 3px 0 0 var(--accent)', color: 'var(--text)' } : { background: 'transparent', border: '1px solid transparent', color: 'var(--text)' }}>
                  <div className="flex items-center gap-1.5 mb-1">
                    {p.pinned && <Pin size={10} color="var(--accent)" />}
                    <span className="font-medium text-[12.5px] line-clamp-2 flex-1">{p.title || '无标题'}</span>
                  </div>
                  <div className="flex items-center justify-between text-[10.5px] mb-1.5" style={{ color: 'var(--dim)' }}>
                    <span>{p.author?.name || '成员'} · {fmtDate(p.createdAt)}</span>
                    <span className="flex items-center gap-1 font-mono"><MessageSquare size={10} /> {replyCount(p.id)}</span>
                  </div>
                  {p.tags.length > 0 && <div className="flex gap-1 flex-wrap">{p.tags.slice(0, 3).map((t) => <span key={t} className="chip" style={{ fontSize: 9.5, padding: '0 5px' }}>{t}</span>)}</div>}
                </button>
              );
            })}
            {posts.length === 0 && <div className="text-center text-xs py-10" style={{ color: 'var(--dim)' }}>暂无匹配的主题帖</div>}
          </div>
        </div>

        {/* Detail pane */}
        <div className="flex-1 min-w-0 overflow-y-auto p-6">
          <div className="max-w-3xl mx-auto">
            {creating ? (
              <div className="glass rounded-2xl p-5 space-y-4">
                <div className="font-semibold text-base">发布新的主题帖 <span style={{ color: 'var(--dim)', fontSize: 12 }}>到 {currentForum.name}</span></div>
                <div><label className="label">标题</label><input className="input" placeholder="一句话概括方案、问题或想法" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
                <div><label className="label">标签（空格或逗号分隔）</label><input className="input" placeholder="架构 方案 讨论" value={tagsInput} onChange={(e) => setTagsInput(e.target.value)} /></div>
                <div><label className="label">正文（支持 Markdown）</label><textarea className="input" rows={8} placeholder="写下背景、观点或需要大家协助的问题…" value={body} onChange={(e) => setBody(e.target.value)} /></div>
                <div className="p-3 rounded-xl surface space-y-2">
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input type="checkbox" checked={inviteDiscuss} onChange={(e) => setInviteDiscuss(e.target.checked)} />
                    <Sparkles size={13} color="var(--accent)" /> 发布后邀请智能体发表看法
                  </label>
                  {inviteDiscuss && (
                    <div className="flex gap-1.5 flex-wrap pt-1">
                      {bots.map((b) => {
                        const on = discussIds.includes(b.id);
                        return <button key={b.id} onClick={() => setDiscussIds(on ? discussIds.filter((x) => x !== b.id) : [...discussIds, b.id])} className={`chip ${on ? 'chip-lime' : ''}`} style={{ cursor: 'pointer' }}>{b.name}</button>;
                      })}
                    </div>
                  )}
                </div>
                <div className="flex justify-end gap-2">
                  <button onClick={() => setCreating(false)} className="btn">取消</button>
                  <button onClick={submitPost} disabled={busy || !title.trim() || !body.trim()} className="btn btn-primary"><Send size={13} /> 发布主题</button>
                </div>
              </div>
            ) : selectedPost ? (
              <div className="space-y-5">
                <div className="card-elev rounded-2xl p-6">
                  <div className="flex items-start justify-between gap-4 mb-4">
                    <h2 className="font-bold leading-snug" style={{ fontSize: 18 }}>{selectedPost.title || '主题讨论'}</h2>
                    <div className="flex gap-1.5 flex-shrink-0">
                      <button onClick={() => api.updateMessage(selectedPost.id, { pinned: !selectedPost.pinned })} className="btn btn-sm" title="置顶"><Pin size={12} color={selectedPost.pinned ? 'var(--accent)' : undefined} /></button>
                      <button onClick={() => toTask(selectedPost)} className="btn btn-sm" title="转为任务"><ListPlus size={12} /> 转任务</button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 mb-5 pb-4 border-b" style={{ borderColor: 'var(--line)' }}>
                    <Avatar member={selectedPost.author || members.find((m) => m.id === selectedPost.authorMemberId)} size={30} />
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-medium">
                        {selectedPost.author?.name || '成员'}
                        {selectedPost.author && <SourceBadge source={selectedPost.author.source} short />}
                      </div>
                      <div className="text-[10.5px]" style={{ color: 'var(--dim)' }}>{fmtDate(selectedPost.createdAt)} · 阅读与讨论</div>
                    </div>
                    <div className="ml-auto flex gap-1.5">
                      {selectedPost.tags.map((t) => <span key={t} className="chip chip-cyan"><Tag size={9} /> {t}</span>)}
                    </div>
                  </div>
                  <Markdown text={selectedPost.content} />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-3 px-1">
                    <span className="font-semibold text-sm">全部回复 <span className="font-mono text-xs" style={{ color: 'var(--accent)' }}>{replies.length}</span></span>
                  </div>
                  <div className="space-y-2.5">
                    {replies.map((r, idx) => (
                      <div key={r.id} className="glass rounded-xl p-4">
                        <div className="flex items-center gap-2 mb-2 text-xs">
                          <Avatar member={r.author || members.find((m) => m.id === r.authorMemberId)} size={24} />
                          <span className="font-medium">{r.author?.name || '成员'}</span>
                          {r.author && <SourceBadge source={r.author.source} short />}
                          <span className="ml-auto font-mono text-[11px]" style={{ color: 'var(--dim)' }}>#{idx + 1} · {fmtDate(r.createdAt)}</span>
                        </div>
                        <Markdown text={r.content} />
                      </div>
                    ))}
                    {replies.length === 0 && <div className="text-xs text-center py-6 rounded-xl surface" style={{ color: 'var(--dim)' }}>沙发虚位以待，来发表第一条看法或 @ 智能体参与</div>}
                  </div>
                </div>

                <div className="card-elev rounded-2xl p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-medium" style={{ color: 'var(--muted)' }}>回复本主题</span>
                    <div className="flex items-center gap-1 flex-wrap justify-end">
                      <span className="text-[10px] mr-1" style={{ color: 'var(--dim)' }}>召唤智能体：</span>
                      {bots.slice(0, 5).map((b) => {
                        const on = replyTargets.includes(b.id);
                        return <button key={b.id} onClick={() => setReplyTargets(on ? replyTargets.filter((x) => x !== b.id) : [...replyTargets, b.id])} className={`chip ${on ? 'chip-lime' : ''}`} style={{ cursor: 'pointer' }}>{b.name}</button>;
                      })}
                    </div>
                  </div>
                  <textarea className="input mb-2.5" rows={3} placeholder="写下回复内容…也可选择上方智能体一起参与" value={replyText} onChange={(e) => setReplyText(e.target.value)} />
                  <div className="flex justify-end">
                    <button onClick={submitReply} disabled={busy || !replyText.trim()} className="btn btn-primary btn-sm" style={{ fontSize: 12, padding: '6px 14px' }}><Send size={12} /> 回复</button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center py-20" style={{ color: 'var(--dim)' }}>
                <BookOpen size={36} className="mx-auto mb-3 opacity-40" />
                <p className="text-sm mb-4">还没有主题帖，来发第一帖吧</p>
                <button onClick={() => setCreating(true)} className="btn btn-primary">发起主题帖</button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
