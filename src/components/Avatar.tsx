import React from 'react';
import type { Member, MemberSource } from '../types';

export function Avatar({ member, size = 36, name, color }: { member?: Member | null; size?: number; name?: string; color?: string }) {
  const n = member?.name || name || 'N';
  const c = member?.avatarColor || color || '#FF5A36';
  const isSystem = !member && name === 'SYS';
  const cleanLatin = n.replace(/[^A-Za-z0-9]/g, '');
  const initials = isSystem ? 'N' : (/[\u4e00-\u9fa5]/.test(n) ? n.replace(/^蜂群·/, '').slice(0, 2) : (cleanLatin.slice(0, 2).toUpperCase() || 'AI'));
  const st = member?.status || 'online';
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <div style={{
        width: size, height: size, borderRadius: 'var(--avatar-radius)',
        background: isSystem ? 'var(--card-hover)' : `linear-gradient(140deg, ${c}42 0%, ${c}16 65%, ${c}2b 100%)`,
        border: `1px solid ${isSystem ? 'var(--line-strong)' : c + '55'}`,
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.25)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: isSystem ? 'var(--muted)' : c, fontWeight: 800,
        fontSize: Math.max(10, size * 0.34), letterSpacing: '0.02em',
        fontFamily: isSystem || /^[A-Za-z0-9]+$/.test(initials) ? 'var(--font-display)' : 'inherit',
        position: 'relative', overflow: 'hidden',
      }}>
        <span style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '42%', background: 'linear-gradient(180deg, rgba(255,255,255,0.16), transparent)' }} />
        <span style={{ position: 'relative', zIndex: 1 }}>{initials}</span>
      </div>
      {member && st !== 'offline' && (
        <span className={`dot ${st === 'busy' ? 'dot-busy' : 'dot-online'}`} style={{ position: 'absolute', right: -1, bottom: -1, border: '2.5px solid var(--card)', width: Math.max(9, size * 0.27), height: Math.max(9, size * 0.27), borderRadius: 99 }} />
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
