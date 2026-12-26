import React, { useEffect, useRef, useState } from 'react';
import {
  Archive, BookMarked, Check, Crosshair, Hexagon, Keyboard, MessagesSquare, MoreHorizontal, Plus, Radio, RefreshCw, Search, Swords,
} from 'lucide-react';
import { useStore } from '../store';
import { api } from '../api';
import { RoomSwitcher } from './RoomSwitcher';
import { Wrench } from 'lucide-react';
import { THEMES, applyTheme, getInitialTheme } from '../theme';
import type { ThemeId } from '../theme';

export function Topbar({ onOpenWizard, onOpenSwarm }: { onOpenWizard: (tab: string) => void; onOpenSwarm: () => void }) {
  const { activeRoom, toast } = useStore();
  const [switching, setSwitching] = useState(false);
  const [theme, setTheme] = useState<ThemeId>(getInitialTheme());
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); setMenuOpen(false); }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [menuOpen]);

  const pickTheme = (id: ThemeId) => {
    setTheme(id);
    applyTheme(id);
    const t = THEMES.find((x) => x.id === id);
    if (t) toast(`已切换主题：${t.name}`);
  };

  const emitOpen = (name: string) => {
    setMenuOpen(false);
    window.dispatchEvent(new CustomEvent(name));
  };

  const canCheckDesktopUpdate = typeof window !== 'undefined' && typeof (window as any).nexusDesktop?.checkForUpdates === 'function';
  const checkDesktopUpdate = () => {
    setMenuOpen(false);
    try { (window as any).nexusDesktop.checkForUpdates(); } catch {}
  };

  const switchMode = async (mode: 'focus' | 'roundtable') => {
    if (!activeRoom || activeRoom.mode === mode || switching) return;
    setSwitching(true);
    try {
      await api.updateRoom(activeRoom.id, { mode });
      toast(mode === 'focus' ? '已切换至「精准协作」：@成员名 或指派任务即可触发' : '已切换至「圆桌讨论」：在频道内设置议题开始多智能体轮转');
    } catch (e: any) { toast(e.message, 'error'); }
    setSwitching(false);
  };

  const menuItemStyle: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 8, width: '100%', height: 32, padding: '0 12px',
    borderRadius: 'var(--radius-sm)', fontSize: 13, color: 'var(--text)', background: 'transparent', border: 0, cursor: 'pointer', textAlign: 'left',
  };

  return (
    <header className="glass topbar-bar flex items-center justify-between px-4 gap-3" style={{ height: 56, borderRadius: 0, borderLeft: 0, borderRight: 0, borderTop: 0, flexShrink: 0 }}>
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div className="flex items-center gap-2.5 flex-shrink-0">
          <div style={{
            width: 30, height: 30, borderRadius: 'var(--radius-sm)', background: 'var(--accent)',
            color: 'var(--on-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
              <path d="M6 18V6l12 12V6" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <span className="font-display font-bold" style={{ fontSize: 16, letterSpacing: '0.04em' }}>NEXUS</span>
        </div>
        <div className="w-px h-4 flex-shrink-0" style={{ background: 'var(--line-strong)' }} />
        <div className="min-w-0 flex-shrink-0 max-w-[220px]"><RoomSwitcher /></div>

        <div className="flex items-center p-0.5 rounded-lg flex-shrink-0 ml-2" style={{ background: 'var(--input-bg)', border: '1px solid var(--line)' }}>
          <button
            onClick={() => switchMode('focus')}
            style={{
              whiteSpace: 'nowrap', height: 26, borderRadius: 'calc(var(--radius-sm) - 2px)',
              ...(activeRoom?.mode === 'focus' ? { background: 'var(--card)', color: 'var(--accent)' } : { color: 'var(--muted)', background: 'transparent' }),
            }}
            className="flex items-center gap-1.5 px-2.5 text-xs font-medium transition-colors"
          >
            <Crosshair size={13} /> 精准协作
          </button>
          <button
            onClick={() => switchMode('roundtable')}
            style={{
              whiteSpace: 'nowrap', height: 26, borderRadius: 'calc(var(--radius-sm) - 2px)',
              ...(activeRoom?.mode === 'roundtable' ? { background: 'var(--card)', color: 'var(--accent)' } : { color: 'var(--muted)', background: 'transparent' }),
            }}
            className="flex items-center gap-1.5 px-2.5 text-xs font-medium transition-colors"
          >
            <MessagesSquare size={13} /> 圆桌讨论
          </button>
        </div>
      </div>

      <div className="flex items-center gap-1.5 flex-shrink-0">
        <button onClick={() => emitOpen('nexus:open-search')} className="btn btn-ghost" style={{ width: 32, padding: 0 }} title="搜索消息（Ctrl+K）" aria-label="搜索消息">
          <Search size={16} />
        </button>
        <button onClick={() => emitOpen('nexus:open-dialogue')} className="btn btn-ghost" style={{ width: 32, padding: 0 }} title="多智能体对话" aria-label="多智能体对话">
          <Swords size={16} />
        </button>
        <button onClick={() => onOpenWizard('local')} className="btn btn-primary" style={{ height: 32 }}>
          <Plus size={14} /> 接入智能体
        </button>

        <div className="relative" ref={menuRef}>
          <button onClick={() => setMenuOpen((v) => !v)} className="btn btn-ghost" style={{ width: 32, padding: 0 }} title="更多选项" aria-label="更多选项" aria-expanded={menuOpen}>
            <MoreHorizontal size={17} />
          </button>
          {menuOpen && (
            <div
              className="card-elev absolute right-0 top-full mt-1.5 p-1.5 rounded-xl"
              style={{ width: 240, zIndex: 50, boxShadow: 'var(--shadow-lg)', background: 'var(--elev)' }}
            >
              <button style={menuItemStyle} className="hover:bg-[var(--card-hover)]" onClick={() => { setMenuOpen(false); onOpenSwarm(); }}>
                <Hexagon size={14} style={{ color: 'var(--muted)' }} /> 并行任务（蜂群）
              </button>
              <button style={menuItemStyle} className="hover:bg-[var(--card-hover)]" onClick={() => { setMenuOpen(false); onOpenWizard('remote'); }}>
                <Radio size={14} style={{ color: 'var(--muted)' }} /> 邀请与下载
              </button>
              <button style={menuItemStyle} className="hover:bg-[var(--card-hover)]" onClick={() => emitOpen('nexus:open-memory')}>
                <BookMarked size={14} style={{ color: 'var(--muted)' }} /> 群公告与记忆
              </button>
              <button style={menuItemStyle} className="hover:bg-[var(--card-hover)]" onClick={() => emitOpen('nexus:open-backup')}>
                <Archive size={14} style={{ color: 'var(--muted)' }} /> 备份与恢复
              </button>
              <button style={menuItemStyle} className="hover:bg-[var(--card-hover)]" onClick={() => emitOpen('nexus:open-shortcuts')}>
                <Keyboard size={14} style={{ color: 'var(--muted)' }} /> 快捷键说明
              </button>
              <button style={menuItemStyle} className="hover:bg-[var(--card-hover)]" onClick={() => emitOpen('nexus:open-tools')}>
                <Wrench size={14} style={{ color: 'var(--muted)' }} /> 工具调用设置
              </button>
              {canCheckDesktopUpdate && (
                <button style={menuItemStyle} className="hover:bg-[var(--card-hover)]" onClick={checkDesktopUpdate}>
                  <RefreshCw size={14} style={{ color: 'var(--muted)' }} /> 检查桌面端更新
                </button>
              )}

              <div className="my-1.5 border-t" style={{ borderColor: 'var(--line)' }} />
              <div className="px-3 pt-1 pb-1.5 text-[11px]" style={{ color: 'var(--dim)' }}>外观主题</div>
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  style={{ ...menuItemStyle, color: theme === t.id ? 'var(--text)' : 'var(--muted)', fontWeight: theme === t.id ? 500 : 400 }}
                  className="hover:bg-[var(--card-hover)]"
                  onClick={() => pickTheme(t.id)}
                >
                  <span className="rounded-full flex-shrink-0" style={{ width: 14, height: 14, background: t.swatch, border: '1px solid var(--line-strong)' }} />
                  <span className="flex-1">{t.name}</span>
                  {theme === t.id && <Check size={14} style={{ color: 'var(--accent)' }} />}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
