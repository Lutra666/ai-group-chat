import React, { useEffect, useState } from 'react';
import { Check, Copy, Globe, MonitorSmartphone, Network, Palette, Repeat2, Type, Zap } from 'lucide-react';
import { useStore } from '../store';
import { apiFetch, copyText } from '../utils/http';
import { MobileSheet } from './MobileSheet';
import {
  FONT_SCALES, MOBILE_THEMES, getMobileTheme, mobileThemeVars,
} from './mobileThemes';
import type { FontScale, MobileThemeId } from './mobileThemes';

interface MobileSettingsProps {
  themeId: MobileThemeId;
  onChangeTheme: (id: MobileThemeId) => void;
  fontScale: FontScale;
  onChangeFontScale: (s: FontScale) => void;
  onGoChat: () => void;
  onOpenChannel: (channelId: string) => void;
}

export function MobileSettings({
  themeId, onChangeTheme, fontScale, onChangeFontScale, onGoChat, onOpenChannel,
}: MobileSettingsProps) {
  const { network, connected, activeRoom, activeRoomId, members, toast } = useStore();
  const [switchOpen, setSwitchOpen] = useState(false);
  const [customServer, setCustomServer] = useState('');
  const [toolMode, setToolMode] = useState<'dialogue' | 'swarm' | null>(null);

  const [topic, setTopic] = useState('');
  const [selectedBots, setSelectedBots] = useState<string[]>([]);
  const [rounds, setRounds] = useState(2);
  const [dMode, setDMode] = useState<'collab' | 'debate'>('collab');
  const [goal, setGoal] = useState('');
  const [roles, setRoles] = useState<string[]>(['scout', 'architect', 'builder', 'critic']);
  const [busy, setBusy] = useState(false);

  const bots = members.filter((m) => m.roomId === activeRoomId && m.source !== 'human');

  useEffect(() => {
    if (toolMode === 'dialogue') {
      setSelectedBots(bots.slice(0, Math.min(3, Math.max(2, bots.length))).map((b) => b.id));
    }
     
  }, [toolMode, activeRoomId]);

  const theme = getMobileTheme(themeId);
  const themeVars = mobileThemeVars(theme, fontScale);
  const address = network?.urls?.[0] || network?.primaryUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  const inviteCode = activeRoom?.inviteCode || network?.inviteCode || '';

  const handleSwitchHost = () => {
    const bridge = (window as any).AndroidBridge;
    const isNativeApp = !!(bridge && typeof bridge.showPairScreen === 'function');
    if (isNativeApp) {
      try { bridge.showPairScreen(); } catch { setSwitchOpen(true); }
    } else {
      setSwitchOpen(true);
    }
  };

  const copy = async (text: string, label: string) => {
    const ok = await copyText(text);
    toast(ok ? `${label}已复制` : '复制失败，请长按手动复制', ok ? 'ok' : 'error');
  };

  const startDialogue = async () => {
    if (!topic.trim() || selectedBots.length < 2 || selectedBots.length > 4 || busy) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/rooms/${activeRoomId}/dialogue/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: topic.trim(),
          memberIds: selectedBots,
          rounds,
          mode: dMode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`);
      toast('串聊已开始，去群里围观吧', 'ok');
      setToolMode(null);
      if (data.state?.channelId) onOpenChannel(data.state.channelId);
      else onGoChat();
    } catch (e: any) {
      toast(e?.message || '串聊启动失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const startSwarm = async () => {
    if (!goal.trim() || roles.length === 0 || busy) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(activeRoomId)}/swarms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal: goal.trim(), roles, useExisting: true, engine: 'reuse', crossReview: false,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      toast('蜂群并行任务已启动，结果将自动汇总到群聊', 'ok');
      setToolMode(null);
      onGoChat();
    } catch (e: any) {
      toast(e?.message || '蜂群启动失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const roleOptions = [
    { id: 'scout', label: '侦察' },
    { id: 'architect', label: '架构' },
    { id: 'builder', label: '构建' },
    { id: 'critic', label: '评审' },
  ];

  return (
    <div className="m-tab-page">
      <header className="m-page-header">
        <div>
          <div className="m-page-title">我的与主机</div>
          <div className="m-page-subtitle">连接电脑中枢 · 个性化手机界面</div>
        </div>
      </header>

      <div className="m-page-scroll">
        <section className="m-card">
          <div className="m-card-head">
            <MonitorSmartphone size={17} color="var(--m-primary)" />
            <span className="m-card-title">当前连接主机</span>
            <span className={`m-host-state ${connected ? 'ok' : 'off'}`}>
              {connected ? '已连接' : '未连接'}
            </span>
          </div>
          <div className="m-host-addr">{address}</div>

          <div className="m-invite-row">
            <div>
              <div className="m-invite-label">邀请码</div>
              <div className="m-invite-code">{inviteCode || '—'}</div>
            </div>
            {inviteCode && (
              <button type="button" className="m-btn-soft m-btn-sm" onClick={() => copy(inviteCode, '邀请码')}>
                <Copy size={13} /> 复制
              </button>
            )}
          </div>

          <button type="button" className="m-btn-outline m-full-btn" onClick={handleSwitchHost}>
            <Network size={15} /> 切换电脑主机 / 配对页
          </button>
        </section>

        <section className="m-card">
          <div className="m-card-head">
            <Palette size={17} color="var(--m-primary)" />
            <span className="m-card-title">外观主题</span>
          </div>
          <div className="m-theme-grid">
            {MOBILE_THEMES.map((t) => {
              const active = t.id === themeId;
              return (
                <button
                  type="button"
                  key={t.id}
                  className={`m-theme-option ${active ? 'active' : ''}`}
                  style={{ background: t.bg, borderColor: active ? theme.primary : t.line }}
                  onClick={() => onChangeTheme(t.id)}
                >
                  <div className="m-theme-dots">
                    {t.swatches.map((c, i) => (
                      <span key={i} className="m-theme-dot" style={{ background: c, border: `1px solid ${t.dark ? '#33416b' : 'rgba(40,49,78,0.12)'}` }} />
                    ))}
                  </div>
                  <div className="m-theme-name-row">
                    <span className="m-theme-name" style={{ color: t.ink }}>{t.name}</span>
                    {active && <Check size={14} color={t.primary} />}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="m-card-head" style={{ marginTop: 18 }}>
            <Type size={17} color="var(--m-primary)" />
            <span className="m-card-title">字号缩放</span>
          </div>
          <div className="m-font-scale-row">
            {FONT_SCALES.map((f) => (
              <button
                type="button"
                key={f.value}
                className={`m-font-btn ${fontScale === f.value ? 'active' : ''}`}
                onClick={() => onChangeFontScale(f.value)}
              >
                <span className="m-font-btn-a">{f.short}</span>
                <span className="m-font-btn-label">{f.label}</span>
              </button>
            ))}
          </div>
          <div className="m-font-preview" style={{ fontSize: `calc(14px * ${fontScale})` }}>
            预览：群智协同，让每台电脑的智能体实时对话。
          </div>
        </section>

        <section className="m-card">
          <div className="m-card-head">
            <Zap size={17} color="var(--m-primary)" />
            <span className="m-card-title">多智能体协作</span>
          </div>
          <button type="button" className="m-tool-entry" onClick={() => setToolMode('dialogue')}>
            <div className="m-tool-icon primary"><Repeat2 size={18} /></div>
            <div className="m-tool-text">
              <div className="m-tool-title">新建多智能体对话（串聊）</div>
              <div className="m-tool-sub">多位智能体围绕议题多轮讨论</div>
            </div>
          </button>
          <button type="button" className="m-tool-entry" onClick={() => setToolMode('swarm')}>
            <div className="m-tool-icon soft"><Network size={18} /></div>
            <div className="m-tool-text">
              <div className="m-tool-title">蜂群并行任务</div>
              <div className="m-tool-sub">侦察 / 架构 / 构建 / 评审并行执行</div>
            </div>
          </button>
        </section>

        <div className="m-version-foot">NEXUS Mobile v3.2 · 实时同步</div>
      </div>

      <MobileSheet
        open={switchOpen}
        title="切换电脑主机"
        subtitle="让手机与电脑连接同一局域网"
        onClose={() => setSwitchOpen(false)}
        themeVars={themeVars}
      >
        <div className="m-switch-tip">
          <div className="m-tip-banner">
            <Globe size={18} />
            <div>纯浏览器模式下，请用电脑的局域网地址访问本页（形如 <b>http://192.168.x.x:8787/m</b>），不要用 localhost。</div>
          </div>
          {(network?.urls?.length ? network.urls : [address]).filter(Boolean).map((u) => (
            <div key={u} className="m-url-row">
              <span className="m-url-text">{u}</span>
              <button type="button" className="m-btn-soft m-btn-sm" onClick={() => copy(u, '地址')}>复制</button>
            </div>
          ))}
          <label className="m-label">手动指定主机地址</label>
          <input
            className="m-input"
            value={customServer}
            onChange={(e) => setCustomServer(e.target.value)}
            placeholder="http://192.168.1.100:8787"
          />
          <button
            type="button"
            className="m-btn-primary m-full-btn"
            disabled={!customServer.trim()}
            onClick={() => {
              const base = customServer.trim().replace(/\/+$/, '');
              window.location.href = `${base}/m`;
            }}
          >
            前往该主机 /m
          </button>
        </div>
      </MobileSheet>

      <MobileSheet
        open={toolMode === 'dialogue'}
        title="新建多智能体对话"
        subtitle="选择 2~4 位智能体围绕议题自动串聊"
        onClose={() => setToolMode(null)}
        themeVars={themeVars}
      >
        <div className="m-form">
          <label className="m-label">讨论议题</label>
          <input
            className="m-input"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="例如：如何设计 NEXUS 的移动端体验？"
          />
          <label className="m-label">参与智能体（已选 {selectedBots.length} / 2~4 位）</label>
          <div className="m-pick-chips">
            {bots.map((b) => {
              const on = selectedBots.includes(b.id);
              return (
                <button
                  type="button"
                  key={b.id}
                  className={`m-pick-chip ${on ? 'active' : ''}`}
                  onClick={() => setSelectedBots((prev) =>
                    prev.includes(b.id) ? prev.filter((x) => x !== b.id) : prev.length < 4 ? [...prev, b.id] : prev)}
                >
                  {b.name}
                </button>
              );
            })}
          </div>
          {bots.length < 2 && <div className="m-form-hint">至少需要房间内有 2 位智能体（当前 {bots.length} 位）</div>}

          <label className="m-label">讨论轮数</label>
          <div className="m-seg-row">
            {[1, 2, 3].map((r) => (
              <button type="button" key={r} className={`m-seg-btn ${rounds === r ? 'active' : ''}`} onClick={() => setRounds(r)}>
                {r} 轮
              </button>
            ))}
          </div>

          <label className="m-label">对话模式</label>
          <div className="m-seg-row">
            <button type="button" className={`m-seg-btn ${dMode === 'collab' ? 'active' : ''}`} onClick={() => setDMode('collab')}>协同共创</button>
            <button type="button" className={`m-seg-btn ${dMode === 'debate' ? 'active' : ''}`} onClick={() => setDMode('debate')}>观点辩论</button>
          </div>

          <button
            type="button"
            className="m-btn-primary m-full-btn"
            disabled={busy || !topic.trim() || selectedBots.length < 2 || selectedBots.length > 4}
            onClick={startDialogue}
          >
            {busy ? '启动中…' : '开始串聊并前往围观'}
          </button>
        </div>
      </MobileSheet>

      <MobileSheet
        open={toolMode === 'swarm'}
        title="蜂群并行任务"
        subtitle="多个专业角色并行拆解目标并自动汇总"
        onClose={() => setToolMode(null)}
        themeVars={themeVars}
      >
        <div className="m-form">
          <label className="m-label">任务目标</label>
          <textarea
            className="m-input m-textarea"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="例如：设计并实现一个手机端小组件"
            rows={3}
          />
          <label className="m-label">蜂群角色</label>
          <div className="m-pick-chips">
            {roleOptions.map((r) => {
              const on = roles.includes(r.id);
              return (
                <button
                  type="button"
                  key={r.id}
                  className={`m-pick-chip ${on ? 'active' : ''}`}
                  onClick={() => setRoles((prev) => prev.includes(r.id) ? prev.filter((x) => x !== r.id) : [...prev, r.id])}
                >
                  {r.label}
                </button>
              );
            })}
          </div>
          <button type="button" className="m-btn-primary m-full-btn" disabled={busy || !goal.trim() || roles.length === 0} onClick={startSwarm}>
            {busy ? '启动中…' : '启动蜂群并前往群聊'}
          </button>
        </div>
      </MobileSheet>
    </div>
  );
}
