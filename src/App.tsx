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

function Workspace() {
  const { ready, view, setView, tasks, activeRoomId, activeChannelId, channels, messages } = useStore();
  const [wizard, setWizard] = useState<{ open: boolean; tab: string }>({ open: false, tab: 'local' });
  const [invitePreset, setInvitePreset] = useState('');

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
      <Topbar onOpenWizard={openWizard} />
      <div className="flex flex-1 min-h-0">
        <Sidebar onOpenWizard={openWizard} />

        <main className="flex-1 min-w-0 flex flex-col h-full border-r" style={{ borderColor: 'var(--line)', background: 'rgba(11,13,18,0.35)' }}>
          {/* Global view switcher */}
          <div className="px-5 pt-3 pb-0 flex items-center justify-between gap-3 border-b" style={{ borderColor: 'var(--line)', background: 'rgba(15,19,27,0.6)' }}>
            <div className="flex items-center gap-1">
              {[
                { id: 'chat', label: '群聊消息', icon: MessageSquare, badge: null },
                { id: 'forum', label: '论坛广场', icon: BookOpen, badge: forumPostsCount },
                { id: 'board', label: '任务看板', icon: Columns3, badge: roomTasks.filter((t) => t.status !== 'done').length },
              ].map((t) => {
                const Icon = t.icon;
                const on = view === t.id;
                return (
                  <button key={t.id} onClick={() => setView(t.id as any)} className="relative flex items-center gap-1.5 px-4 py-2.5 text-[12.5px] font-medium transition-colors" style={{ color: on ? 'var(--text)' : 'var(--muted)' }}>
                    <Icon size={14} color={on ? 'var(--lime)' : undefined} />
                    <span>{t.label}</span>
                    {t.badge !== null && <span className="font-mono text-[10px] px-1.5 rounded-full" style={{ background: on ? 'rgba(196,243,91,0.16)' : 'rgba(255,255,255,0.06)', color: on ? 'var(--lime)' : 'var(--muted)' }}>{t.badge}</span>}
                    {on && <motion.div layoutId="view-underline" className="absolute bottom-0 left-3 right-3 h-[2px] rounded-full" style={{ background: 'var(--lime)', boxShadow: '0 0 10px var(--lime)' }} />}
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
                <div className="w-10 h-10 rounded-xl border flex items-center justify-center font-display font-bold text-lg" style={{ borderColor: 'rgba(196,243,91,0.4)', color: 'var(--lime)' }}>N</div>
                <div className="text-xs font-mono tracking-widest">CONNECTING TO NEXUS GRID…</div>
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
      <Toasts />
    </div>
  );
}

function Toasts() {
  const { toasts } = useStore();
  return (
    <div className="fixed right-5 bottom-24 z-[120] flex flex-col gap-2 pointer-events-none" style={{ maxWidth: 380 }}>
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            initial={{ opacity: 0, x: 30, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 20, scale: 0.95 }}
            className="glass rounded-xl px-4 py-3 text-xs shadow-2xl pointer-events-auto flex items-center gap-2.5"
            style={{ borderColor: t.type === 'error' ? 'rgba(251,113,133,0.4)' : 'rgba(196,243,91,0.3)', background: 'rgba(16,20,29,0.95)' }}
          >
            <span className="dot" style={{ background: t.type === 'error' ? 'var(--rose)' : 'var(--lime)' }} />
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
