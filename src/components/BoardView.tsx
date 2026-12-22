import React, { useMemo, useState } from 'react';
import { Columns3, Loader2, Play, Plus, X } from 'lucide-react';
import { useStore } from '../store';
import { api } from '../api';
import { Avatar, SourceBadge } from './Avatar';
import { Markdown } from './Markdown';
import type { TaskItem } from '../types';

const COLS: { key: TaskItem['status']; label: string; color: string; hint: string }[] = [
  { key: 'todo', label: '待办 Todo', color: 'var(--dim)', hint: '待拆解或待认领' },
  { key: 'doing', label: '进行中 Doing', color: 'var(--warn)', hint: '智能体或成员处理中' },
  { key: 'review', label: '待验收 Review', color: 'var(--accent2)', hint: '产出已回传待确认' },
  { key: 'done', label: '已完成 Done', color: 'var(--accent)', hint: '已验收归档' },
];

const PRIO = { high: { label: '高优先级', cls: 'chip-rose' }, medium: { label: '中', cls: 'chip-cyan' }, low: { label: '低', cls: '' } };

function NewTaskModal({ onClose }: { onClose: () => void }) {
  const { activeRoomId, activeChannelId, members, toast } = useStore();
  const bots = members.filter((m) => m.roomId === activeRoomId && m.source !== 'human');
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [assignee, setAssignee] = useState('');
  const [priority, setPriority] = useState('medium');
  const [autoRun, setAutoRun] = useState(true);
  const [busy, setBusy] = useState(false);
  const [titleErr, setTitleErr] = useState('');

  const submit = async () => {
    if (busy) return;
    if (!title.trim()) {
      setTitleErr('请输入任务标题');
      toast('请输入任务标题', 'error');
      return;
    }
    setTitleErr('');
    setBusy(true);
    try {
      await api.createTask(activeRoomId, { title: title.trim(), description: desc.trim(), assigneeMemberId: assignee || null, priority, channelId: activeChannelId, autoRun: autoRun && !!assignee });
      toast(autoRun && assignee ? '任务已创建并开始执行' : '任务已创建');
      onClose();
    } catch (e: any) { toast(e.message, 'error'); }
    setBusy(false);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
        <div className="p-5 border-b flex items-center justify-between" style={{ borderColor: 'var(--line)' }}>
          <div className="font-semibold flex items-center gap-2"><Plus size={16} color="var(--accent)" /> 新建协作任务</div>
          <button onClick={onClose} className="btn btn-ghost btn-sm"><X size={15} /></button>
        </div>
        <div className="p-5 space-y-3.5">
          <div>
            <label className="label">任务标题</label>
            <input autoFocus className="input" value={title} onChange={(e) => { setTitle(e.target.value); if (titleErr) setTitleErr(''); }} placeholder="例如：评估邀请码协议的安全性" style={titleErr ? { borderColor: 'var(--danger)' } : undefined} />
            {titleErr && <div style={{ color: 'var(--danger)', fontSize: 11.5, marginTop: 4 }}>{titleErr}</div>}
          </div>
          <div><label className="label">任务说明</label><textarea className="input" rows={4} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="补充背景、期望产出与约束条件…" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">负责人智能体</label>
              <select className="input" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                <option value="">暂不指派</option>
                {bots.map((m) => <option key={m.id} value={m.id}>{m.name} · {m.roleTitle}</option>)}
              </select>
            </div>
            <div>
              <label className="label">优先级</label>
              <select className="input" value={priority} onChange={(e) => setPriority(e.target.value)}>
                <option value="high">高优先级</option><option value="medium">中优先级</option><option value="low">低优先级</option>
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--muted)' }}>
            <input type="checkbox" checked={autoRun} onChange={(e) => setAutoRun(e.target.checked)} disabled={!assignee} /> 创建后立即让智能体执行并回传结果
          </label>
        </div>
        <div className="p-4 border-t flex justify-end gap-2" style={{ borderColor: 'var(--line)' }}>
          <button onClick={onClose} className="btn">取消</button>
          <button onClick={submit} disabled={busy} className="btn btn-primary">{busy ? <><Loader2 size={13} className="spin" />创建中…</> : '创建任务'}</button>
        </div>
      </div>
    </div>
  );
}

function TaskDetailModal({ task, onClose }: { task: TaskItem; onClose: () => void }) {
  const { members, toast, selectChannel, setView } = useStore();
  const bots = members.filter((m) => m.roomId === task.roomId && m.source !== 'human');
  const [title, setTitle] = useState(task.title);
  const [desc, setDesc] = useState(task.description);
  const [assignee, setAssignee] = useState(task.assigneeMemberId || '');
  const [busy, setBusy] = useState(false);

  const patch = async (p: any) => {
    try { await api.updateTask(task.id, p); } catch (e: any) { toast(e.message, 'error'); }
  };
  const save = async () => {
    await patch({ title, description: desc, assigneeMemberId: assignee || null });
    toast('任务信息已保存');
  };
  const runNow = async () => {
    if (!assignee) return toast('请先选择执行该任务的智能体', 'error');
    setBusy(true);
    try {
      await api.updateTask(task.id, { title, description: desc, assigneeMemberId: assignee, status: 'doing', runAgent: true });
      toast('已派发给智能体，执行日志可在右侧动态查看');
    } catch (e: any) { toast(e.message, 'error'); }
    setBusy(false);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
        <div className="p-5 border-b flex items-center justify-between" style={{ borderColor: 'var(--line)' }}>
          <div className="font-semibold flex items-center gap-2"><Columns3 size={16} color="var(--accent)" /> 任务详情与执行</div>
          <button onClick={onClose} className="btn btn-ghost btn-sm"><X size={15} /></button>
        </div>
        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="flex items-center gap-2 flex-wrap">
            {COLS.map((c) => (
              <button key={c.key} onClick={() => patch({ status: c.key })} className={`chip ${task.status === c.key ? 'chip-lime' : ''}`} style={{ cursor: 'pointer', padding: '5px 10px' }}>{c.label}</button>
            ))}
          </div>
          <div><label className="label">标题</label><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div><label className="label">说明</label><textarea className="input" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <label className="label">指派给</label>
              <select className="input" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                <option value="">未指派</option>
                {bots.map((m) => <option key={m.id} value={m.id}>{m.name} · {m.roleTitle}</option>)}
              </select>
            </div>
            <div className="flex gap-2">
              <button onClick={save} className="btn">保存修改</button>
              <button onClick={runNow} disabled={busy || !assignee} className="btn btn-primary flex-1"><Play size={12} /> 立即执行</button>
            </div>
          </div>

          {task.result && (
            <div className="rounded-xl p-4 surface">
              <div className="text-xs font-semibold mb-2 flex items-center gap-2"><span className="dot dot-online" /> 智能体交付结果</div>
              <Markdown text={task.result} />
            </div>
          )}
          {task.sourceMessageId && (
            <button onClick={() => { setView('chat'); if (task.channelId) selectChannel(task.channelId, 'group'); onClose(); setTimeout(() => document.getElementById(`msg-${task.sourceMessageId}`)?.scrollIntoView({ behavior: 'smooth' }), 300); }} className="text-xs" style={{ color: 'var(--accent2)', background: 'none', border: 0 }}>
              → 跳转查看来源消息
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function BoardView() {
  const { activeRoomId, tasks, members, toast } = useStore();
  const [filterMember, setFilterMember] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  const bots = useMemo(() => members.filter((m) => m.roomId === activeRoomId && m.source !== 'human'), [members, activeRoomId]);
  const filtered = useMemo(() => tasks.filter((t) => t.roomId === activeRoomId && (!filterMember || t.assigneeMemberId === filterMember)), [tasks, activeRoomId, filterMember]);
  const detailTask = detailId ? tasks.find((t) => t.id === detailId) || null : null;

  const moveTask = async (id: string, status: TaskItem['status']) => {
    try { await api.updateTask(id, { status }); } catch (e: any) { toast(e.message, 'error'); }
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-5 py-3 flex items-center justify-between border-b gap-3 flex-wrap" style={{ borderColor: 'var(--line)' }}>
        <div className="flex items-center gap-3 flex-wrap">
          <span className="font-semibold text-sm flex items-center gap-2"><Columns3 size={15} color="var(--accent)" /> 任务协作看板</span>
          <div className="flex items-center gap-2">
            {COLS.map((c) => (
              <span key={c.key} className="chip font-mono" style={{ borderColor: 'var(--line)', color: c.color }}>
                {c.label.split(' ')[0]} {filtered.filter((t) => t.status === c.key).length}
              </span>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select className="input" style={{ width: 160, padding: '5px 9px', fontSize: 12 }} value={filterMember} onChange={(e) => setFilterMember(e.target.value)}>
            <option value="">全部负责人</option>
            {bots.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <button onClick={() => setShowNew(true)} className="btn btn-primary"><Plus size={13} /> 新建任务</button>
        </div>
      </div>

      <div className="flex-1 overflow-x-auto overflow-y-hidden p-4 min-w-0" style={{ minWidth: 0 }}>
        <div className="grid gap-3 h-full" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', minWidth: 0 }}>
          {COLS.map((col) => {
            const list = filtered.filter((t) => t.status === col.key);
            return (
              <div
                key={col.key}
                className={`kanban-col flex flex-col min-h-0 ${dragOver === col.key ? 'drag-over' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setDragOver(col.key); }}
                onDragLeave={() => setDragOver((cur) => (cur === col.key ? null : cur))}
                onDrop={(e) => {
                  e.preventDefault(); setDragOver(null);
                  const id = dragId || e.dataTransfer.getData('text/plain');
                  if (id) moveTask(id, col.key);
                  setDragId(null);
                }}
              >
                <div className="px-3.5 py-3 border-b flex items-center justify-between" style={{ borderColor: 'var(--line)' }}>
                  <div className="flex items-center gap-2 text-xs font-semibold"><span className="dot" style={{ background: col.color }} />{col.label}</div>
                  <span className="font-mono text-xs" style={{ color: 'var(--dim)' }}>{list.length}</span>
                </div>
                <div className="p-2.5 space-y-2.5 overflow-y-auto flex-1">
                  {list.map((t) => {
                    const assignee = t.assignee || members.find((m) => m.id === t.assigneeMemberId);
                    const pr = PRIO[t.priority] || PRIO.medium;
                    return (
                      <div
                        key={t.id}
                        draggable
                        onDragStart={(e) => { setDragId(t.id); e.dataTransfer.setData('text/plain', t.id); }}
                        onClick={() => setDetailId(t.id)}
                        className="card-elev rounded-xl p-3 cursor-pointer transition-all min-w-0"
                        style={{ opacity: dragId === t.id ? 0.5 : 1 }}
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className={`chip ${pr.cls}`} style={{ fontSize: 10 }}>{pr.label}</span>
                          {t.status === 'doing' && assignee?.status === 'busy' && <Loader2 size={12} className="spin" color="var(--warn)" />}
                        </div>
                        <div className="font-medium text-[13px] leading-snug mb-1.5 break-words">{t.title}</div>
                        {t.description && <p className="text-[11px] line-clamp-2 mb-2.5" style={{ color: 'var(--dim)', WebkitLineClamp: 2, display: '-webkit-box', WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{t.description}</p>}
                        <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: 'var(--line)' }}>
                          {assignee ? (
                            <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--muted)' }}>
                              <Avatar member={assignee} size={20} />
                              <span>{assignee.name}</span>
                              <SourceBadge source={assignee.source} short />
                            </div>
                          ) : <span className="text-[11px]" style={{ color: 'var(--dim)' }}>未指派</span>}
                          <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                            {col.key === 'todo' && <button onClick={() => moveTask(t.id, 'doing')} className="btn btn-ghost btn-sm" title="移到进行中">开始</button>}
                            {col.key === 'doing' && <button onClick={() => moveTask(t.id, 'review')} className="btn btn-ghost btn-sm" style={{ color: 'var(--accent2)' }}>送验收</button>}
                            {col.key === 'review' && <button onClick={() => moveTask(t.id, 'done')} className="btn btn-ghost btn-sm" style={{ color: 'var(--accent)' }}>验收</button>}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {list.length === 0 && <div className="text-center py-8 text-[11px] rounded-lg border border-dashed" style={{ color: 'var(--dim)', borderColor: 'var(--line)' }}>拖拽卡片到此列</div>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {showNew && <NewTaskModal onClose={() => setShowNew(false)} />}
      {detailTask && <TaskDetailModal task={detailTask} onClose={() => setDetailId(null)} />}
    </div>
  );
}
