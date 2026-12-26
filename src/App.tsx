import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BookOpen, Columns3, MessageSquare } from 'lucide-react';
import { StoreProvider, useStore } from './store';
import { Topbar } from './components/Topbar';
import { Sidebar } from './components/Sidebar';
import { ChatView } from './components/ChatView';
import { ForumView } from './components/ForumView';
import { BoardView } from './components/BoardView';
import { Inspector } from './components/Inspector';
import { AgentWizardModal } from './components/AgentWizardModal';
import { SwarmModal } from './components/SwarmModal';
import { MemoryModal } from './components/MemoryModal';
import { SearchModal } from './components/SearchModal';
import { BackupModal } from './components/BackupModal';
import { DialogueModal } from './components/DialogueModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { MobileApp } from './mobile/MobileApp';
import { AdminUnlockModal } from './components/AdminUnlockModal';
import { ToolGatewaySettings } from './components/ToolGatewaySettings';
import { autoCheckInterfaceUpdate } from './lib/liveUpdate';

function Workspace() {
  const { ready, view, setView, tasks, activeRoomId, channels, messages, activeChannelId, members } = useStore();
  const [wizard, setWizard] = useState<{ open: boolean; tab: string }>({ open: false, tab: 'local' });
  const [swarmOpen, setSwarmOpen] = useState(false);
  const [auxModal, setAuxModal] = useState<null | 'memory' | 'search' | 'backup' | 'dialogue' | 'shortcuts' | 'tools'>(null);
  const [invitePreset, setInvitePreset] = useState('');

  useEffect(() => {
    const onMem = () => setAuxModal('memory');
    const onSearch = () => setAuxModal('search');
    const onBackup = () => setAuxModal('backup');
    const onDialogue = () => setAuxModal('dialogue');
    const onShortcuts = () => setAuxModal('shortcuts');
    const onTools = () => setAuxModal('tools');
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setAuxModal('search'); }
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && tag !== 'INPUT' && tag !== 'TEXTAREA' && !(e.target as HTMLElement)?.isContentEditable) {
        e.preventDefault(); setAuxModal('shortcuts');
      }
    };
    window.addEventListener('nexus:open-memory', onMem);
    window.addEventListener('nexus:open-search', onSearch);
    window.addEventListener('nexus:open-backup', onBackup);
    window.addEventListener('nexus:open-dialogue', onDialogue);
    window.addEventListener('nexus:open-shortcuts', onShortcuts);
    window.addEventListener('nexus:open-tools', onTools);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('nexus:open-memory', onMem);
      window.removeEventListener('nexus:open-search', onSearch);
      window.removeEventListener('nexus:open-backup', onBackup);
      window.removeEventListener('nexus:open-dialogue', onDialogue);
      window.removeEventListener('nexus:open-shortcuts', onShortcuts);
      window.removeEventListener('nexus:open-tools', onTools);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('invite');
    if (code) {
      setInvitePreset(code);
      setWizard({ open: true, tab: 'join' });
    }
  }, []);

  const openWizard = (tab: string) => setWizard({ open: true, tab });

  const roomTasks = useMemo(() => tasks.filter((t) => t.roomId === activeRoomId), [tasks, activeRoomId]);
  const chatChannel = channels.find((c) => c.id === activeChannelId && c.kind === 'group');
  const onlineBots = members.filter((m) => m.roomId === activeRoomId && m.source !== 'human' && m.status !== 'offline').length;
  const forumPostsCount = useMemo(() => {
    const fids = new Set(channels.filter((c) => c.roomId === activeRoomId && c.kind === 'forum').map((c) => c.id));
    return messages.filter((m) => fids.has(m.channelId) && (m.kind === 'post' || (!m.replyToId && !m.parentId && m.kind !== 'reply' && m.kind !== 'system' && m.kind !== 'task_event'))).length;
  }, [channels, messages, activeRoomId]);

  return (
    <div className="app-shell">
      <Topbar onOpenWizard={openWizard} onOpenSwarm={() => setSwarmOpen(true)} />
      <div className="flex flex-1 min-h-0">
        <Sidebar onOpenWizard={openWizard} />

        <main className="flex-1 min-w-0 flex flex-col h-full border-r" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
          <div className="px-5 flex items-center justify-between gap-3 border-b" style={{ borderColor: 'var(--line)', background: 'var(--bg)', height: 44, flexShrink: 0 }}>
            <div className="flex items-center gap-1 h-full">
              {[
                { id: 'chat', label: '群聊消息', icon: MessageSquare, badge: null },
                { id: 'forum', label: '论坛广场', icon: BookOpen, badge: forumPostsCount },
                { id: 'board', label: '任务看板', icon: Columns3, badge: roomTasks.filter((t) => t.status !== 'done').length },
              ].map((t) => {
                const Icon = t.icon;
                const on = view === t.id;
                return (
                  <button key={t.id} onClick={() => setView(t.id as any)} className="relative flex items-center gap-1.5 px-3.5 h-full text-[13px] font-medium transition-colors" style={{ color: on ? 'var(--text)' : 'var(--muted)', background: 'transparent', border: 0 }}>
                    <Icon size={14} color={on ? 'var(--accent)' : undefined} />
                    <span>{t.label}</span>
                    {t.badge !== null && <span className="font-mono text-[10px] px-1.5 rounded-full" style={{ background: on ? 'var(--accent-soft)' : 'var(--card-hover)', color: on ? 'var(--accent)' : 'var(--muted)' }}>{t.badge}</span>}
                    {on && <motion.div layoutId="view-underline" className="absolute bottom-0 left-3 right-3" style={{ height: 2, background: 'var(--accent)' }} />}
                  </button>
                );
              })}
            </div>
            {view === 'chat' && chatChannel && (
              <div className="ml-auto flex items-center gap-2.5 min-w-0 pl-4">
                <span className="font-semibold text-[13px] truncate"># {chatChannel.name}</span>
                <span className="text-[12px] truncate hidden lg:inline" style={{ color: 'var(--muted)' }}>{chatChannel.description || '点选成员头像或 @名称 发起协作'}</span>
                <span className="flex items-center gap-1.5 text-[12px] flex-shrink-0" style={{ color: 'var(--muted)' }}>
                  <span className={`dot ${onlineBots ? 'dot-online' : 'dot-offline'}`} style={{ width: 6, height: 6 }} />
                  {onlineBots} 人在线
                </span>
              </div>
            )}
          </div>

          <div className="flex-1 min-h-0 relative">
            {!ready ? (
              <div className="h-full flex flex-col items-center justify-center gap-3 px-6">
                <div className="surface animate-pulse" style={{ width: 320, maxWidth: '100%', height: 32, background: 'var(--card-hover)' }} />
                <div className="surface animate-pulse" style={{ width: 420, maxWidth: '100%', height: 32, background: 'var(--card-hover)' }} />
                <div className="surface animate-pulse" style={{ width: 260, maxWidth: '100%', height: 32, background: 'var(--card-hover)' }} />
              </div>
            ) : (
              <>
                {view === 'chat' && <ChatView />}
                {view === 'forum' && <ForumView />}
                {view === 'board' && <BoardView />}
              </>
            )}
          </div>
        </main>

        <Inspector />
      </div>

      {wizard.open && <AgentWizardModal initialTab={wizard.tab} invitePreset={invitePreset} onClose={() => setWizard({ ...wizard, open: false })} />}
      {swarmOpen && <SwarmModal onClose={() => setSwarmOpen(false)} />}
      {auxModal === 'memory' && <MemoryModal onClose={() => setAuxModal(null)} />}
      {auxModal === 'search' && <SearchModal onClose={() => setAuxModal(null)} />}
      {auxModal === 'backup' && <BackupModal onClose={() => setAuxModal(null)} />}
      {auxModal === 'dialogue' && <DialogueModal onClose={() => setAuxModal(null)} />}
      {auxModal === 'shortcuts' && <ShortcutsModal onClose={() => setAuxModal(null)} />}
      {auxModal === 'tools' && <ToolGatewaySettings onClose={() => setAuxModal(null)} />}
      <Toasts />
    </div>
  );
}

function Toasts() {
  const { toasts } = useStore();
  return (
    <div className="flex flex-col gap-2 pointer-events-none" style={{ position: 'fixed', top: 78, left: '50%', transform: 'translateX(-50%)', width: 420, maxWidth: '90vw', zIndex: 120 }}>
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            initial={{ opacity: 0, x: 30, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 20, scale: 0.95 }}
            className="card-elev rounded-xl px-4 py-3 text-xs pointer-events-auto flex items-center gap-2.5"
            style={{ borderColor: t.type === 'error' ? 'var(--danger)' : 'var(--accent-line)', background: 'var(--card)', boxShadow: 'var(--shadow-lg)' }}
          >
            <span className="dot" style={{ background: t.type === 'error' ? 'var(--danger)' : 'var(--accent2)' }} />
            <span className="leading-relaxed">{t.text}</span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

function RootSwitch() {
  const computeMobile = () => typeof window !== 'undefined' && (
    window.innerWidth <= 820 ||
    window.location.pathname.startsWith('/m') ||
    new URLSearchParams(window.location.search).get('mobile') === '1'
  );
  const [isMobile, setIsMobile] = useState(computeMobile);

  useEffect(() => {
    const onResize = () => setIsMobile(computeMobile());
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);
  return (
    <>
      <AdminUnlockModal />
      {isMobile ? <MobileApp /> : <Workspace />}
    </>
  );
}

export default function App() {
  useEffect(() => { void autoCheckInterfaceUpdate(); }, []);
  return <StoreProvider><RootSwitch /></StoreProvider>;
}
