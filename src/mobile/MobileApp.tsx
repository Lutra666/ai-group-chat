import React, { useCallback, useMemo, useState } from 'react';
import { ListChecks, MessageCircle, Settings2, Users } from 'lucide-react';
import { useStore } from '../store';
import { MobileChat } from './MobileChat';
import { MobileMembers } from './MobileMembers';
import { MobileTasks } from './MobileTasks';
import { MobileSettings } from './MobileSettings';
import {
  FONT_SCALE_STORAGE_KEY, THEME_STORAGE_KEY,
  getMobileTheme, insertMentionAtCursor, loadFontScalePref, loadThemePref, mobileThemeVars, savePref,
} from './mobileThemes';
import type { FontScale, MobileThemeId } from './mobileThemes';
import './mobile.css';

type MobileTab = 'chat' | 'members' | 'tasks' | 'settings';

export function MobileApp() {
  const { channels, activeRoomId, tasks, toasts } = useStore();
  const [tab, setTab] = useState<MobileTab>('chat');
  const [themeId, setThemeId] = useState<MobileThemeId>(() => loadThemePref());
  const [fontScale, setFontScale] = useState<FontScale>(() => loadFontScalePref());
  const [groupSel, setGroupSel] = useState<{ roomId: string; id: string }>({ roomId: '', id: '' });
  const [draftRequest, setDraftRequest] = useState<{ text: string; nonce: number } | null>(null);

  const theme = getMobileTheme(themeId);
  const themeVars = useMemo(() => mobileThemeVars(theme, fontScale), [theme, fontScale]);

  const groupChannels = useMemo(
    () => channels.filter((c) => c.roomId === activeRoomId && c.kind === 'group'),
    [channels, activeRoomId],
  );
  const currentGroupId = groupSel.roomId === activeRoomId && groupChannels.some((c) => c.id === groupSel.id)
    ? groupSel.id
    : groupChannels[0]?.id || '';

  const activeTaskCount = useMemo(
    () => tasks.filter((t) => t.roomId === activeRoomId && t.status !== 'done').length,
    [tasks, activeRoomId],
  );

  const handleChangeTheme = (id: MobileThemeId) => {
    setThemeId(id);
    savePref(THEME_STORAGE_KEY, id);
  };
  const handleChangeFontScale = (s: FontScale) => {
    setFontScale(s);
    savePref(FONT_SCALE_STORAGE_KEY, String(s));
  };

  const handleSelectGroup = useCallback((id: string) => {
    setGroupSel({ roomId: activeRoomId, id });
  }, [activeRoomId]);

  const handleOpenChannel = useCallback((channelId: string) => {
    setGroupSel({ roomId: activeRoomId, id: channelId });
    setTab('chat');
  }, [activeRoomId]);

  const handleMentionMember = useCallback((name: string) => {
    const { nextText } = insertMentionAtCursor('', 0, name);
    setDraftRequest({ text: nextText, nonce: Date.now() });
    setTab('chat');
  }, []);

  const navItems: { id: MobileTab; label: string; icon: typeof MessageCircle; badge?: number }[] = [
    { id: 'chat', label: '消息', icon: MessageCircle },
    { id: 'members', label: '成员', icon: Users },
    { id: 'tasks', label: '任务', icon: ListChecks, badge: activeTaskCount },
    { id: 'settings', label: '我的', icon: Settings2 },
  ];

  return (
    <div className={`mapp mapp-shell m-theme-${theme.id}`} style={themeVars}>
      <main className="mapp-main">
        <div className={`m-tab-slot ${tab === 'chat' ? 'active' : ''}`}>
          <MobileChat
            active={tab === 'chat'}
            currentGroupId={currentGroupId}
            onSelectGroup={handleSelectGroup}
            onSwitchTab={(t) => setTab(t)}
            draftRequest={draftRequest}
            themeVars={themeVars}
          />
        </div>
        <div className={`m-tab-slot ${tab === 'members' ? 'active' : ''}`}>
          <MobileMembers onMentionMember={handleMentionMember} themeVars={themeVars} />
        </div>
        <div className={`m-tab-slot ${tab === 'tasks' ? 'active' : ''}`}>
          <MobileTasks themeVars={themeVars} />
        </div>
        <div className={`m-tab-slot ${tab === 'settings' ? 'active' : ''}`}>
          <MobileSettings
            themeId={themeId}
            onChangeTheme={handleChangeTheme}
            fontScale={fontScale}
            onChangeFontScale={handleChangeFontScale}
            onGoChat={() => setTab('chat')}
            onOpenChannel={handleOpenChannel}
          />
        </div>
      </main>

      <nav className="m-tabbar">
        {navItems.map((item) => {
          const Icon = item.icon;
          const on = tab === item.id;
          return (
            <button
              type="button"
              key={item.id}
              className={`m-tab-item ${on ? 'active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              <span className="m-tab-icon-wrap">
                <Icon size={21} strokeWidth={on ? 2.4 : 1.9} />
                {!!item.badge && <span className="m-tab-badge">{item.badge > 99 ? '99+' : item.badge}</span>}
              </span>
              <span className="m-tab-label">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {toasts.length > 0 && (
        <div className="m-toast-stack">
          {toasts.map((t) => (
            <div key={t.id} className={`m-toast ${t.type || 'ok'}`}>
              <span className="m-dot" />
              <span>{t.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default MobileApp;
