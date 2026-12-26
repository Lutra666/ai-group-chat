import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { StoreProvider, useStore } from './store';
import { NavRail } from './components/NavRail';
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
  const {
    ready, view, setView, tasks, activeRoomId, channels, messages,
    setSelectedMemberId,
  } = useStore();
  const [wizard, setWizard] = useState<{ open: boolean; tab: string }>({ open: false, tab: 'local' });
  const [swarmOpen, setSwarmOpen] = useState(false);
  const [auxModal, setAuxModal] = useState<null | 'memory' | 'search' | 'backup' | 'dialogue' | 'shortcuts' | 'tools'>(null);
  const [invitePreset, setInvitePreset] = useState('');
  const [infoOpen, setInfoOpen] = useState(false);
  const [mentionRequest, setMentionRequest] = useState<{ name: string; nonce: number } | null>(null);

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
  const forumPostsCount = useMemo(() => {
    const fids = new Set(channels.filter((c) => c.roomId === activeRoomId && c.kind === 'forum').map((c) => c.id));
    return messages.filter((m) => fids.has(m.channelId) && (m.kind === 'post' || (!m.replyToId && !m.parentId && m.kind !== 'reply' && m.kind !== 'system' && m.kind !== 'task_event'))).length;
  }, [channels, messages, activeRoomId]);
  const pendingTasks = roomTasks.filter((t) => t.status !== 'done').length;

  const changeView = (v: 'chat' | 'forum' | 'board') => {
    setView(v);
    setInfoOpen(false);
    setSelectedMemberId(null);
  };

  const toggleInfo = () => {
    setInfoOpen((open) => {
      if (open) setSelectedMemberId(null);
      return !open;
    });
  };

  const closeInfo = () => {
    setInfoOpen(false);
    setSelectedMemberId(null);
  };

  const openMember = (id: string) => {
    setSelectedMemberId(id);
    setInfoOpen(true);
  };

  const mentionMember = (name: string) => {
    if (view !== 'chat') changeView('chat');
    setSelectedMemberId(null);
    setMentionRequest({ name, nonce: Date.now() });
  };

  return (
    <div className="app-shell">
      <div className="ws-layout">
        <NavRail
          view={view}
          onChangeView={changeView}
          forumBadge={forumPostsCount}
          boardBadge={pendingTasks}
          onOpenWizard={openWizard}
          onOpenSwarm={() => setSwarmOpen(true)}
        />
        <Sidebar onOpenWizard={openWizard} onSelectMember={openMember} onMentionMember={mentionMember} />

        <main className="chat-pane">
          {!ready ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 px-6">
              <div className="surface animate-pulse" style={{ width: 320, maxWidth: '100%', height: 32, background: 'var(--card-hover)' }} />
              <div className="surface animate-pulse" style={{ width: 420, maxWidth: '100%', height: 32, background: 'var(--card-hover)' }} />
              <div className="surface animate-pulse" style={{ width: 260, maxWidth: '100%', height: 32, background: 'var(--card-hover)' }} />
            </div>
          ) : (
            <>
              {view === 'chat' && (
                <ChatView
                  infoOpen={infoOpen}
                  onToggleInfo={toggleInfo}
                  onOpenMember={openMember}
                  mentionRequest={mentionRequest}
                />
              )}
              {view === 'forum' && <ForumView />}
              {view === 'board' && <BoardView />}
            </>
          )}
        </main>

        {view === 'chat' && infoOpen && <Inspector onClose={closeInfo} />}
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
    <div className="flex flex-col gap-2 pointer-events-none" style={{ position: 'fixed', top: 18, left: '50%', transform: 'translateX(-50%)', width: 420, maxWidth: '90vw', zIndex: 120 }}>
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            initial={{ opacity: 0, y: -8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96 }}
            className="px-4 py-2.5 text-xs pointer-events-auto flex items-center gap-2.5"
            style={{
              borderRadius: 12,
              border: '1px solid var(--line)',
              background: 'var(--panel)',
              boxShadow: 'var(--shadow-lg)',
              color: 'var(--text)',
            }}
          >
            <span className="dot" style={{ background: t.type === 'error' ? 'var(--danger)' : 'var(--ok)' }} />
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
