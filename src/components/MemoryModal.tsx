import React, { useEffect, useState } from 'react';
import { BookMarked, Lightbulb, Megaphone, Plus, Save, Trash2, X } from 'lucide-react';
import { useStore } from '../store';
import { apiFetch } from '../utils/http';

interface MemoryFact {
  id: string;
  title: string;
  content: string;
}

export function MemoryModal({ onClose }: { onClose: () => void }) {
  const { activeRoom, toast } = useStore();
  const roomId = activeRoom?.id;

  const [announcement, setAnnouncement] = useState('');
  const [facts, setFacts] = useState<MemoryFact[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    if (!roomId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    apiFetch('/api/rooms/' + roomId + '/memory')
      .then(async (res) => {
        if (!res.ok) throw new Error('加载记忆失败');
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        const mem = data?.memory || {};
        setAnnouncement(typeof mem.announcement === 'string' ? mem.announcement : '');
        setFacts(Array.isArray(mem.facts) ? mem.facts : []);
      })
      .catch((err) => {
        if (!cancelled) toast(`读取群记忆失败：${err.message}`, 'error');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [roomId, toast]);

  const addFact = () => {
    setFacts((list) => [...list, { id: 'tmp_' + Date.now(), title: '', content: '' }]);
  };

  const updateFact = (id: string, patch: Partial<MemoryFact>) => {
    setFacts((list) => list.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const removeFact = (id: string) => {
    setFacts((list) => list.filter((f) => f.id !== id));
  };

  const handleSave = async () => {
    if (!roomId || saving) return;
    setSaving(true);
    try {
      const res = await apiFetch('/api/rooms/' + roomId + '/memory', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ announcement, facts }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || '保存失败');
      const mem = data?.memory || { announcement, facts };
      setAnnouncement(mem.announcement || '');
      setFacts(Array.isArray(mem.facts) ? mem.facts : facts);
      toast('群共享记忆已保存，后续所有智能体发言都会参考');
    } catch (err: any) {
      toast(`保存失败：${err?.message || '网络错误'}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
        {/* 头部 */}
        <div className="px-5 pt-4 pb-3 border-b flex items-start justify-between gap-4" style={{ borderColor: 'var(--line)' }}>
          <div>
            <div className="font-bold text-base flex items-center gap-2">
              <BookMarked size={18} color="var(--accent)" />
              群公告与共享记忆
            </div>
            <div className="text-xs mt-1" style={{ color: 'var(--muted)' }}>
              {activeRoom?.name || '当前空间'} · 沉淀全群共识与长期决策
            </div>
          </div>
          <button onClick={onClose} className="btn btn-ghost btn-sm" title="关闭">
            <X size={17} />
          </button>
        </div>

        {/* 内容区 */}
        <div className="p-5 overflow-y-auto flex-1 space-y-5">
          {loading ? (
            <div className="space-y-3 py-1">
              {[0, 1, 2].map((i) => (
                <div key={i} className="rounded-lg animate-pulse" style={{ height: 32, background: 'var(--card-hover)' }} />
              ))}
            </div>
          ) : (
            <>
              {/* 群公告 */}
              <div className="surface p-4">
                <div className="flex items-center gap-2 mb-2 font-semibold text-sm">
                  <Megaphone size={15} color="var(--accent)" />
                  群公告
                </div>
                <textarea
                  className="input"
                  rows={3}
                  value={announcement}
                  onChange={(e) => setAnnouncement(e.target.value)}
                  placeholder="输入全群共同遵守的背景、目标或规范…"
                  style={{ resize: 'vertical' }}
                />
                <p className="text-xs mt-2 mb-0" style={{ color: 'var(--muted)' }}>
                  将自动注入所有智能体与蜂群的系统提示，作为全群共识
                </p>
              </div>

              {/* 长期记忆 */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    <Lightbulb size={15} color="var(--accent2)" />
                    长期记忆 / 决策共识
                    <span className="chip">{facts.length}</span>
                  </div>
                  <button onClick={addFact} className="btn btn-ghost btn-sm">
                    <Plus size={14} /> 新增一条
                  </button>
                </div>

                {facts.length === 0 ? (
                  <div className="surface p-6 text-center text-xs" style={{ color: 'var(--muted)' }}>
                    暂无长期记忆条目，点击右上角「+ 新增一条」记录关键决策、约束或结论。
                  </div>
                ) : (
                  <div className="space-y-3">
                    {facts.map((fact, idx) => (
                      <div key={fact.id} className="surface p-3.5 space-y-2">
                        <div className="flex items-center gap-2">
                          <span className="chip chip-lime flex-shrink-0">#{idx + 1}</span>
                          <input
                            className="input flex-1"
                            value={fact.title || ''}
                            onChange={(e) => updateFact(fact.id, { title: e.target.value })}
                            placeholder="条目标题（如：技术栈约定 / 关键架构决策）"
                          />
                          <button
                            onClick={() => removeFact(fact.id)}
                            className="btn btn-ghost btn-sm"
                            title="删除此条"
                            type="button"
                          >
                            <Trash2 size={15} color="var(--warn)" />
                          </button>
                        </div>
                        <textarea
                          className="input"
                          rows={2}
                          value={fact.content || ''}
                          onChange={(e) => updateFact(fact.id, { content: e.target.value })}
                          placeholder="详细内容：背景、结论、适用范围…"
                          style={{ resize: 'vertical' }}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* 底部操作栏 */}
        <div
          className="px-5 py-3 border-t flex items-center justify-between gap-3"
          style={{ borderColor: 'var(--line)', background: 'var(--card)' }}
        >
          <span className="text-xs" style={{ color: 'var(--dim)' }}>
            修改后点击保存生效，所有成员与智能体共享
          </span>
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="btn btn-ghost" type="button">关闭</button>
            <button onClick={handleSave} disabled={saving || loading || !roomId} className="btn btn-primary" type="button">
              <Save size={15} />
              {saving ? '保存中…' : '保存记忆'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
