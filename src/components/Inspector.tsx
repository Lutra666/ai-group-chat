import React, { useEffect, useState } from 'react';
import { Activity, Check, LayoutGrid, Save, Trash2, X } from 'lucide-react';
import { useStore } from '../store';
import { api } from '../api';
import { apiFetch } from '../utils/http';
import { Avatar } from './Avatar';
import { Markdown } from './Markdown';
import { ConfirmDialog } from './Modal';

const SOURCE_LABEL: Record<string, string> = {
  human: '群主',
  local: '本机',
  demo: '演示角色',
  remote: '远程',
  api: 'API',
};

export function Inspector({ onClose }: { onClose?: () => void }) {
  const { activeRoomId, activeRoom, members, runs, selectedMemberId, setSelectedMemberId, toast, network } = useStore();
  const [tab, setTab] = useState<'overview' | 'feed'>('overview');
  const [form, setForm] = useState<Record<string, string>>({});
  const [cfg, setCfg] = useState<Record<string, any>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [cancelRunId, setCancelRunId] = useState<string | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const bots = members.filter((m) => m.roomId === activeRoomId && m.source !== 'human');
  const onlineBots = bots.filter((m) => m.status !== 'offline');
  const selected = selectedMemberId ? members.find((m) => m.id === selectedMemberId) || null : null;

  useEffect(() => {
    if (selectedMemberId) setTab('overview');
  }, [selectedMemberId]);

  useEffect(() => {
    if (!selected) return;
    setForm({ name: selected.name, roleTitle: selected.roleTitle, apiKey: '' });
    setCfg({ ...selected.config });
    setDirty(false);
  }, [selected?.id]);

  const save = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      const patchCfg: any = { ...cfg };
      if (form.apiKey) patchCfg.apiKey = form.apiKey;
      delete patchCfg.argsText;
      if (cfg.argsText !== undefined) {
        patchCfg.argsTemplate = String(cfg.argsText).split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
      }
      await api.updateMember(selected.id, { name: form.name, roleTitle: form.roleTitle, config: patchCfg });
      setDirty(false);
      toast('成员配置已保存');
    } catch (e: any) { toast(e.message, 'error'); }
    setSaving(false);
  };

  const remove = async () => {
    if (!selected || confirmBusy) return;
    setConfirmBusy(true);
    try {
      await api.deleteMember(selected.id);
      setSelectedMemberId(null);
      toast(`已移除 ${selected.name}`);
      setConfirmRemove(false);
    } catch (e: any) { toast(e.message, 'error'); }
    setConfirmBusy(false);
  };

  const setF = (k: string, v: string) => { setForm((f) => ({ ...f, [k]: v })); setDirty(true); };
  const setC = (k: string, v: any) => { setCfg((c) => ({ ...c, [k]: v })); setDirty(true); };
  const roomRuns = runs.filter((r) => r.roomId === activeRoomId).slice(0, 18);

  const cancelRun = async (id: string) => {
    if (confirmBusy) return;
    setConfirmBusy(true);
    try {
      const res = await apiFetch('/api/runs/' + id + '/cancel', { method: 'POST' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      toast('已发送终止指令');
      setCancelRunId(null);
    } catch (err: any) {
      toast(err?.message || '终止指令发送失败', 'error');
    }
    setConfirmBusy(false);
  };

  const runRow = (r: (typeof roomRuns)[number], isFirst = false) => {
    const m = members.find((x) => x.id === r.memberId);
    return (
      <details key={r.id} style={{ borderTop: isFirst ? 'none' : '1px solid var(--line)' }}>
        <summary className="flex items-center justify-between cursor-pointer list-none px-2.5 py-2 text-[11.5px] hover:bg-[var(--card-hover)] transition-colors">
          <span className="flex items-center gap-1.5 truncate min-w-0">
            <span className={`dot flex-shrink-0 ${r.status === 'done' ? 'dot-online' : r.status === 'running' ? 'dot-busy' : 'dot-offline'}`} style={r.status === 'error' ? { background: 'var(--danger)' } : {}} />
            <span className="truncate">{m?.name || '智能体'}</span>
          </span>
          <span className="flex items-center gap-1.5 flex-shrink-0">
            <span className="font-mono text-[10px]" style={{ color: 'var(--dim)' }}>{r.status === 'running' ? '运行中' : `${(r.durationMs / 1000).toFixed(1)}s`}</span>
            {r.status === 'running' && (
              <button type="button" className="btn btn-sm btn-danger" onClick={(e) => { e.stopPropagation(); e.preventDefault(); setCancelRunId(r.id); }}>终止</button>
            )}
          </span>
        </summary>
        {r.output && <div className="px-2.5 pb-2.5 text-xs"><Markdown text={r.output.slice(0, 500)} /></div>}
      </details>
    );
  };

  return (
    <aside className="inspector-panel flex flex-col h-full min-h-0" style={{ width: 320 }}>
      <div className="p-2.5 border-b flex items-center gap-1" style={{ borderColor: 'var(--line)' }}>
        <button onClick={() => setTab('overview')} className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium transition-colors" style={tab === 'overview' ? { background: 'var(--accent-soft)', color: 'var(--accent)' } : { background: 'transparent', color: 'var(--muted)' }}>
          <LayoutGrid size={12} /> 群组概览
        </button>
        <button onClick={() => setTab('feed')} className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium transition-colors" style={tab === 'feed' ? { background: 'var(--accent-soft)', color: 'var(--accent)' } : { background: 'transparent', color: 'var(--muted)' }}>
          <Activity size={12} /> 执行动态
          {runs.some((r) => r.status === 'running' && r.roomId === activeRoomId) && <span className="dot dot-busy" style={{ width: 5, height: 5 }} />}
        </button>
        {onClose && (
          <button type="button" onClick={onClose} className="chat-icon-btn" style={{ width: 30, height: 30, flexShrink: 0 }} title="收起信息面板" aria-label="收起信息面板">
            <X size={15} />
          </button>
        )}
      </div>

      {tab === 'overview' ? (
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {selected ? (
            <>
              <div className="rounded-xl p-3 surface flex items-start gap-3">
                <Avatar member={selected} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-sm truncate">{selected.name}</div>
                  <div className="text-[11px] mt-1 flex items-center gap-1.5 min-w-0" style={{ color: 'var(--dim)' }}>
                    <span className={`dot flex-shrink-0 ${selected.status === 'busy' ? 'dot-busy' : selected.status === 'offline' ? 'dot-offline' : 'dot-online'}`} style={{ width: 5, height: 5 }} />
                    <span className="flex-shrink-0">{selected.status === 'busy' ? '执行中' : selected.status === 'offline' ? '离线' : '在线'}</span>
                    <span className="flex-shrink-0">·</span>
                    <span className="truncate">{SOURCE_LABEL[selected.source] || selected.source} / {selected.adapterType}</span>
                  </div>
                </div>
                <button onClick={() => setSelectedMemberId(null)} className="btn btn-ghost btn-sm" style={{ width: 24, padding: 0, flexShrink: 0 }} title="返回群组概览" aria-label="返回群组概览"><X size={14} /></button>
              </div>

              <div className="space-y-3">
                <div><label className="label">群内昵称</label><input className="input" value={form.name || ''} onChange={(e) => setF('name', e.target.value)} disabled={selected.source === 'human'} /></div>
                <div><label className="label">角色定位</label><input className="input" value={form.roleTitle || ''} onChange={(e) => setF('roleTitle', e.target.value)} placeholder="如：架构师 / 前端专家" /></div>

                {(selected.adapterType === 'codex' || selected.adapterType === 'claude' || selected.adapterType === 'custom') && selected.source !== 'remote' && (
                  <div><label className="label">本机工作目录 cwd</label><input className="input font-mono text-xs" value={cfg.cwd || ''} onChange={(e) => setC('cwd', e.target.value)} placeholder="留空使用中枢运行目录" /></div>
                )}
                {selected.adapterType === 'codex' && selected.source !== 'remote' && (
                  <div>
                    <label className="label">Codex 沙箱权限</label>
                    <select className="input" value={cfg.sandbox || 'read-only'} onChange={(e) => setC('sandbox', e.target.value)}>
                      <option value="read-only">read-only（只读安全模式）</option>
                      <option value="workspace-write">workspace-write（允许改工作区文件）</option>
                    </select>
                  </div>
                )}
                {(selected.adapterType === 'openai' || selected.adapterType === 'codex' || selected.adapterType === 'claude') && (
                  <div><label className="label">模型 Model（可选）</label><input className="input font-mono text-xs" value={cfg.model || ''} onChange={(e) => setC('model', e.target.value)} placeholder={selected.adapterType === 'openai' ? 'gpt-4o-mini / deepseek-chat' : 'CLI 默认模型'} /></div>
                )}
                {selected.adapterType === 'openai' && (
                  <div><label className="label">API Key（留空则不修改）</label><input type="password" className="input font-mono text-xs" value={form.apiKey || ''} onChange={(e) => setF('apiKey', e.target.value)} placeholder={cfg.apiKey ? '已配置密钥（输入以覆盖）' : 'sk-...'} /></div>
                )}
                {selected.adapterType === 'custom' && (
                  <>
                    <div><label className="label">可执行文件</label><input className="input font-mono text-xs" value={cfg.command || ''} onChange={(e) => setC('command', e.target.value)} /></div>
                    <div><label className="label">参数模板（逗号或换行分隔，{'{prompt}'} 占位）</label><textarea className="input font-mono text-xs" rows={2} value={cfg.argsText !== undefined ? cfg.argsText : (Array.isArray(cfg.argsTemplate) ? cfg.argsTemplate.join(', ') : '')} onChange={(e) => setC('argsText', e.target.value)} /></div>
                  </>
                )}
                <div><label className="label">人格 / 补充指令</label><textarea className="input" rows={2} value={cfg.persona || ''} onChange={(e) => setC('persona', e.target.value)} placeholder="给这位智能体的专属提示词…" /></div>

                {selected.source !== 'human' && (
                  <div className="flex items-center gap-2 pt-1">
                    {dirty ? (
                      <button onClick={save} disabled={saving} className="btn btn-primary btn-sm flex-1"><Save size={12} /> {saving ? '保存中…' : '保存修改'}</button>
                    ) : (
                      <span className="flex items-center gap-1.5 text-[11.5px] flex-1" style={{ color: 'var(--dim)' }}><Check size={12} /> 已保存</span>
                    )}
                    <button onClick={() => setConfirmRemove(true)} className="btn btn-sm btn-danger" title="移出群聊" aria-label="移出群聊"><Trash2 size={12} /></button>
                  </div>
                )}
              </div>

              {selected.capabilities.length > 0 && (
                <div>
                  <div className="section-label mb-2">能力标签</div>
                  <div className="flex flex-wrap gap-1">{selected.capabilities.map((c) => <span key={c} className="chip">{c}</span>)}</div>
                </div>
              )}
            </>
          ) : (
            <div>
              <div className="font-semibold text-[14px] truncate">{activeRoom?.name || '当前群聊'}</div>
              <div className="text-[11.5px] mt-1.5 leading-relaxed" style={{ color: 'var(--muted)' }}>
                {onlineBots.length} 位智能体在线。点选左侧成员，查看资料与参数。
              </div>
            </div>
          )}

          {/* Network */}
          <div>
            <div className="section-label mb-2">网络入口</div>
            <div className="rounded-lg p-2.5 space-y-1 font-mono text-[10.5px]" style={{ background: 'var(--input-bg)', border: '1px solid var(--line)', color: 'var(--muted)' }}>
              {network?.urls?.map((u) => <div key={u} className="truncate" title={u}>{u}</div>)}
              {(!network?.urls || network.urls.length === 0) && <div className="truncate">仅本机可访问</div>}
            </div>
          </div>

          {/* Recent runs */}
          <div>
            <div className="section-label mb-2">最近执行</div>
            {roomRuns.length > 0 ? (
              <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--line)', background: 'var(--card)' }}>
                {roomRuns.slice(0, 5).map((r, i) => runRow(r, i === 0))}
              </div>
            ) : (
              <div className="text-[11.5px] py-3 text-center rounded-lg" style={{ color: 'var(--dim)', border: '1px solid var(--line)' }}>还没有执行记录，@ 一位成员试试</div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
          {roomRuns.map((r) => {
            const m = members.find((x) => x.id === r.memberId);
            const color = r.status === 'done' ? 'var(--ok)' : r.status === 'running' ? 'var(--warn)' : r.status === 'error' ? 'var(--danger)' : 'var(--dim)';
            return (
              <div key={r.id} className="rounded-xl p-3 surface">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-semibold flex items-center gap-1.5"><span className="dot" style={{ background: color }} />{m?.name || '智能体'}</span>
                  <span className="flex items-center gap-1.5 flex-shrink-0">
                    <span className="font-mono text-[10px]" style={{ color }}>{r.status === 'running' ? 'RUNNING' : r.status.toUpperCase()}</span>
                    {r.status === 'running' && (
                      <button type="button" className="btn btn-sm btn-danger" onClick={() => setCancelRunId(r.id)}>终止</button>
                    )}
                  </span>
                </div>
                <div className="text-[10.5px] mb-2 truncate" style={{ color: 'var(--dim)' }} title={r.prompt}>{r.triggerType} · {r.prompt.slice(0, 60)}</div>
                {r.output && r.status !== 'running' && <div className="max-h-44 overflow-y-auto rounded-lg p-2" style={{ background: 'var(--card-hover)' }}><Markdown text={r.output} /></div>}
              </div>
            );
          })}
          {roomRuns.length === 0 && <div className="text-center text-xs py-12" style={{ color: 'var(--dim)' }}>实时执行流空闲中</div>}
        </div>
      )}

      {confirmRemove && selected && (
        <ConfirmDialog
          title="移除成员"
          message={`确定将「${selected.name}」移出群聊吗？该操作不可撤销。`}
          confirmText="移除成员"
          danger
          loading={confirmBusy}
          onCancel={() => setConfirmRemove(false)}
          onConfirm={remove}
        />
      )}
      {cancelRunId && (
        <ConfirmDialog
          title="终止执行"
          message="确定终止该智能体当前的运行任务吗？"
          confirmText="终止运行"
          danger
          loading={confirmBusy}
          onCancel={() => setCancelRunId(null)}
          onConfirm={() => cancelRun(cancelRunId)}
        />
      )}
    </aside>
  );
}
