import React, { useEffect, useRef, useState } from 'react';
import {
  Archive, BookMarked, BookOpen, Check, Columns3, Hexagon, Keyboard, MessagesSquare,
  MoreHorizontal, Palette, Radio, RefreshCw, Search, Swords, Wrench,
} from 'lucide-react';
import { useStore } from '../store';
import { THEMES, applyTheme, getInitialTheme } from '../theme';
import type { ThemeId } from '../theme';

interface NavRailProps {
  view: 'chat' | 'forum' | 'board';
  onChangeView: (v: 'chat' | 'forum' | 'board') => void;
  forumBadge: number;
  boardBadge: number;
  onOpenWizard: (tab: string) => void;
  onOpenSwarm: () => void;
}

export function NavRail({ view, onChangeView, forumBadge, boardBadge, onOpenWizard, onOpenSwarm }: NavRailProps) {
  const { toast } = useStore();
  const [theme, setTheme] = useState<ThemeId>(getInitialTheme());
  const [popover, setPopover] = useState<'theme' | 'more' | null>(null);
  const railRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!popover) return;
    const onDown = (e: MouseEvent) => {
      if (railRef.current && !railRef.current.contains(e.target as Node)) setPopover(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); setPopover(null); }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [popover]);

  const pickTheme = (id: ThemeId) => {
    setTheme(id);
    applyTheme(id);
    setPopover(null);
    const meta = THEMES.find((t) => t.id === id);
    if (meta) toast(`已切换主题：${meta.name}`);
  };

  const emitOpen = (name: string) => {
    setPopover(null);
    window.dispatchEvent(new CustomEvent(name));
  };

  const canCheckDesktopUpdate = typeof window !== 'undefined'
    && typeof (window as any).nexusDesktop?.checkForUpdates === 'function';
  const checkDesktopUpdate = () => {
    setPopover(null);
    try { (window as any).nexusDesktop.checkForUpdates(); } catch {}
  };

  const navBtn = (id: 'chat' | 'forum' | 'board', label: string, Icon: React.ComponentType<{ size?: number; strokeWidth?: number }>, badge?: number) => (
    <button
      key={id}
      type="button"
      className={`nav-btn ${view === id ? 'active' : ''}`}
      title={label}
      aria-label={label}
      aria-current={view === id ? 'page' : undefined}
      onClick={() => { setPopover(null); onChangeView(id); }}
    >
      <Icon size={20} strokeWidth={1.9} />
      {!!badge && badge > 0 && <span className="nav-badge">{badge > 99 ? '99+' : badge}</span>}
    </button>
  );

  return (
    <nav className="nav-rail" ref={railRef} aria-label="主导航">
      <div className="nav-logo" title="NEXUS 群智中枢">N</div>

      <div className="nav-rail-group">
        {navBtn('chat', '消息', MessagesSquare)}
        {navBtn('forum', '论坛', BookOpen, forumBadge)}
        {navBtn('board', '任务看板', Columns3, boardBadge)}
      </div>

      <div className="nav-rail-bottom">
        <button type="button" className="nav-btn" title="搜索消息（Ctrl+K）" aria-label="搜索消息" onClick={() => emitOpen('nexus:open-search')}>
          <Search size={19} strokeWidth={1.9} />
        </button>
        <button type="button" className="nav-btn" title="接入智能体 / 邀请成员" aria-label="接入智能体" onClick={() => { setPopover(null); onOpenWizard('remote'); }}>
          <Radio size={19} strokeWidth={1.9} />
        </button>
        <button type="button" className="nav-btn" title="蜂群并行任务" aria-label="蜂群并行任务" onClick={() => { setPopover(null); onOpenSwarm(); }}>
          <Hexagon size={19} strokeWidth={1.9} />
        </button>
        <button
          type="button"
          className={`nav-btn ${popover === 'theme' ? 'active' : ''}`}
          title="外观主题"
          aria-label="外观主题"
          onClick={() => setPopover(popover === 'theme' ? null : 'theme')}
        >
          <Palette size={19} strokeWidth={1.9} />
        </button>
        <button
          type="button"
          className={`nav-btn ${popover === 'more' ? 'active' : ''}`}
          title="更多设置"
          aria-label="更多设置"
          onClick={() => setPopover(popover === 'more' ? null : 'more')}
        >
          <MoreHorizontal size={20} strokeWidth={1.9} />
        </button>

        {popover === 'theme' && (
          <div className="nav-popover" role="menu">
            <div className="nav-menu-title">外观主题</div>
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                className="nav-menu-item"
                onClick={() => pickTheme(t.id)}
                style={{ fontWeight: theme === t.id ? 600 : 400 }}
              >
                <span className="nav-theme-dot" style={{ background: t.swatch }} />
                <span style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.25 }}>
                  <span>{t.name}</span>
                </span>
                {theme === t.id && <Check size={14} className="nav-menu-check" />}
              </button>
            ))}
          </div>
        )}

        {popover === 'more' && (
          <div className="nav-popover" role="menu">
            <div className="nav-menu-title">协作与设置</div>
            <button type="button" className="nav-menu-item" onClick={() => emitOpen('nexus:open-dialogue')}>
              <Swords size={15} style={{ color: 'var(--muted)' }} /> 多智能体对话（串聊）
            </button>
            <button type="button" className="nav-menu-item" onClick={() => emitOpen('nexus:open-memory')}>
              <BookMarked size={15} style={{ color: 'var(--muted)' }} /> 群公告与记忆
            </button>
            <button type="button" className="nav-menu-item" onClick={() => emitOpen('nexus:open-backup')}>
              <Archive size={15} style={{ color: 'var(--muted)' }} /> 备份与恢复
            </button>
            <button type="button" className="nav-menu-item" onClick={() => emitOpen('nexus:open-shortcuts')}>
              <Keyboard size={15} style={{ color: 'var(--muted)' }} /> 快捷键说明
            </button>
            <button type="button" className="nav-menu-item" onClick={() => emitOpen('nexus:open-tools')}>
              <Wrench size={15} style={{ color: 'var(--muted)' }} /> 工具调用设置
            </button>
            {canCheckDesktopUpdate && (
              <button type="button" className="nav-menu-item" onClick={checkDesktopUpdate}>
                <RefreshCw size={15} style={{ color: 'var(--muted)' }} /> 检查桌面端更新
              </button>
            )}
          </div>
        )}
      </div>
    </nav>
  );
}
