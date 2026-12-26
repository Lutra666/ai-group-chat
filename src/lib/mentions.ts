export function insertMentionAtCursor(
  text: string,
  cursorPos: number | null | undefined,
  memberName: string,
): { nextText: string; nextCursor: number } {
  const src = typeof text === 'string' ? text : '';
  let pos = typeof cursorPos === 'number' && Number.isFinite(cursorPos) ? Math.round(cursorPos) : src.length;
  pos = Math.max(0, Math.min(src.length, pos));
  const cleanName = String(memberName || '').replace(/^@+/, '').trim();
  const mention = `@${cleanName || 'all'} `;

  const before = src.slice(0, pos);
  const after = src.slice(pos);
  const atIdx = before.lastIndexOf('@');
  if (atIdx !== -1 && /^@[^\s@]*$/.test(before.slice(atIdx))) {
    const rest = after.startsWith(' ') ? after.slice(1) : after;
    const nextText = src.slice(0, atIdx) + mention + rest;
    return { nextText, nextCursor: atIdx + mention.length };
  }

  const needLeadingSpace = before.length > 0 && !/\s/.test(before[before.length - 1]);
  const insert = (needLeadingSpace ? ' ' : '') + mention;
  const nextText = before + insert + after;
  return { nextText, nextCursor: before.length + insert.length };
}
