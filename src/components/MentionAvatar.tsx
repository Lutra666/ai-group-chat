import React from 'react';
import type { CSSProperties } from 'react';
import { Avatar } from './Avatar';
import type { Member } from '../types';
import { useLongPress } from '../lib/longPress';

export function MentionAvatar({
  member,
  name,
  color,
  size = 38,
  onLongPress,
  className = '',
  style,
  title,
}: {
  member?: Member | null;
  name?: string;
  color?: string;
  size?: number;
  onLongPress?: () => void;
  className?: string;
  style?: CSSProperties;
  title?: string;
}) {
  const { pressing, consumeLongPress, handlers } = useLongPress(() => { onLongPress?.(); });

  if (!onLongPress) {
    return <Avatar member={member} name={name} color={color} size={size} />;
  }

  return (
    <span
      className={`mention-avatar ${pressing ? 'pressing' : ''} ${className}`}
      style={style}
      title={title || '长按头像 @ 他'}
      aria-label={title || '长按头像 @ 他'}
      {...handlers}
      onClick={(e) => {
        if (consumeLongPress()) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <Avatar member={member} name={name} color={color} size={size} />
    </span>
  );
}
