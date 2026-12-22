import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BookOpen, Columns3, Hash, MessageSquare } from 'lucide-react';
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

function Workspace() {
  const { ready, view, setView, tasks, activeRoomId, activeChannelId, channels, messages } = useStore();
  const [wizard, setWizard] = useState<{ open: boolean; tab: string }>({ open: false, tab: 'local' });
  const [swarmOpen, setSwarmOpen] = useState(false);
  const [auxModal, setAuxModal] = useState<null | 'memory' | 'search' | 'backup'>(null);
  const [invitePreset, setInvitePreset] = useState('');

  useEffect(() => {
    const onMem = () => setAuxModal('memory');
    const onSearch = () => setAuxModal('search');
    const onBackup = () => setAuxModal('backup');
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setAuxModal('search'); }
    };
    window.addEventListener('nexus:open-memory', onMem);
    window.addEventListener('nexus:open-search', onSearch);
    window.addEventListener('nexus:open-backup', onBackup);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('nexus:open-memory', onMem);
      window.removeEventListener('nexus:open-search', onSearch);
      window.removeEventListener('nexus:open-backup', onBackup);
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

  const activeCh = channels.find((c) => c.id === activeChannelId);

  return (
    <div className="app-shell">
      <Topbar onOpenWizard={openWizard} onOpenSwarm={() => setSwarmOpen(true)} />
      <div className="flex flex-1 min-h-0">
        <Sidebar onOpenWizard={openWizard} />

        <main className="flex-1 min-w-0 flex flex-col h-full border-r" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
          <div className="px-5 pt-2.5 pb-0 flex items-center justify-between gap-3 border-b" style={{ borderColor: 'var(--line)', background: 'var(--panel)' }}>
            <div className="flex items-center gap-1.5">
              {[
                { id: 'chat', label: '群聊消息', icon: MessageSquare, badge: null },
                { id: 'forum', label: '论坛广场', icon: BookOpen, badge: forumPostsCount },
                { id: 'board', label: '任务看板', icon: Columns3, badge: roomTasks.filter((t) => t.status !== 'done').length },
              ].map((t) => {
                const Icon = t.icon;
                const on = view === t.id;
                return (
                  <button key={t.id} onClick={() => setView(t.id as any)} className="relative flex items-center gap-1.5 px-4 py-3 text-[13px] font-semibold transition-colors" style={{ color: on ? 'var(--text)' : 'var(--muted)', background: 'transparent', border: 0 }}>
                    <Icon size={15} color={on ? 'var(--accent)' : undefined} />
                    <span>{t.label}</span>
                    {t.badge !== null && <span className="font-mono text-[10px] px-1.5 rounded-full" style={{ background: on ? 'var(--accent-soft)' : 'var(--card-hover)', color: on ? 'var(--accent)' : 'var(--muted)' }}>{t.badge}</span>}
                    {on && <motion.div layoutId="view-underline" className="absolute bottom-0 left-3 right-3 rounded-full" style={{ height: 3, background: 'var(--accent)' }} />}
                  </button>
                );
              })}
            </div>
            <div className="hidden md:flex items-center gap-2 text-[11px] font-mono pb-2" style={{ color: 'var(--dim)' }}>
              <Hash size={11} />
              {view === 'board' ? 'WORKFLOW / KANBAN' : view === 'forum' ? 'FORUM / TOPICS' : `CHAT / ${activeCh?.name || 'channel'}`}
            </div>
          </div>

          <div className="flex-1 min-h-0 relative">
            {!ready ? (
              <div className="h-full flex flex-col items-center justify-center gap-3" style={{ color: 'var(--muted)' }}>
                <div className="w-11 h-11 rounded-xl flex items-center justify-center font-display font-bold text-xl" style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent-line)', color: 'var(--accent)' }}>N</div>
                <div className="text-xs font-mono tracking-widest">CONNECTING TO NEXUS…</div>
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

export default function App() {
  return <StoreProvider><Workspace /></StoreProvider>;
}
