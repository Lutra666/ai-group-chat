import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, Check, ChevronDown, Clock, Compass, FlaskConical,
  Hammer, Hexagon, Loader2, Search, ShieldCheck, Sparkles, Users, X,
} from 'lucide-react';
import { useStore } from '../store';
import { apiFetch } from '../utils/http';
import { Markdown } from './Markdown';

interface SwarmBee {
  key: string;
  role: string;
  memberId: string;
  memberName: string;
  status: 'queued' | 'running' | 'done' | 'error';
  output: string;
  draft?: string;
  reviewNote?: string;
  durationMs?: number;
}

interface SwarmRun {
  id: string;
  roomId: string;
  goal: string;
  status: 'running' | 'synthesizing' | 'done' | 'error';
  phase?: 'draft' | 'review' | 'synthesize' | 'done';
  crossReview?: boolean;
  bees: SwarmBee[];
  summary: string;
  createdAt: string;
  finishedAt?: string;
}

const ROLES = [
  { key: 'scout', label: '需求侦察兵', desc: '拆解目标、挖掘真实需求与边界', icon: Search, color: 'var(--accent2)' },
  { key: 'architect', label: '架构参谋', desc: '设计整体架构、模块划分与路线', icon: Compass, color: 'var(--accent)' },
  { key: 'builder', label: '执行工匠', desc: '落地实现、产出可执行方案与代码', icon: Hammer, color: 'var(--accent2)' },
  { key: 'critic', label: '红队挑刺官', desc: '寻找漏洞、风险与反方观点', icon: ShieldCheck, color: 'var(--warn)' },
  { key: 'tester', label: '验收专家', desc: '制定验收标准、测试与验证结果', icon: FlaskConical, color: 'var(--accent)' },
];

const ROLE_LABEL: Record<string, string> = Object.fromEntries(ROLES.map((r) => [r.key, r.label]));

const EXAMPLES = [
  '例如：设计一套面向大学生团队的 AI 自习室产品方案',
  '为现有 Web 应用制定一次零停机架构升级与压测验收方案',
  '策划一场 500 人规模的 AI 黑客松：赛程、评审与风控全案',
  '审查当前项目的支付链路，找出安全漏洞并给出修复清单',
];

const RUN_STATUS: Record<SwarmRun['status'], { label: string; chip: string }> = {
  running: { label: '运行中', chip: 'chip-cyan' },
  synthesizing: { label: '正在汇总结果…', chip: 'chip-amber' },
  done: { label: '已完成', chip: 'chip-lime' },
  error: { label: '异常', chip: 'chip-rose' },
};

function formatTime(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function SwarmModal({ onClose }: { onClose: () => void }) {
  const { activeRoom, members, toast } = useStore();
  const roomId: string | undefined = activeRoom?.id;

  const [goal, setGoal] = useState('');
  const [roles, setRoles] = useState<string[]>(['scout', 'architect', 'builder', 'critic']);
  const [useExisting, setUseExisting] = useState(true);
  const [engine, setEngine] = useState<'reuse' | 'dsh' | 'openai'>('reuse');
  const [oaiCfg, setOaiCfg] = useState({ baseUrl: 'https://api.deepseek.com/v1', apiKey: '', model: 'deepseek-chat' });
  const [crossReview, setCrossReview] = useState(false);
  const [taskSyncing, setTaskSyncing] = useState<Record<string, boolean>>({});
  const [taskSynced, setTaskSynced] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [goalErr, setGoalErr] = useState('');
  const [swarms, setSwarms] = useState<SwarmRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  // undefined = 跟随最新一个；string = 指定展开；null = 全部收起
  const [expandedId, setExpandedId] = useState<string | null | undefined>(undefined);
  const mountedRef = useRef(true);

  const fetchSwarms = useCallback(async (silent = true) => {
    if (!roomId) { setLoading(false); return; }
    try {
      const res = await apiFetch(`/api/swarms?roomId=${encodeURIComponent(roomId)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (!mountedRef.current) return;
      setSwarms(Array.isArray(data.swarms) ? data.swarms : []);
      setLoadError('');
    } catch (e: any) {
      if (mountedRef.current && !silent) setLoadError(e?.message || '加载失败');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    mountedRef.current = true;
    setLoading(true);
    setExpandedId(undefined);
    fetchSwarms(false);
    const timer = setInterval(() => fetchSwarms(true), 1500);
    return () => {
      mountedRef.current = false;
      clearInterval(timer);
    };
  }, [fetchSwarms]);

  const toggleRole = (key: string) => {
    setRoles((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const launch = async () => {
    const text = goal.trim();
    if (!roomId || busy) return;
    if (!text) {
      setGoalErr('请输入任务目标');
      toast('请输入任务目标', 'error');
      return;
    }
    setGoalErr('');
    if (roles.length === 0) {
      toast('请至少选择 1 个参与角色', 'error');
      return;
    }
    setBusy(true);
    try {
      if (engine === 'openai' && !oaiCfg.model.trim()) {
        toast('请填写 Model 名称', 'error');
        setBusy(false);
        return;
      }
      const body: any = { goal: text, roles, useExisting, engine, crossReview };
      if (engine === 'openai') body.openaiConfig = { baseUrl: oaiCfg.baseUrl, apiKey: oaiCfg.apiKey, model: oaiCfg.model };
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(roomId)}/swarms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        if (res.status === 400) setGoalErr(data.error || '任务目标参数有误，请调整后重试');
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setExpandedId(data.swarm?.id || undefined);
      toast('并行任务已启动，结果将自动汇总到当前群聊并同步看板');
      await fetchSwarms(true);
    } catch (e: any) {
      toast(e?.message || '启动并行任务失败', 'error');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const convertToTasks = async (swarmId: string) => {
    if (taskSyncing[swarmId] || taskSynced[swarmId]) return;
    setTaskSyncing((p) => ({ ...p, [swarmId]: true }));
    try {
      const res = await apiFetch(`/api/swarms/${swarmId}/to-tasks`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const count = data.count ?? data.created ?? data.tasks?.length ?? 0;
      setTaskSynced((p) => ({ ...p, [swarmId]: true }));
      toast(`已将执行行动清单转成 ${count} 条看板任务`);
    } catch (e: any) {
      toast(e?.message || '转看板任务失败', 'error');
    } finally {
      setTaskSyncing((p) => ({ ...p, [swarmId]: false }));
    }
  };

  const onlineCount = members.filter((m) => m.status === 'online' || m.status === 'busy').length;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 920 }} onClick={(e) => e.stopPropagation()}>
        {/* 头部 */}
        <div className="px-5 pt-4 pb-3 border-b flex items-start justify-between gap-4" style={{ borderColor: 'var(--line)' }}>
          <div>
            <div className="font-bold text-base flex items-center gap-2">
              <Hexagon size={18} color="var(--accent)" />
              蜂群并行协作
            </div>
            <div className="text-xs mt-1" style={{ color: 'var(--muted)' }}>
              多只智能体围绕同一目标并行开工，自动汇总共识与分歧
            </div>
          </div>
          <button onClick={onClose} className="btn btn-ghost btn-sm" title="关闭">
            <X size={17} />
          </button>
        </div>

        {/* 内容区 */}
        <div className="p-5 overflow-y-auto flex-1 space-y-5">
          {/* 发起面板 */}
          <section className="pb-5 border-b space-y-0" style={{ borderColor: 'var(--line)' }}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold" style={{ color: 'var(--text)' }}>任务目标</span>
              <span className="text-[11px]" style={{ color: 'var(--dim)' }}>
                当前工作群：{activeRoom?.name || roomId || '未选择'}{onlineCount > 0 ? ` · ${onlineCount} 位智能体在线` : ''}
              </span>
            </div>
            <textarea
              className="input"
              rows={2}
              value={goal}
              onChange={(e) => { setGoal(e.target.value); if (goalErr) setGoalErr(''); }}
              placeholder="例如：设计一套面向大学生团队的 AI 自习室产品方案"
              style={{ resize: 'vertical', ...(goalErr ? { borderColor: 'var(--danger)' } : {}) }}
            />
            {goalErr && <div style={{ color: 'var(--danger)', fontSize: 11.5, marginTop: 4 }}>{goalErr}</div>}
            <div className="flex flex-wrap gap-1.5 mt-2">
              {EXAMPLES.map((ex, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setGoal(ex)}
                  className="chip hover:opacity-90"
                  style={{ cursor: 'pointer', background: 'var(--input-bg)', color: 'var(--muted)', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}
                  title={ex}
                >
                  <Sparkles size={10} color="var(--accent)" />
                  {ex.replace(/^例如：/, '')}
                </button>
              ))}
            </div>

            {/* 蜂群执行引擎 */}
            <div className="mt-4 mb-2 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold mr-1">蜂群执行引擎</span>
              {([
                { key: 'reuse', label: '复用在线成员' },
                { key: 'dsh', label: '统一 DSH 引擎' },
                { key: 'openai', label: '统一 OpenAI 兼容 API' },
              ] as const).map((item) => {
                const on = engine === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setEngine(item.key)}
                    className="chip"
                    style={{
                      cursor: 'pointer',
                      padding: '5px 11px',
                      background: on ? 'var(--accent-soft)' : 'var(--card)',
                      color: on ? 'var(--accent)' : 'var(--muted)',
                      border: `1px solid ${on ? 'var(--accent)' : 'var(--line)'}`,
                    }}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
            <div className="text-[11px] mb-1" style={{ color: 'var(--dim)' }}>
              {engine === 'reuse' && '复用群里现有在线成员（含真实 Codex/Claude）'}
              {engine === 'dsh' && '统一用本机 DSH（DeepSeek Harness）并行跑'}
              {engine === 'openai' && '统一用指定大模型并发跑'}
            </div>
            {engine === 'openai' && (
              <div className="grid grid-cols-3 gap-2 max-sm:grid-cols-1 mt-2 p-2.5 rounded-xl" style={{ background: 'var(--input-bg)', border: '1px solid var(--line)' }}>
                <input className="input text-xs" placeholder="Base URL" value={oaiCfg.baseUrl} onChange={(e) => setOaiCfg({ ...oaiCfg, baseUrl: e.target.value })} />
                <input type="password" className="input text-xs" placeholder="API Key" value={oaiCfg.apiKey} onChange={(e) => setOaiCfg({ ...oaiCfg, apiKey: e.target.value })} />
                <input className="input text-xs" placeholder="Model" value={oaiCfg.model} onChange={(e) => setOaiCfg({ ...oaiCfg, model: e.target.value })} />
              </div>
            )}

            {/* 角色选择 */}
            <div className="flex items-center justify-between mt-4 mb-2">
              <span className="text-xs font-semibold">参与角色 <span style={{ color: 'var(--dim)', fontWeight: 400 }}>（已选 {roles.length}/5）</span></span>
            </div>
            <div className="grid grid-cols-5 gap-2 max-md:flex max-md:flex-wrap">
              {ROLES.map((r) => {
                const Icon = r.icon;
                const on = roles.includes(r.key);
                return (
                  <button
                    key={r.key}
                    type="button"
                    onClick={() => toggleRole(r.key)}
                    className="rounded-xl p-2.5 text-left transition-all"
                    style={{
                      background: on ? 'var(--accent-soft)' : 'var(--card)',
                      border: `1px solid ${on ? 'var(--accent)' : 'var(--line)'}`,
                      cursor: 'pointer',
                      flex: '1 1 140px',
                      minWidth: 0,
                    }}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <Icon size={16} color={on ? 'var(--accent)' : r.color} />
                      <span
                        className="dot"
                        style={{ background: on ? r.color : 'var(--dim)', opacity: on ? 1 : 0.35 }}
                      />
                    </div>
                    <div className="text-xs font-semibold truncate" style={{ color: 'var(--text)' }}>{r.label}</div>
                    <div className="text-[10.5px] leading-snug mt-1" style={{ color: 'var(--muted)' }}>{r.desc}</div>
                  </button>
                );
              })}
            </div>

            {/* 底部操作行 */}
            <div className="flex flex-wrap items-center justify-between gap-3 mt-4 pt-3 border-t" style={{ borderColor: 'var(--line)' }}>
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--muted)' }}>
                  <input type="checkbox" checked={useExisting} onChange={(e) => setUseExisting(e.target.checked)} />
                  <span>优先复用群里已在线的智能体（含你接入的真实 Codex/Claude），不足时自动补齐蜂群成员</span>
                </label>
                <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--muted)' }}>
                  <input type="checkbox" checked={crossReview} onChange={(e) => setCrossReview(e.target.checked)} />
                  <span>开启交叉互评阶段（初稿后互相挑刺并修订，质量更高但更慢）</span>
                </label>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !roomId}
                onClick={launch}
              >
                {busy ? <Loader2 size={14} className="spin" /> : <Hexagon size={14} />}
                {busy ? '处理中…' : '开始并行任务'}
              </button>
            </div>
            <div className="text-[11px] mt-2" style={{ color: 'var(--dim)' }}>
              提示：执行结果会自动汇总发送到当前工作群并生成看板记录。
            </div>
          </section>

          {/* 蜂群任务队列 */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Users size={15} color="var(--accent)" />
                蜂群任务队列
                <span className="chip">{swarms.length}</span>
              </div>
              <span className="text-[11px] flex items-center gap-1" style={{ color: 'var(--dim)' }}>
                <Clock size={11} /> 每 1.5 秒自动刷新
              </span>
            </div>

            {loading && swarms.length === 0 ? (
              <div className="surface p-6 text-center text-xs" style={{ color: 'var(--muted)' }}>
                <Loader2 size={16} className="spin inline-block mr-2" />正在加载蜂群任务…
              </div>
            ) : loadError && swarms.length === 0 ? (
              <div className="surface p-6 text-center text-xs" style={{ color: 'var(--warn)' }}>{loadError}</div>
            ) : swarms.length === 0 ? (
              <div className="surface p-8 text-center text-xs" style={{ color: 'var(--muted)' }}>
                <Hexagon size={26} className="mx-auto mb-2 opacity-40" />
                还没有并行任务记录，输入目标并点击「开始并行任务」发起第一次协同任务吧。
              </div>
            ) : (
              <div className="space-y-3">
                {swarms.map((run) => {
                  const expanded = expandedId === undefined ? run.id === swarms[0]?.id : expandedId === run.id;
                  const bees = Array.isArray(run.bees) ? run.bees : [];
                  const total = bees.length;
                  const doneCount = bees.filter((b) => b.status === 'done').length;
                  const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0;
                  const st = RUN_STATUS[run.status] || RUN_STATUS.running;
                  const hasReview = Boolean(run.crossReview) || run.phase === 'review' || bees.some((b) => !!b.reviewNote);
                  const steps = [
                    { key: 'draft', label: '初稿' },
                    ...(hasReview ? [{ key: 'review', label: '交叉互评' }] : []),
                    { key: 'synthesize', label: '结果汇总' },
                    { key: 'done', label: '完成' },
                  ];
                  let curIdx = steps.findIndex((s) => s.key === run.phase);
                  if (run.status === 'done' || run.phase === 'done') curIdx = steps.length - 1;
                  else if (curIdx < 0) curIdx = run.status === 'synthesizing' ? steps.findIndex((s) => s.key === 'synthesize') : 0;

                  return (
                    <div key={run.id} className="surface overflow-hidden">
                      {/* 任务头部（点击展开/收起） */}
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setExpandedId(expanded ? null : run.id)}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpandedId(expanded ? null : run.id); } }}
                        className="p-3.5 cursor-pointer transition-colors"
                        style={{ background: expanded ? 'var(--card-hover)' : 'var(--card)' }}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="text-[13px] font-semibold leading-snug" style={{ color: 'var(--text)' }}>{run.goal}</div>
                            <div className="text-[10.5px] mt-1 flex items-center gap-2 flex-wrap" style={{ color: 'var(--dim)' }}>
                              <span className="font-mono">{run.id.slice(-8)}</span>
                              {run.createdAt && <span>发起于 {formatTime(run.createdAt)}</span>}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 flex-shrink-0">
                            <span className={`chip ${st.chip}`}>
                              {run.status === 'running' && <Loader2 size={10} className="spin" />}
                              {run.status === 'synthesizing' && <Loader2 size={10} className="spin" />}
                              {run.status === 'done' && <Check size={10} />}
                              {run.status === 'error' && <AlertTriangle size={10} />}
                              {st.label}
                            </span>
                            <ChevronDown
                              size={15}
                              color="var(--muted)"
                              style={{ transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform .15s ease' }}
                            />
                          </div>
                        </div>
                        <div className="flex items-center gap-3 mt-2.5">
                          <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--accent-soft)' }}>
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${pct}%`, background: 'var(--accent)', transition: 'width .3s ease' }}
                            />
                          </div>
                          <span className="text-[11px] flex-shrink-0 font-medium" style={{ color: 'var(--muted)' }}>
                            {doneCount}/{total} 完成
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                          {steps.map((s, i) => {
                            const active = i === curIdx;
                            const finished = i < curIdx || run.status === 'done';
                            return (
                              <React.Fragment key={s.key}>
                                {i > 0 && <span className="text-[10px]" style={{ color: 'var(--dim)' }}>→</span>}
                                <span
                                  className="chip"
                                  style={{
                                    fontSize: 10,
                                    padding: '1px 7px',
                                    color: active || finished ? 'var(--accent)' : 'var(--dim)',
                                    background: active ? 'var(--accent-soft)' : 'var(--card)',
                                    border: `1px solid ${active ? 'var(--accent)' : 'var(--line)'}`,
                                    fontWeight: active ? 600 : 400,
                                  }}
                                >
                                  {finished && <Check size={9} />}
                                  {s.label}
                                </span>
                              </React.Fragment>
                            );
                          })}
                        </div>
                      </div>

                      {/* 展开详情 */}
                      {expanded && (
                        <div className="p-3.5 pt-3 border-t space-y-3" style={{ borderColor: 'var(--line)' }}>
                          <div className="grid grid-cols-2 gap-2.5 max-sm:grid-cols-1">
                            {bees.map((bee, idx) => (
                              <BeeCard key={`${bee.key || bee.role}-${idx}`} bee={bee} />
                            ))}
                            {bees.length === 0 && (
                              <div className="col-span-2 text-xs text-center py-3" style={{ color: 'var(--dim)' }}>正在编组蜂群成员…</div>
                            )}
                          </div>

                          {run.status === 'synthesizing' && (
                            <div className="rounded-lg px-3 py-2 text-xs flex items-center gap-2" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                              <Loader2 size={14} className="spin" /> 正在汇总结果…
                            </div>
                          )}

                          {run.status === 'done' && run.summary && (
                            <div className="pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--line)' }}>
                              <div className="flex items-center justify-between flex-wrap gap-2 font-semibold text-[13px]" style={{ color: 'var(--text)' }}>
                                <span>执行结果汇总</span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    className="btn btn-sm"
                                    onClick={(e) => { e.stopPropagation(); window.open('/api/swarms/' + run.id + '/export', '_blank'); }}
                                  >
                                    导出 .md
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-primary"
                                    disabled={taskSyncing[run.id] || taskSynced[run.id]}
                                    onClick={(e) => { e.stopPropagation(); convertToTasks(run.id); }}
                                  >
                                    {taskSyncing[run.id] ? '处理中…' : taskSynced[run.id] ? '已同步看板' : '转为看板任务'}
                                  </button>
                                </div>
                              </div>
                              <div>
                                <Markdown text={run.summary} />
                              </div>
                            </div>
                          )}

                          {run.status === 'error' && !run.summary && (
                            <div className="rounded-xl p-3 text-xs flex items-center gap-2" style={{ color: 'var(--warn)', background: 'var(--accent-soft)' }}>
                              <AlertTriangle size={14} /> 本次蜂群任务出现异常，可查看上方各成员产出定位原因。
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function BeeCard({ bee }: { bee: SwarmBee }) {
  const roleLabel = ROLE_LABEL[bee.role] || bee.role;
  return (
    <div className="rounded-xl p-3" style={{ background: 'var(--input-bg)', border: '1px solid var(--line)' }}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold truncate" style={{ color: 'var(--text)' }}>{bee.memberName || '蜂群成员'}</div>
          <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--dim)' }}>{roleLabel}</div>
        </div>
        {bee.status === 'running' && (
          <span className="chip chip-cyan"><Loader2 size={10} className="spin" />运行中</span>
        )}
        {bee.status === 'done' && (
          <span className="chip chip-lime"><Check size={10} />已完成</span>
        )}
        {bee.status === 'queued' && (
          <span className="chip"><Clock size={10} />排队中</span>
        )}
        {bee.status === 'error' && (
          <span className="chip chip-rose"><X size={10} />异常</span>
        )}
      </div>

      {bee.status === 'running' && (
        <div className="mt-2.5 space-y-1.5">
          <div className="text-[11px] flex items-center gap-1.5" style={{ color: 'var(--accent2)' }}>
            <span className="dot dot-busy" />正在思考…
          </div>
          <div className="h-2 rounded animate-pulse" style={{ background: 'var(--accent-soft)', width: '92%' }} />
          <div className="h-2 rounded animate-pulse" style={{ background: 'var(--accent-soft)', width: '64%' }} />
        </div>
      )}

      {bee.status === 'queued' && (
        <div className="mt-2.5 text-[11px]" style={{ color: 'var(--dim)' }}>等待前序资源调度，即将开工…</div>
      )}

      {bee.reviewNote && (
        <div className="mt-2 text-[10.5px] leading-snug" style={{ color: 'var(--muted)' }} title={bee.reviewNote}>
          互评摘要：{bee.reviewNote.length > 80 ? bee.reviewNote.slice(0, 80) + '…' : bee.reviewNote}
        </div>
      )}

      {(bee.status === 'done' || bee.status === 'error') && (
        <div className="mt-2">
          <div className="flex items-center justify-between text-[10.5px] mb-1" style={{ color: 'var(--muted)' }}>
            <span>{bee.status === 'error' ? '异常信息' : '产出摘要'}</span>
            {typeof bee.durationMs === 'number' && (
              <span className="flex items-center gap-1 font-mono" style={{ color: 'var(--dim)' }}>
                <Clock size={10} />{(bee.durationMs / 1000).toFixed(1)}s
              </span>
            )}
          </div>
          {bee.output ? (
            <details className="text-xs">
              <summary className="cursor-pointer select-none text-[11px]" style={{ color: 'var(--accent)' }}>
                展开查看完整内容
              </summary>
              <div className="mt-1.5 space-y-2">
                {bee.draft && (
                  <div>
                    <div className="text-[10px] font-semibold mb-1" style={{ color: 'var(--dim)' }}>初稿</div>
                    <div
                      className="p-2 rounded-lg text-[11.5px] leading-relaxed overflow-y-auto"
                      style={{ background: 'var(--card)', color: 'var(--muted)', border: '1px solid var(--line)', maxHeight: 160, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
                    >
                      {bee.draft}
                    </div>
                  </div>
                )}
                {bee.draft && <div className="text-[10px] font-semibold" style={{ color: 'var(--accent)' }}>修订后</div>}
                <div
                  className="p-2 rounded-lg text-[11.5px] leading-relaxed overflow-y-auto"
                  style={{
                    background: 'var(--card)',
                    color: 'var(--text)',
                    border: '1px solid var(--line)',
                    maxHeight: 200,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                >
                  {bee.output}
                </div>
              </div>
            </details>
          ) : (
            <div className="text-[11px]" style={{ color: 'var(--dim)' }}>{bee.status === 'done' ? '（无文本产出）' : '执行失败'}</div>
          )}
        </div>
      )}
    </div>
  );
}
