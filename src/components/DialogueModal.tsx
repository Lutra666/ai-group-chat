import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Eye, Handshake, Loader2, MessagesSquare, Pause, Play, Sparkles, Square, Swords, X,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { useStore } from '../store';
import { apiFetch } from '../utils/http';
import { Avatar, SourceBadge } from './Avatar';
import { ConfirmDialog } from './Modal';

interface DialogueState {
  active: boolean;
  roomId?: string;
  channelId?: string;
  topic?: string;
  mode?: 'debate' | 'collab';
  memberIds?: string[];
  round?: number;
  maxRounds?: number;
  currentIndex?: number;
  currentMemberId?: string | null;
  paused?: boolean;
  turnsDone?: number;
}

const EXAMPLES = [
  'AI 会取代初级程序员吗？',
  '大学生创业先做产品还是先拉投资？',
  '本产品先做桌面端还是网页端？',
];

const ROUND_OPTIONS: { value: 1 | 2 | 3; label: string }[] = [
  { value: 1, label: '1 轮（快）' },
  { value: 2, label: '2 轮（推荐）' },
  { value: 3, label: '3 轮（深入）' },
];

export function DialogueModal({ onClose }: { onClose: () => void }) {
  const { activeRoomId, activeChannelId, members, toast, selectChannel, setView } = useStore();
  const [state, setState] = useState<DialogueState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'debate' | 'collab'>('debate');
  const [topic, setTopic] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [rounds, setRounds] = useState<1 | 2 | 3>(2);
  const [topicErr, setTopicErr] = useState('');
  const [memberErr, setMemberErr] = useState('');
  const [confirmStop, setConfirmStop] = useState(false);
  const preselectedRef = useRef(false);

  const bots = useMemo(
    () => members.filter((m) => m.roomId === activeRoomId && m.source !== 'human'),
    [members, activeRoomId],
  );

  const fetchState = useCallback(async (silent = true) => {
    if (!activeRoomId) { setLoading(false); return; }
    try {
      const res = await apiFetch(`/api/rooms/${activeRoomId}/dialogue`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok !== false && data.state) {
        setState(data.state as DialogueState);
      }
    } catch {
      // 网络抖动时静默重试，不打断弹窗操作
    } finally {
      if (!silent) setLoading(false);
      setLoading(false);
    }
  }, [activeRoomId]);

  useEffect(() => { fetchState(false); }, [fetchState]);

  useEffect(() => {
    if (!state?.active) return;
    const timer = setInterval(() => { fetchState(true); }, 1500);
    return () => clearInterval(timer);
  }, [state?.active, fetchState]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (preselectedRef.current || !bots.length) return;
    preselectedRef.current = true;
    setSelected(bots.slice(0, 2).map((b) => b.id));
  }, [bots]);

  const toggleMember = (id: string) => {
    if (selected.includes(id)) {
      setSelected(selected.filter((x) => x !== id));
      setMemberErr('');
    } else if (selected.length >= 4) {
      toast('最多选择 4 位参与智能体', 'error');
    } else {
      setSelected([...selected, id]);
      setMemberErr('');
    }
  };

  const doAction = async (action: 'stop' | 'pause' | 'resume') => {
    if (busy || !activeRoomId) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/rooms/${activeRoomId}/dialogue/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.state) setState(data.state as DialogueState);
      if (action === 'stop') toast('串聊已结束');
    } catch (e: any) {
      toast(e.message || '操作失败', 'error');
    }
    setBusy(false);
  };

  const startDialogue = async () => {
    if (!activeRoomId || busy) return;
    const tEmpty = !topic.trim();
    const badCount = selected.length < 2 || selected.length > 4;
    setTopicErr(tEmpty ? '请填写串聊议题' : '');
    setMemberErr(badCount ? '请选择 2~4 位参与智能体' : '');
    if (tEmpty || badCount) {
      toast(tEmpty ? '请填写串聊议题' : '请选择 2~4 位参与智能体', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch(`/api/rooms/${activeRoomId}/dialogue/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: topic.trim(),
          memberIds: selected,
          rounds,
          mode,
          channelId: activeChannelId || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`);
      toast('串聊已开始！成员发言将实时出现在群里');
      const targetChannel = data.state?.channelId || activeChannelId;
      if (targetChannel) selectChannel(targetChannel, 'group');
      setView('chat');
      onClose();
    } catch (e: any) {
      toast(e.message || '串聊启动失败', 'error');
      setBusy(false);
    }
  };

  const speaker = state?.currentMemberId ? members.find((m) => m.id === state.currentMemberId) : null;
  const totalTurns = Math.max(1, (state?.maxRounds || 1) * (state?.memberIds?.length || 1));
  const progress = state?.active
    ? Math.min(100, Math.max(4, Math.round(((state.turnsDone ?? 0) / totalTurns) * 100)))
    : 0;
  const accentColor = mode === 'debate' ? 'var(--accent)' : 'var(--accent2)';
  const accentSoft = mode === 'debate' ? 'var(--accent-soft)' : 'var(--accent2-soft)';
  const accentLine = mode === 'debate' ? 'var(--accent-line)' : 'var(--accent2-line)';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        className="modal-panel"
        style={{ maxWidth: 680 }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b flex items-center justify-between gap-3 flex-shrink-0" style={{ borderColor: 'var(--line)', background: 'linear-gradient(120deg, var(--accent-soft), transparent 70%)' }}>
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent-line)', color: 'var(--accent)' }}>
              <Swords size={18} />
            </div>
            <div className="min-w-0">
              <div className="font-semibold text-[16px] tracking-tight flex items-center gap-2" style={{ color: 'var(--text)' }}>
                双智能体串聊 · 辩论 / 共创
              </div>
              <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--muted)' }}>智能体彼此倾听、接力输出，发言实时流式出现在群聊</div>
            </div>
          </div>
          <button onClick={onClose} className="btn btn-ghost btn-sm" title="关闭 (Esc)"><X size={16} /></button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto min-h-0">
          {loading ? (
            <div className="py-14 flex items-center justify-center gap-2 text-xs" style={{ color: 'var(--muted)' }}>
              <Loader2 size={15} className="spin" /> 正在读取串聊状态…
            </div>
          ) : state?.active ? (
            <div className="space-y-5">
              <div className="card-elev p-5 space-y-4" style={{ background: 'var(--elev)', border: `1px solid ${accentLine}` }}>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className={`chip ${state.mode === 'collab' ? 'chip-cyan' : 'chip-lime'}`} style={{ fontSize: 11 }}>
                    {state.mode === 'collab' ? <Handshake size={11} /> : <Swords size={11} />}
                    {state.mode === 'collab' ? '协同共创' : '观点辩论'}
                  </span>
                  <span className={`chip ${state.paused ? 'chip-amber' : 'chip-lime'}`} style={{ fontSize: 11 }}>
                    <span className={`dot ${state.paused ? 'dot-busy' : 'dot-online'}`} />
                    {state.paused ? '已暂停' : '进行中'}
                  </span>
                </div>

                <div>
                  <div className="text-[11px] font-medium mb-1" style={{ color: 'var(--dim)' }}>当前议题</div>
                  <div className="font-semibold text-[15px] leading-relaxed" style={{ color: 'var(--text)' }}>{state.topic || '未命名议题'}</div>
                </div>

                <div className="flex items-center gap-3 p-3 rounded-xl surface" style={{ background: 'var(--card)' }}>
                  <Avatar member={speaker || null} name={speaker ? speaker.name : 'AI'} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px]" style={{ color: 'var(--muted)' }}>当前发言人</div>
                    <div className="font-semibold text-sm truncate" style={{ color: 'var(--text)' }}>
                      {speaker?.name || '准备中…'} {speaker?.roleTitle && <span className="font-normal text-xs ml-1.5" style={{ color: 'var(--dim)' }}>{speaker.roleTitle}</span>}
                    </div>
                  </div>
                  <div className="font-mono text-xs font-semibold px-2.5 py-1 rounded-lg" style={{ background: accentSoft, color: accentColor }}>
                    第 {state.round || 1} / {state.maxRounds || rounds} 轮
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1.5 font-mono" style={{ color: 'var(--muted)' }}>
                    <span>交锋进度 · 已完成 {state.turnsDone ?? 0} 次发言</span>
                    <span>{progress}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full overflow-hidden" style={{ background: 'var(--input-bg)', border: '1px solid var(--line)' }}>
                    <div style={{ width: `${progress}%`, height: '100%', background: accentColor, transition: 'width .4s ease', borderRadius: 99 }} />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1 flex-wrap">
                  <button onClick={() => doAction(state.paused ? 'resume' : 'pause')} disabled={busy} className="btn btn-sm">
                    {state.paused ? <Play size={12} /> : <Pause size={12} />} {state.paused ? '继续串聊' : '暂停'}
                  </button>
                  <button onClick={() => setConfirmStop(true)} disabled={busy} className="btn btn-sm btn-danger">
                    <Square size={11} /> 结束串聊
                  </button>
                </div>
              </div>

              <button onClick={onClose} className="btn btn-primary w-full">
                <Eye size={15} /> 回到群里实时围观发言
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Mode cards */}
              <div>
                <label className="label">选择交锋模式</label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setMode('debate')}
                    className="text-left p-3.5 rounded-xl transition-all cursor-pointer"
                    style={{
                      background: mode === 'debate' ? 'var(--accent-soft)' : 'var(--card)',
                      border: `1.5px solid ${mode === 'debate' ? 'var(--accent)' : 'var(--line)'}`,
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    <div className="flex items-center gap-2 font-semibold text-sm mb-1.5" style={{ color: mode === 'debate' ? 'var(--accent)' : 'var(--text)' }}>
                      <Swords size={16} /> 观点辩论
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>选 2-4 位智能体就同一议题正面交锋、互相反驳找漏洞</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('collab')}
                    className="text-left p-3.5 rounded-xl transition-all cursor-pointer"
                    style={{
                      background: mode === 'collab' ? 'var(--accent2-soft)' : 'var(--card)',
                      border: `1.5px solid ${mode === 'collab' ? 'var(--accent2)' : 'var(--line)'}`,
                      borderRadius: 'var(--radius)',
                    }}
                  >
                    <div className="flex items-center gap-2 font-semibold text-sm mb-1.5" style={{ color: mode === 'collab' ? 'var(--accent2)' : 'var(--text)' }}>
                      <Handshake size={16} /> 协同共创
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>智能体接力补全方案、把想法一层层做实</p>
                  </button>
                </div>
              </div>

              {/* Topic */}
              <div>
                <label className="label flex items-center justify-between">
                  <span>串聊议题</span>
                  <span className="text-[10.5px] font-normal" style={{ color: 'var(--dim)' }}>将围绕此议题依次发言</span>
                </label>
                <textarea
                  className="input resize-none"
                  rows={2}
                  placeholder="抛出一个值得争论或共创的问题…"
                  value={topic}
                  onChange={(e) => { setTopic(e.target.value); if (topicErr) setTopicErr(''); }}
                  style={topicErr ? { borderColor: 'var(--danger)' } : undefined}
                />
                {topicErr && <div style={{ color: 'var(--danger)', fontSize: 11.5, marginTop: 4 }}>{topicErr}</div>}
                <div className="flex items-center gap-1.5 flex-wrap mt-2">
                  <Sparkles size={11} className="flex-shrink-0" color="var(--dim)" />
                  {EXAMPLES.map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      onClick={() => setTopic(ex)}
                      className="chip"
                      style={{ cursor: 'pointer', fontSize: 10.5, padding: '3px 8px' }}
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              </div>

              {/* Members */}
              <div>
                <label className="label">选择参与智能体（2~4 位）</label>
                {bots.length ? (
                  <div className="grid grid-cols-2 gap-2.5">
                    {bots.map((m) => {
                      const order = selected.indexOf(m.id);
                      const on = order !== -1;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => toggleMember(m.id)}
                          className="relative flex items-center gap-2.5 p-2.5 text-left transition-all cursor-pointer"
                          style={{
                            background: on ? accentSoft : 'var(--card)',
                            border: `1.5px solid ${on ? accentColor : 'var(--line)'}`,
                            borderRadius: 'var(--radius-sm)',
                          }}
                        >
                          <Avatar member={m} size={34} />
                          <div className="min-w-0 flex-1 pr-4">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-semibold text-xs truncate" style={{ color: 'var(--text)' }}>{m.name}</span>
                              <SourceBadge source={m.source} short />
                            </div>
                            <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--muted)' }}>{m.roleTitle || '智能体'}</div>
                          </div>
                          {on && (
                            <span
                              className="absolute font-mono font-bold text-[10px] flex items-center justify-center rounded-full"
                              style={{ top: -7, right: -5, width: 20, height: 20, background: accentColor, color: 'var(--on-accent)', boxShadow: '0 0 0 2px var(--card)' }}
                            >
                              {order + 1}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="surface p-4 text-center text-xs" style={{ color: 'var(--muted)' }}>当前房间暂无智能体成员，请先邀请或创建智能体</div>
                )}
                <div className="text-[11px] mt-2 flex items-center justify-between flex-wrap gap-1" style={{ color: 'var(--muted)' }}>
                  <span>发言顺序：选中的先后顺序（当前已选 {selected.length} 位）</span>
                  <span style={{ color: selected.length >= 2 && selected.length <= 4 ? accentColor : 'var(--warn)' }}>需 2~4 位</span>
                </div>
                {memberErr && <div style={{ color: 'var(--danger)', fontSize: 11.5, marginTop: 4 }}>{memberErr}</div>}
              </div>

              {/* Rounds */}
              <div>
                <label className="label">交锋轮数</label>
                <div className="grid grid-cols-3 gap-2">
                  {ROUND_OPTIONS.map((r) => {
                    const on = rounds === r.value;
                    return (
                      <button
                        key={r.value}
                        type="button"
                        onClick={() => setRounds(r.value)}
                        className="py-2 px-2 text-xs font-medium rounded-lg transition-all cursor-pointer"
                        style={{
                          background: on ? accentSoft : 'var(--input-bg)',
                          color: on ? accentColor : 'var(--text)',
                          border: `1px solid ${on ? accentColor : 'var(--line)'}`,
                          fontWeight: on ? 700 : 500,
                        }}
                      >
                        {r.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] mt-1.5" style={{ color: 'var(--dim)' }}>1 轮 = 每位成员依次发言一次，N 轮即每人发言 N 次</p>
              </div>

              <div className="pt-2 flex items-center justify-between gap-3 border-t" style={{ borderColor: 'var(--line)' }}>
                <div className="text-[11px] flex items-center gap-1.5" style={{ color: 'var(--dim)' }}>
                  <MessagesSquare size={12} /> 发言将实时推送到群聊消息流
                </div>
                <button
                  type="button"
                  onClick={startDialogue}
                  disabled={busy}
                  className="btn btn-primary"
                >
                  {busy ? <Loader2 size={14} className="spin" /> : mode === 'debate' ? <Swords size={14} /> : <Handshake size={14} />}
                  {busy ? '处理中…' : mode === 'debate' ? '开始辩论' : '开始共创'}
                </button>
              </div>
            </div>
          )}
        </div>
        {confirmStop && (
          <ConfirmDialog
            title="结束串聊"
            message="确定结束当前进行中的多智能体对话吗？"
            confirmText="结束串聊"
            danger
            loading={busy}
            onCancel={() => setConfirmStop(false)}
            onConfirm={async () => { await doAction('stop'); setConfirmStop(false); }}
          />
        )}
      </motion.div>
    </div>
  );
}
