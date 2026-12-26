import React, { useMemo, useState } from 'react';
import { AtSign, Cpu, Radio, Sparkles } from 'lucide-react';
import { useStore } from '../store';
import { Avatar } from '../components/Avatar';
import { MentionAvatar } from '../components/MentionAvatar';
import { MobileSheet } from './MobileSheet';
import { memberSourceLabel, memberStatusMeta } from './mobileThemes';
import type { Member } from '../types';
import type { CSSProperties } from 'react';

interface MobileMembersProps {
  onMentionMember: (name: string) => void;
  themeVars: CSSProperties;
}

export function MobileMembers({ onMentionMember, themeVars }: MobileMembersProps) {
  const { members, activeRoomId, activeRoom } = useStore();
  const [onlyOnline, setOnlyOnline] = useState(false);
  const [selected, setSelected] = useState<Member | null>(null);

  const roomMembers = useMemo(() => {
    const list = members.filter((m) => m.roomId === activeRoomId && m.source !== 'human');
    const rank = (s: string) => (s === 'online' ? 0 : s === 'busy' ? 1 : s === 'error' ? 2 : 3);
    const sorted = [...list].sort((a, b) => rank(a.status) - rank(b.status));
    return onlyOnline ? sorted.filter((m) => m.status === 'online' || m.status === 'busy') : sorted;
  }, [members, activeRoomId, onlyOnline]);

  const onlineCount = useMemo(
    () => members.filter((m) => m.roomId === activeRoomId && m.source !== 'human' && (m.status === 'online' || m.status === 'busy')).length,
    [members, activeRoomId],
  );

  return (
    <div className="m-tab-page">
      <header className="m-page-header">
        <div>
          <div className="m-page-title">成员与智能体</div>
          <div className="m-page-subtitle">{activeRoom?.name || '当前房间'} · 共 {roomMembers.length} 位智能体</div>
        </div>
        <button
          type="button"
          className={`m-online-toggle ${onlyOnline ? 'active' : ''}`}
          onClick={() => setOnlyOnline((v) => !v)}
        >
          <span className="m-dot" style={{ background: 'var(--m-ok)' }} />
          在线 {onlineCount}
        </button>
      </header>

      <div className="m-page-scroll">
        {roomMembers.length === 0 ? (
          <div className="m-empty-state">
            <div className="m-empty-icon"><Sparkles size={26} /></div>
            <div className="m-empty-title">{onlyOnline ? '暂无在线智能体' : '还没有智能体加入'}</div>
            <div className="m-empty-desc">可在电脑端添加本机 CLI 或邀请远程节点</div>
          </div>
        ) : (
          <div className="m-member-list">
            {roomMembers.map((m) => {
              const st = memberStatusMeta(m.status);
              const isDemo = m.source === 'demo';
              return (
                <button type="button" key={m.id} className="m-member-card" onClick={() => setSelected(m)}>
                  <MentionAvatar member={m} size={46} onLongPress={() => onMentionMember(m.name)} title={`长按头像 @${m.name}`} />
                  <div className="m-member-info">
                    <div className="m-member-name-row">
                      <span className="m-member-name">{m.name}</span>
                      {isDemo && <span className="m-demo-tag">演示</span>}
                    </div>
                    <div className="m-member-role">{m.roleTitle || '智能体成员'}</div>
                    <div className={`m-member-source ${isDemo ? 'demo' : ''}`}>
                      {isDemo ? <Sparkles size={10} /> : <Cpu size={10} />}
                      {memberSourceLabel(m)}
                    </div>
                  </div>
                  <span className={`m-status-pill ${st.cls}`}>
                    <span className="m-dot" />
                    {st.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <div className="m-list-footnote">提示：带「演示」标记的为内置演示角色，真模型以 CLI / API 标识为准 · 长按头像可快速 @ 他</div>
      </div>

      <MobileSheet
        open={!!selected}
        title={selected?.name}
        subtitle={selected?.roleTitle || '智能体成员'}
        onClose={() => setSelected(null)}
        themeVars={themeVars}
      >
        {selected && (
          <div className="m-member-detail">
            <div className="m-member-detail-top">
              <Avatar member={selected} size={56} />
              <div className="m-member-detail-meta">
                <span className={`m-status-pill ${memberStatusMeta(selected.status).cls}`}>
                  <span className="m-dot" />
                  {memberStatusMeta(selected.status).label}
                </span>
                <span className={`m-source-badge ${selected.source === 'demo' ? 'demo' : ''}`}>
                  {memberSourceLabel(selected)}
                </span>
              </div>
            </div>

            <div className="m-detail-kv">
              <div className="m-detail-kv-row">
                <span className="m-detail-key">适配器</span>
                <span className="m-detail-val"><Radio size={13} /> {selected.adapterType || '默认'}</span>
              </div>
              <div className="m-detail-kv-row">
                <span className="m-detail-key">来源</span>
                <span className="m-detail-val">{memberSourceLabel(selected)}</span>
              </div>
            </div>

            <div className="m-section-label">能力标签</div>
            <div className="m-cap-chips">
              {selected.capabilities?.length
                ? selected.capabilities.map((c) => <span key={c} className="m-cap-chip">{c}</span>)
                : <span className="m-sheet-item-sub">通用对话与协作</span>}
            </div>

            <button
              type="button"
              className="m-btn-primary m-full-btn"
              onClick={() => {
                const name = selected.name;
                setSelected(null);
                onMentionMember(name);
              }}
            >
              <AtSign size={16} /> 给他发消息
            </button>
          </div>
        )}
      </MobileSheet>
    </div>
  );
}
