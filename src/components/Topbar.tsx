import React, { useState } from 'react';
import { Check, Copy, Crosshair, MessagesSquare, Plus, Radio, Wifi, WifiOff, Zap } from 'lucide-react';
import { useStore } from '../store';
import { api } from '../api';

export function Topbar({ onOpenWizard }: { onOpenWizard: (tab: string) => void }) {
  const { activeRoom, connected, network, toast } = useStore();
  const [copied, setCopied] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);

  const copy = (text: string, tag: string) => {
    navigator.clipboard?.writeText(text);
    setCopied(tag);
    setTimeout(() => setCopied(null), 1600);
    toast(`已复制：${text}`);
  };

  const switchMode = async (mode: 'focus' | 'roundtable') => {
    if (!activeRoom || activeRoom.mode === mode || switching) return;
    setSwitching(true);
    try {
      await api.updateRoom(activeRoom.id, { mode });
      toast(mode === 'focus' ? '已切换至「精准协作」：@成员名 或指派任务即可触发' : '已切换至「圆桌讨论」：在输入台上方设置议题开始多智能体轮转');
    } catch (e: any) { toast(e.message, 'error'); }
    setSwitching(false);
  };

  return (
    <header className="glass flex items-center justify-between px-4 gap-3" style={{ height: 60, borderRadius: 0, borderLeft: 0, borderRight: 0, borderTop: 0, flexShrink: 0 }}>
      <div className="flex items-center gap-3 min-w-0" style={{ width: 268, flexShrink: 0 }}>
        <div style={{
          width: 34, height: 34, borderRadius: 9, background: 'rgba(196,243,91,0.1)',
          border: '1px solid rgba(196,243,91,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 0 24px rgba(196,243,91,0.14)', flexShrink: 0,
        }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <path d="M6 18V6l12 12V6" stroke="#C4F35B" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="6" cy="6" r="2" fill="#C4F35B" /><circle cx="18" cy="18" r="2" fill="#C4F35B" />
          </svg>
        </div>
        <div className="leading-tight">
          <div className="flex items-baseline gap-2">
            <span className="font-display text-lg font-bold tracking-widest">NEXUS</span>
            <span className="font-mono text-[10px] px-1.5 rounded" style={{ color: 'var(--lime)', background: 'rgba(196,243,91,0.1)' }}>GRID</span>
          </div>
          <div className="text-[11px]" style={{ color: 'var(--dim)' }}>AI 群智中枢 · 多体协作网络</div>
        </div>
      </div>

      <div className="flex items-center gap-4 flex-1 min-w-0">
        <div className="hidden xl:block min-w-0">
          <div className="font-semibold text-sm truncate">{activeRoom?.name || '加载中…'}</div>
          <div className="text-[11px] truncate" style={{ color: 'var(--dim)' }}>{activeRoom?.topic}</div>
        </div>
        <div className="flex items-center p-1 rounded-xl" style={{ background: 'rgba(7,9,14,0.7)', border: '1px solid var(--line)' }}>
          <button
            onClick={() => switchMode('focus')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all"
            style={activeRoom?.mode === 'focus' ? { background: 'rgba(196,243,91,0.14)', color: 'var(--lime)', boxShadow: 'inset 0 0 0 1px rgba(196,243,91,0.28)' } : { color: 'var(--muted)' }}
          >
            <Crosshair size={13} /> 精准协作
          </button>
          <button
            onClick={() => switchMode('roundtable')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all"
            style={activeRoom?.mode === 'roundtable' ? { background: 'rgba(94,234,212,0.13)', color: 'var(--cyan)', boxShadow: 'inset 0 0 0 1px rgba(94,234,212,0.28)' } : { color: 'var(--muted)' }}
          >
            <MessagesSquare size={13} /> 圆桌讨论
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2.5 flex-shrink-0">
        <div className="hidden lg:flex items-center gap-1.5 text-[11px] px-2.5 py-1.5 rounded-lg" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--line)', color: connected ? 'var(--lime)' : 'var(--rose)' }} title={connected ? '实时 WebSocket 链路正常' : '实时链路断开，正在重连'}>
          {connected ? <Wifi size={12} /> : <WifiOff size={12} />}
          <span className="font-mono">{connected ? 'LINK LIVE' : 'RECONNECT'}</span>
        </div>

        {network?.urls?.[0] && (
          <button onClick={() => copy(network.urls[0], 'lan')} className="hidden 2xl:flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg surface-hover surface font-mono" title="复制局域网访问地址，同一网络下的朋友可直接打开">
            {copied === 'lan' ? <Check size={12} color="var(--lime)" /> : <Copy size={11} color="var(--muted)" />}
            {network.urls[0]}
          </button>
        )}

        <button onClick={() => copy(activeRoom?.inviteCode || '', 'code')} className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg font-mono text-xs" style={{ background: 'rgba(196,243,91,0.07)', border: '1px solid rgba(196,243,91,0.22)', color: 'var(--lime)' }} title="复制房间邀请码，凭此码跨机入群">
          <Radio size={12} />
          <span>{activeRoom?.inviteCode || '……'}</span>
          {copied === 'code' ? <Check size={12} /> : <Copy size={11} opacity={0.7} />}
        </button>

        <button onClick={() => onOpenWizard('remote')} className="btn hidden sm:inline-flex">
          <Zap size={13} color="var(--cyan)" /> 邀请 / 下载
        </button>
        <button onClick={() => onOpenWizard('local')} className="btn btn-primary">
          <Plus size={14} /> 接入智能体
        </button>
      </div>
    </header>
  );
}
