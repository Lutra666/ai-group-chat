import React from 'react';
import type { Member, MemberSource } from '../types';

export function Avatar({ member, size = 36, name, color }: { member?: Member | null; size?: number; name?: string; color?: string }) {
  const n = member?.name || name || 'N';
  const c = member?.avatarColor || color || 'var(--accent)';
  const isVar = c.startsWith('var(');
  const isSystem = !member && name === 'SYS';
  const cleanLatin = n.replace(/[^A-Za-z0-9]/g, '');
  const initials = isSystem ? 'N' : (/[\u4e00-\u9fa5]/.test(n) ? n.replace(/^蜂群·/, '').slice(0, 2) : (cleanLatin.slice(0, 2).toUpperCase() || 'AI'));
  const st = member?.status || 'online';
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <div style={{
        width: size, height: size, borderRadius: 'var(--avatar-radius)',
        background: isSystem ? 'var(--card-hover)' : isVar ? `color-mix(in srgb, ${c} 12%, transparent)` : `linear-gradient(140deg, ${c}28 0%, ${c}12 100%)`,
        border: `1px solid ${isSystem ? 'var(--line-strong)' : isVar ? `color-mix(in srgb, ${c} 32%, transparent)` : c + '40'}`,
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

const SOURCE_LABEL: Partial<Record<MemberSource, string>> = {
  remote: '远程',
  api: 'API',
  demo: '演示',
};

export function SourceBadge({ source }: { source: MemberSource; short?: boolean }) {
  const label = SOURCE_LABEL[source];
  if (!label) return null;
  return <span style={{ background: 'transparent', border: 'none', padding: 0, fontSize: 11, color: 'var(--dim)', fontWeight: 400 }}>{label}</span>;
}
