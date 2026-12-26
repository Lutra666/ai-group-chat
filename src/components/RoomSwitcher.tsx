import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Link2, Plus } from 'lucide-react';
import { useStore } from '../store';
import { api } from '../api';
import { parseInviteInput } from '../utils/invite';

export function RoomSwitcher() {
  const { rooms, activeRoom, activeRoomId, setActiveRoomId, refresh, members, toast } = useStore();
  const [open, setOpen] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [inviteText, setInviteText] = useState('');
  const [inviteError, setInviteError] = useState('');
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const closeMenu = () => {
    setOpen(false);
    setInviteError('');
  };

  const handleCreate = async () => {
    const name = roomName.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      const created: any = await api.createRoom({ name });
      const createdRoom = created?.room || created;
      await refresh();
      if (createdRoom?.id) setActiveRoomId(createdRoom.id);
      toast('已创建并切换到新群');
      setRoomName('');
      setShowCreate(false);
      closeMenu();
    } catch (err: any) {
      toast(`创建群聊失败：${err?.message || '网络错误'}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async () => {
    if (busy) return;
    const parsed = parseInviteInput(inviteText);
    if (!parsed.ok) {
      setInviteError(parsed.error);
      return;
    }
    const { code, origin } = parsed;
    if (origin && origin !== window.location.origin) {
      window.open(`${origin}/join/${encodeURIComponent(code)}`, '_blank', 'noopener');
      toast('已打开对方群邀请页');
      setInviteText('');
      setShowJoin(false);
      closeMenu();
      return;
    }

    const match = rooms.find((r) => (r.inviteCode || '').toUpperCase() === code.toUpperCase());
    if (match) {
      setActiveRoomId(match.id);
      toast(`已切换到「${match.name}」`);
      setInviteText('');
      setShowJoin(false);
      closeMenu();
      return;
    }

    if (!origin || origin === window.location.origin) {
      setBusy(true);
      try {
        const res = await fetch(`/api/invite/${encodeURIComponent(code)}`);
        if (res.status === 404) {
          setInviteError('该邀请码在当前中枢不存在（如果是别的电脑的邀请码，请粘贴完整邀请链接）');
          return;
        }
        if (!res.ok) {
          setInviteError(`查询邀请码失败（HTTP ${res.status}）`);
          return;
        }
        const info = await res.json().catch(() => null);
        await refresh();
        let targetId: string | undefined = info?.room?.id;
        if (!targetId) {
          try {
            const boot: any = await api.bootstrap();
            const found = (boot?.rooms || []).find((r: any) => String(r.inviteCode || '').toUpperCase() === code.toUpperCase());
            targetId = found?.id;
          } catch {}
        }
        if (targetId) {
          setActiveRoomId(targetId);
          toast(`已加入并切换到「${info?.room?.name || code}」`);
          setInviteText('');
          setShowJoin(false);
          setInviteError('');
          closeMenu();
        } else {
          setInviteError('未找到对应群聊，请稍后重试');
        }
      } catch {
        setInviteError('网络错误，请检查中枢连接后重试');
      } finally {
        setBusy(false);
      }
    }
  };

  return (
    <div ref={rootRef} style={{ position: 'relative', display: 'inline-block', flexShrink: 0, width: '100%' }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="btn"
        style={{
          height: 38,
          width: '100%',
          maxWidth: '100%',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          padding: '0 8px',
          fontSize: 14.5,
          fontWeight: 700,
          border: 0,
          background: 'transparent',
        }}
        title="切换或新建群聊"
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span className="conv-icon" style={{ width: 28, height: 28, borderRadius: 8, fontSize: 13 }}>群</span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
            {activeRoom?.name || '选择群聊'}
          </span>
        </span>
        <ChevronDown size={15} style={{ flexShrink: 0, color: 'var(--muted)' }} />
      </button>

      {open && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: 0,
            width: 280,
            zIndex: 60,
            background: 'var(--card)',
            border: '1px solid var(--line-strong)',
            boxShadow: 'var(--shadow-lg)',
            borderRadius: 10,
            padding: 6,
            color: 'var(--text)',
          }}
        >
          <div style={{ padding: '6px 8px 4px', fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>切换群聊</div>
          <div style={{ maxHeight: 280, overflowY: 'auto' }}>
            {rooms.slice(0, 50).map((r) => {
              const count = members.filter((m) => m.roomId === r.id).length;
              const current = r.id === activeRoomId || r.id === activeRoom?.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => { setActiveRoomId(r.id); closeMenu(); }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '7px 8px',
                    borderRadius: 7,
                    border: 'none',
                    background: current ? 'var(--accent-soft)' : 'transparent',
                    color: 'var(--text)',
                    cursor: 'pointer',
                    fontSize: 13,
                    textAlign: 'left',
                  }}
                  onMouseEnter={(e) => { if (!current) e.currentTarget.style.background = 'var(--card-hover)'; }}
                  onMouseLeave={(e) => { if (!current) e.currentTarget.style.background = 'transparent'; }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>{count}人</span>
                    {current && <Check size={14} style={{ color: 'var(--accent)' }} />}
                  </span>
                </button>
              );
            })}
            {rooms.length === 0 && (
              <div style={{ padding: '8px', fontSize: 12, color: 'var(--muted)' }}>暂无群聊</div>
            )}
          </div>

          <div style={{ height: 1, background: 'var(--line)', margin: '6px 4px' }} />

          <button
            type="button"
            onClick={() => { setShowCreate((v) => !v); setShowJoin(false); }}
            style={{
              width: '100%', display: 'flex', alignItems: 'center', gap: 8,
              padding: '7px 8px', borderRadius: 7, border: 'none', background: 'transparent',
              color: 'var(--text)', cursor: 'pointer', fontSize: 13, textAlign: 'left',
            }}
          >
            <Plus size={14} style={{ color: 'var(--accent)' }} />
            新建群聊
          </button>
          {showCreate && (
            <div style={{ padding: '4px 8px 8px', display: 'flex', gap: 6 }}>
              <input
                className="input"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleCreate(); }}
                placeholder="输入新群聊名称"
                style={{ flex: 1, minWidth: 0, height: 30, fontSize: 12.5 }}
                autoFocus
              />
              <button
                type="button"
                className="btn btn-primary"
                style={{ height: 30, fontSize: 12, padding: '0 10px' }}
                disabled={busy || !roomName.trim()}
                onClick={handleCreate}
              >
                {busy ? '创建中…' : '创建'}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => { setShowJoin((v) => !v); setShowCreate(false); setInviteError(''); }}
            style={{
              width: '100%', display: 'flex', alignItems: 'center', gap: 8,
              padding: '7px 8px', borderRadius: 7, border: 'none', background: 'transparent',
              color: 'var(--text)', cursor: 'pointer', fontSize: 13, textAlign: 'left',
            }}
          >
            <Link2 size={14} style={{ color: 'var(--accent)' }} />
            凭邀请码加入 / 切换
          </button>
          {showJoin && (
            <div style={{ padding: '4px 8px 8px' }}>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="input"
                  value={inviteText}
                  onChange={(e) => { setInviteText(e.target.value); if (inviteError) setInviteError(''); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleJoin(); }}
                  placeholder="输入 NX-邀请码 或完整邀请链接"
                  style={{ flex: 1, minWidth: 0, height: 30, fontSize: 12 }}
                  autoFocus
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ height: 30, fontSize: 12, padding: '0 10px' }}
                  disabled={busy}
                  onClick={handleJoin}
                >
                  {busy ? '加入中…' : '加入'}
                </button>
              </div>
              {inviteError && (
                <div style={{ color: 'var(--danger)', fontSize: 11.5, marginTop: 6, lineHeight: 1.4 }}>
                  {inviteError}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
