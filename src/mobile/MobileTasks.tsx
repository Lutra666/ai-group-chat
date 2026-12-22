import React, { useMemo, useState } from 'react';
import { Check, CheckCircle2, CornerUpLeft, Play, Plus, Send, ClipboardList } from 'lucide-react';
import { useStore } from '../store';
import { api } from '../api';
import { Avatar } from '../components/Avatar';
import { Markdown } from '../components/Markdown';
import { MobileSheet } from './MobileSheet';
import { TASK_FILTERS, countTasksByStatus, filterTasksByStatus } from './mobileThemes';
import type { TaskFilter } from './mobileThemes';
import type { TaskItem } from '../types';
import type { CSSProperties } from 'react';

const PRIORITY_META: Record<string, { label: string; cls: string }> = {
  high: { label: '高优先级', cls: 'high' },
  medium: { label: '中优先级', cls: 'medium' },
  low: { label: '低优先级', cls: 'low' },
};

interface MobileTasksProps {
  themeVars: CSSProperties;
}

export function MobileTasks({ themeVars }: MobileTasksProps) {
  const { tasks, members, activeRoomId, toast } = useStore();
  const [filter, setFilter] = useState<TaskFilter>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [priority, setPriority] = useState<'high' | 'medium' | 'low'>('medium');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const roomTasks = useMemo(
    () => tasks
      .filter((t) => t.roomId === activeRoomId)
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')),
    [tasks, activeRoomId],
  );
  const counts = useMemo(() => countTasksByStatus(roomTasks), [roomTasks]);
  const visibleTasks = useMemo(() => filterTasksByStatus(roomTasks, filter), [roomTasks, filter]);
  const bots = useMemo(
    () => members.filter((m) => m.roomId === activeRoomId && m.source !== 'human'),
    [members, activeRoomId],
  );

  const patchStatus = async (task: TaskItem, status: TaskItem['status']) => {
    setBusyId(task.id);
    try {
      await api.updateTask(task.id, { status, runAgent: false });
      toast(
        status === 'doing' ? (task.status === 'review' ? '已打回重新处理' : '任务已开始')
          : status === 'review' ? '已提交验收' : '已通过验收',
        'ok',
      );
    } catch (e: any) {
      toast(e?.message || '更新任务状态失败', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const submitCreate = async () => {
    const t = title.trim();
    if (!t || creating) return;
    setCreating(true);
    try {
      await api.createTask(activeRoomId, {
        title: t,
        assigneeMemberId: assigneeId || undefined,
        priority,
        status: 'todo',
      });
      toast('任务已创建，已同步到看板', 'ok');
      setTitle('');
      setAssigneeId('');
      setPriority('medium');
      setCreateOpen(false);
    } catch (e: any) {
      toast(e?.message || '创建任务失败', 'error');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="m-tab-page">
      <header className="m-page-header">
        <div>
          <div className="m-page-title">协作任务</div>
          <div className="m-page-subtitle">实时同步看板 · {counts.all} 项任务</div>
        </div>
        <button type="button" className="m-add-btn" onClick={() => setCreateOpen(true)} aria-label="新建任务">
          <Plus size={20} />
        </button>
      </header>

      <div className="m-filter-bar">
        <div className="m-chip-scroll">
          {TASK_FILTERS.map((f) => (
            <button
              type="button"
              key={f.id}
              className={`m-filter-chip ${filter === f.id ? 'active' : ''}`}
              onClick={() => setFilter(f.id)}
            >
              {f.label} <span className="m-filter-count">{counts[f.id]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="m-page-scroll">
        {visibleTasks.length === 0 ? (
          <div className="m-empty-state">
            <div className="m-empty-icon"><ClipboardList size={26} /></div>
            <div className="m-empty-title">该状态下暂无任务</div>
            <div className="m-empty-desc">点击右上角 + 创建任务并指派给智能体</div>
          </div>
        ) : (
          <div className="m-task-list">
            {visibleTasks.map((t) => {
              const p = PRIORITY_META[t.priority] || PRIORITY_META.medium;
              const assignee = t.assignee || members.find((m) => m.id === t.assigneeMemberId) || null;
              const disabled = busyId === t.id;
              return (
                <div key={t.id} className={`m-task-card ${p.cls}`}>
                  <div className="m-task-top">
                    <span className={`m-prio-chip ${p.cls}`}>{p.label}</span>
                    <span className={`m-task-status-tag st-${t.status}`}>
                      {TASK_FILTERS.find((f) => f.id === t.status)?.label || t.status}
                    </span>
                  </div>
                  <div className="m-task-title">{t.title}</div>
                  {t.description && <div className="m-task-desc">{t.description}</div>}

                  <div className="m-task-assignee">
                    {assignee ? (
                      <>
                        <Avatar member={assignee} size={22} />
                        <span>{assignee.name}</span>
                      </>
                    ) : (
                      <span className="m-unassigned">未指派负责人</span>
                    )}
                  </div>

                  {t.result && (
                    <details className="m-task-result">
                      <summary>查看交付摘要</summary>
                      <div className="m-task-result-body"><Markdown text={t.result} /></div>
                    </details>
                  )}

                  {t.status !== 'done' && (
                    <div className="m-task-actions">
                      {t.status === 'todo' && (
                        <button type="button" className="m-btn-soft" disabled={disabled} onClick={() => patchStatus(t, 'doing')}>
                          <Play size={13} /> 开始
                        </button>
                      )}
                      {t.status === 'doing' && (
                        <button type="button" className="m-btn-soft" disabled={disabled} onClick={() => patchStatus(t, 'review')}>
                          <Send size={13} /> 送验收
                        </button>
                      )}
                      {t.status === 'review' && (
                        <>
                          <button type="button" className="m-btn-primary m-btn-sm" disabled={disabled} onClick={() => patchStatus(t, 'done')}>
                            <Check size={14} /> 通过验收
                          </button>
                          <button type="button" className="m-btn-outline m-btn-sm" disabled={disabled} onClick={() => patchStatus(t, 'doing')}>
                            <CornerUpLeft size={13} /> 打回
                          </button>
                        </>
                      )}
                    </div>
                  )}
                  {t.status === 'done' && (
                    <div className="m-task-done-note"><CheckCircle2 size={14} /> 已完成并验收</div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <MobileSheet
        open={createOpen}
        title="新建任务"
        subtitle="创建后会实时同步到桌面端看板与群聊"
        onClose={() => setCreateOpen(false)}
        themeVars={themeVars}
      >
        <div className="m-form">
          <label className="m-label">任务标题</label>
          <input
            className="m-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例如：整理本周竞品调研要点"
            maxLength={120}
          />

          <label className="m-label">负责人（智能体）</label>
          <select className="m-input" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
            <option value="">暂不指派</option>
            {bots.map((b) => <option key={b.id} value={b.id}>{b.name} · {b.roleTitle || '智能体'}</option>)}
          </select>

          <label className="m-label">优先级</label>
          <div className="m-seg-row">
            {(['low', 'medium', 'high'] as const).map((p) => (
              <button
                type="button"
                key={p}
                className={`m-seg-btn ${priority === p ? 'active' : ''}`}
                onClick={() => setPriority(p)}
              >
                {PRIORITY_META[p].label.replace('优先级', '')}
              </button>
            ))}
          </div>

          <button type="button" className="m-btn-primary m-full-btn" disabled={!title.trim() || creating} onClick={submitCreate}>
            <Plus size={16} /> {creating ? '创建中…' : '创建任务'}
          </button>
        </div>
      </MobileSheet>
    </div>
  );
}
