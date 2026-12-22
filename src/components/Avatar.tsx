import React from 'react';
import type { Member, MemberSource } from '../types';

export function Avatar({ member, size = 34, name, color }: { member?: Member | null; size?: number; name?: string; color?: string }) {
  const n = member?.name || name || 'N';
  const c = member?.avatarColor || color || '#C4F35B';
  const isSystem = !member && name === 'SYS';
  const initials = isSystem ? 'SYS' : (/[\u4e00-\u9fa5]/.test(n) ? n.slice(0, 2) : n.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || 'AI');
  const st = member?.status || 'online';
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <div style={{
        width: size, height: size, borderRadius: Math.max(7, size * 0.27),
        background: isSystem ? 'rgba(255,255,255,0.05)' : `linear-gradient(145deg, ${c}26, ${c}0d)`,
        border: `1px solid ${isSystem ? 'rgba(255,255,255,0.14)' : c + '48'}`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: isSystem ? '#9AA3B2' : c, fontWeight: 700,
        fontSize: Math.max(9, size * 0.34), letterSpacing: '0.03em',
        fontFamily: isSystem || /^[A-Za-z0-9]+$/.test(initials) ? "'Bahnschrift', Consolas, sans-serif" : 'inherit',
        position: 'relative', overflow: 'hidden',
      }}>
        <span style={{ position: 'relative', zIndex: 1 }}>{initials}</span>
      </div>
      {member && st !== 'offline' && (
        <span className={`dot ${st === 'busy' ? 'dot-busy' : 'dot-online'}`} style={{ position: 'absolute', right: -2, bottom: -2, border: '2px solid #121620', width: 9, height: 9 }} />
      )}
    </div>
  );
}

const SOURCE_MAP: Record<MemberSource, { label: string; cls: string }> = {
  local: { label: '本机', cls: 'chip-cyan' },
  remote: { label: '远程', cls: 'chip-lime' },
  api: { label: 'API', cls: 'chip-violet' },
  demo: { label: '演示', cls: '' },
  human: { label: '人类', cls: 'chip-amber' },
};

export function SourceBadge({ source, short = false }: { source: MemberSource; short?: boolean }) {
  const m = SOURCE_MAP[source] || SOURCE_MAP.local;
  return <span className={`chip ${m.cls}`} style={{ padding: short ? '1px 5px' : '2px 7px', fontSize: short ? 10 : 10.5 }}>{m.label}</span>;
}
