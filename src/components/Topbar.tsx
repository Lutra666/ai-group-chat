import React, { useState } from 'react';
import { Archive, BookMarked, Check, Crosshair, Hexagon, MessagesSquare, Plus, Radio, Search, Wifi, WifiOff } from 'lucide-react';
import { useStore } from '../store';
import { api } from '../api';
import { THEMES, applyTheme, getInitialTheme } from '../theme';
import type { ThemeId } from '../theme';

export function Topbar({ onOpenWizard, onOpenSwarm }: { onOpenWizard: (tab: string) => void; onOpenSwarm: () => void }) {
  const { activeRoom, connected, network, toast } = useStore();
  const [copied, setCopied] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  const [theme, setTheme] = useState<ThemeId>(getInitialTheme());
  const currentTheme = THEMES.find((t) => t.id === theme) || THEMES[0];

  const pickTheme = (id: ThemeId) => {
    setTheme(id);
    applyTheme(id);
    const t = THEMES.find((x) => x.id === id);
    if (t) toast(`已切换主题：${t.name}`);
  };

  const copy = (text: string, tag: string) => {
    navigator.clipboard?.writeText(text);
    setCopied(tag);
    setTimeout(() => setCopied(null), 1600);
    toast(`已复制：${text}`);
  };

  const emitOpen = (name: string) => window.dispatchEvent(new CustomEvent(name));

  const switchMode = async (mode: 'focus' | 'roundtable') => {
    if (!activeRoom || activeRoom.mode === mode || switching) return;
    setSwitching(true);
    try {
      await api.updateRoom(activeRoom.id, { mode });
      toast(mode === 'focus' ? '已切换至「精准协作」：@成员名 或指派任务即可触发' : '已切换至「圆桌讨论」：在频道内设置议题开始多智能体轮转');
    } catch (e: any) { toast(e.message, 'error'); }
    setSwitching(false);
  };

  return (
    <header className="glass topbar-bar flex items-center justify-between px-5 gap-3" style={{ height: 66, borderRadius: 0, borderLeft: 0, borderRight: 0, borderTop: 0, flexShrink: 0 }}>
      <div className="flex items-center gap-3 min-w-0" style={{ width: 248, flexShrink: 0 }}>
        <div style={{
          width: 38, height: 38, borderRadius: 'var(--radius-sm)', background: 'var(--accent-soft)',
          border: '1px solid var(--accent-line)', color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path d="M6 18V6l12 12V6" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="6" cy="6" r="2.2" fill="currentColor" /><circle cx="18" cy="18" r="2.2" fill="currentColor" />
          </svg>
        </div>
        <div className="leading-tight">
          <div className="flex items-baseline gap-2">
            <span className="font-display text-xl font-bold tracking-wider">NEXUS</span>
            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded font-semibold" style={{ color: 'var(--accent)', background: 'var(--accent-soft)' }}>蜂群</span>
          </div>
          <div className="text-[11px]" style={{ color: 'var(--dim)' }}>AI 群智中枢 · 多体协作网络</div>
        </div>
      </div>

      <div className="flex items-center gap-4 flex-1 min-w-0 justify-center">
        <div className="hidden xl:block min-w-0 mr-1">
          <div className="font-semibold text-sm truncate">{activeRoom?.name || '加载中…'}</div>
          <div className="text-[11px] truncate max-w-[230px]" style={{ color: 'var(--dim)' }}>{activeRoom?.topic}</div>
        </div>
        <div className="flex items-center p-1 rounded-xl" style={{ background: 'var(--input-bg)', border: '1px solid var(--line)' }}>
          <button
            onClick={() => switchMode('focus')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all"
            style={activeRoom?.mode === 'focus' ? { background: 'var(--card)', color: 'var(--accent)', boxShadow: 'var(--shadow)' } : { color: 'var(--muted)', background: 'transparent' }}
          >
            <Crosshair size={13} /> 精准协作
          </button>
          <button
            onClick={() => switchMode('roundtable')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all"
            style={activeRoom?.mode === 'roundtable' ? { background: 'var(--card)', color: 'var(--accent)', boxShadow: 'var(--shadow)' } : { color: 'var(--muted)', background: 'transparent' }}
          >
            <MessagesSquare size={13} /> 圆桌讨论
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2.5 flex-shrink-0">
        {/* Theme switcher */}
        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-full" style={{ background: 'var(--input-bg)', border: '1px solid var(--line)' }} title="点击色球切换主题">
          {THEMES.map((t) => (
            <button
              key={t.id}
              onClick={() => pickTheme(t.id)}
              className={`theme-swatch ${theme === t.id ? 'active' : ''}`}
              style={{ background: t.swatch }}
              title={`${t.name} — ${t.desc}`}
              aria-label={`切换主题 ${t.name}`}
            />
          ))}
          <span className="hidden 2xl:inline text-[11px] font-medium pl-1 pr-0.5" style={{ color: 'var(--muted)' }}>{currentTheme.name}</span>
        </div>

        <div className="hidden xl:flex items-center gap-1.5 text-[10.5px] px-2 py-1.5 rounded-lg font-mono" style={{ color: connected ? 'var(--accent2)' : 'var(--danger)', background: 'var(--card)', border: '1px solid var(--line)' }} title="实时 WebSocket 链路状态">
          {connected ? <Wifi size={12} /> : <WifiOff size={12} />}
          <span>{connected ? 'LIVE' : '重连'}</span>
        </div>

        <div className="flex items-center gap-1">
          <button onClick={() => emitOpen('nexus:open-search')} className="btn btn-ghost btn-sm" title="全局搜索消息（Ctrl+K）" style={{ padding: '6px 8px' }}><Search size={15} /></button>
          <button onClick={() => emitOpen('nexus:open-memory')} className="btn btn-ghost btn-sm" title="群公告与共享记忆" style={{ padding: '6px 8px' }}><BookMarked size={15} /></button>
          <button onClick={() => emitOpen('nexus:open-backup')} className="btn btn-ghost btn-sm hidden xl:inline-flex" title="备份与恢复 / 版本信息" style={{ padding: '6px 8px' }}><Archive size={15} /></button>
        </div>
        <button onClick={onOpenSwarm} className="btn" style={{ borderColor: 'var(--accent2-line)', background: 'var(--accent2-soft)', color: 'var(--accent2)', fontWeight: 700 }} title="释放多只智能体并行作战">
          <Hexagon size={14} /> 蜂群
        </button>
        <button onClick={() => onOpenWizard('remote')} className="btn hidden md:inline-flex">
          <Radio size={13} /> 邀请 / 下载
        </button>
        <button onClick={() => onOpenWizard('local')} className="btn btn-primary">
          <Plus size={14} /> 接入智能体
        </button>
      </div>
    </header>
  );
}
