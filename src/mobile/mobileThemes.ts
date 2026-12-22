import type { CSSProperties } from 'react';
import type { TaskItem } from '../types';

export type MobileThemeId = 'qingkong' | 'coral' | 'night';
export type FontScale = 1 | 1.12 | 0.92;
export type TaskFilter = 'all' | TaskItem['status'];

export interface MobileTheme {
  id: MobileThemeId;
  name: string;
  subtitle: string;
  dark: boolean;
  bg: string;
  surface: string;
  surface2: string;
  ink: string;
  muted: string;
  line: string;
  primary: string;
  primarySoft: string;
  primaryInk: string;
  onPrimary: string;
  ok: string;
  warn: string;
  bad: string;
  codeBg: string;
  codeText: string;
  swatches: [string, string, string, string];
}

export const MOBILE_THEMES: MobileTheme[] = [
  {
    id: 'qingkong',
    name: '青空蓝',
    subtitle: '薄荷冰青 · 柔蓝清爽',
    dark: false,
    bg: '#eefaf8',
    surface: '#ffffff',
    surface2: '#e3f5f2',
    ink: '#28314e',
    muted: '#5c6a88',
    line: '#d6eeea',
    primary: '#4e77e0',
    primarySoft: '#e1e9fb',
    primaryInk: '#3558c0',
    onPrimary: '#ffffff',
    ok: '#148a5c',
    warn: '#a86b00',
    bad: '#d6304a',
    codeBg: '#182238',
    codeText: '#e7eefc',
    swatches: ['#eefaf8', '#4e77e0', '#e3f5f2', '#28314e'],
  },
  {
    id: 'coral',
    name: '暖白珊瑚',
    subtitle: 'NEXUS 品牌 · 珊瑚暖橙',
    dark: false,
    bg: '#f7f5f0',
    surface: '#ffffff',
    surface2: '#f0ede6',
    ink: '#1f232b',
    muted: '#6d727d',
    line: '#ebe6dc',
    primary: '#ff5a36',
    primarySoft: '#ffece7',
    primaryInk: '#d63f1f',
    onPrimary: '#ffffff',
    ok: '#1f8a55',
    warn: '#b06a00',
    bad: '#d6304a',
    codeBg: '#221d1b',
    codeText: '#f7ede8',
    swatches: ['#f7f5f0', '#ff5a36', '#ffece7', '#1f232b'],
  },
  {
    id: 'night',
    name: '深海夜蓝',
    subtitle: '暗夜护眼 · 静谧蓝调',
    dark: true,
    bg: '#0f1526',
    surface: '#1a2340',
    surface2: '#131a2e',
    ink: '#e9f2f4',
    muted: '#93a4c6',
    line: '#2a3658',
    primary: '#7d9cf2',
    primarySoft: '#23315c',
    primaryInk: '#a8bff8',
    onPrimary: '#0c1630',
    ok: '#3ecf8e',
    warn: '#f0b44c',
    bad: '#ff6b81',
    codeBg: '#0b1020',
    codeText: '#dbe7ff',
    swatches: ['#0f1526', '#7d9cf2', '#23315c', '#e9f2f4'],
  },
];

export const FONT_SCALES: { value: FontScale; label: string; short: string }[] = [
  { value: 0.92, label: '紧凑', short: 'A-' },
  { value: 1, label: '标准', short: 'A' },
  { value: 1.12, label: '大字', short: 'A+' },
];

const THEME_IDS: MobileThemeId[] = ['qingkong', 'coral', 'night'];

export function normalizeThemeId(id: unknown): MobileThemeId {
  return THEME_IDS.includes(id as MobileThemeId) ? (id as MobileThemeId) : 'qingkong';
}

export function getMobileTheme(id?: unknown): MobileTheme {
  const norm = normalizeThemeId(id);
  return MOBILE_THEMES.find((t) => t.id === norm) || MOBILE_THEMES[0];
}

export function normalizeFontScale(value: unknown): FontScale {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return 1;
  if (Math.abs(n - 1.12) < 0.01) return 1.12;
  if (Math.abs(n - 0.92) < 0.01) return 0.92;
  return 1;
}

/** Build inline CSS variables. Used both on .mapp root and on portal sheets attached to document.body. */
export function mobileThemeVars(theme: MobileTheme, fontScale: FontScale = 1): CSSProperties {
  return {
    '--m-bg': theme.bg,
    '--m-card': theme.surface,
    '--m-surface2': theme.surface2,
    '--m-ink': theme.ink,
    '--m-muted': theme.muted,
    '--m-line': theme.line,
    '--m-primary': theme.primary,
    '--m-primary-soft': theme.primarySoft,
    '--m-primary-ink': theme.primaryInk,
    '--m-on-primary': theme.onPrimary,
    '--m-ok': theme.ok,
    '--m-warn': theme.warn,
    '--m-danger': theme.bad,
    '--m-code-bg': theme.codeBg,
    '--m-code-text': theme.codeText,
    '--m-font-scale': String(fontScale),
    // Bridge vars consumed by shared components (Avatar / Markdown .btn)
    '--card': theme.surface,
    '--card-hover': theme.surface2,
    '--text': theme.ink,
    '--muted': theme.muted,
    '--dim': theme.muted,
    '--line': theme.line,
    '--line-strong': theme.line,
    '--accent': theme.primary,
    '--accent-soft': theme.primarySoft,
    '--accent-line': theme.line,
    '--accent2': theme.ok,
    '--accent2-soft': theme.primarySoft,
    '--warn': theme.warn,
    '--danger': theme.bad,
    '--code-bg': theme.codeBg,
    '--code-text': theme.codeText,
    '--avatar-radius': '12px',
    '--radius-sm': '10px',
    '--font-display': 'inherit',
    'colorScheme': theme.dark ? 'dark' : 'light',
  } as CSSProperties;
}

export const THEME_STORAGE_KEY = 'nexus:m-theme';
export const FONT_SCALE_STORAGE_KEY = 'nexus:m-fontscale';

export function loadThemePref(): MobileThemeId {
  try { return normalizeThemeId(localStorage.getItem(THEME_STORAGE_KEY)); } catch { return 'qingkong'; }
}

export function loadFontScalePref(): FontScale {
  try { return normalizeFontScale(localStorage.getItem(FONT_SCALE_STORAGE_KEY)); } catch { return 1; }
}

export function savePref(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* ignore */ }
}

/**
 * Insert `@memberName ` at cursorPos. If the user already typed a partial `@xxx`
 * immediately before the cursor, replace that partial mention instead.
 */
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

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Today -> HH:mm, yesterday -> 昨天 HH:mm, otherwise -> M/D HH:mm */
export function formatMobileTime(iso?: string | null, nowInput?: Date | number): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = nowInput !== undefined ? new Date(nowInput) : new Date();
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((dayStart - targetStart) / 86400000);
  if (diffDays === 0) return hm;
  if (diffDays === 1) return `昨天 ${hm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

export const TASK_FILTERS: { id: TaskFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'todo', label: '待办' },
  { id: 'doing', label: '进行中' },
  { id: 'review', label: '待验收' },
  { id: 'done', label: '已完成' },
];

export function filterTasksByStatus(tasks: TaskItem[], filter: TaskFilter): TaskItem[] {
  if (!Array.isArray(tasks)) return [];
  if (filter === 'all') return tasks;
  return tasks.filter((t) => t.status === filter);
}

export function countTasksByStatus(tasks: TaskItem[]): Record<TaskFilter, number> {
  const counts: Record<TaskFilter, number> = { all: 0, todo: 0, doing: 0, review: 0, done: 0 };
  if (!Array.isArray(tasks)) return counts;
  counts.all = tasks.length;
  for (const t of tasks) {
    if (t.status in counts) counts[t.status] += 1;
  }
  return counts;
}

/** Distinguish real CLI/API/remote agents from demo personas. */
export function memberSourceLabel(member: { source?: string; adapterType?: string; config?: Record<string, any> }): string {
  const adapter = String(member.adapterType || '').trim();
  if (member.source === 'human') return '人类成员';
  if (member.source === 'demo') return '演示角色';
  if (member.source === 'api') return adapter && adapter !== 'api' ? `API · ${adapter}` : 'API 接入';
  if (member.source === 'remote') return adapter && adapter !== 'remote' ? `远程 · ${adapter}` : '远程节点';
  if (adapter && adapter !== 'local') return `CLI · ${adapter}`;
  const cmd = String(member.config?.command || member.config?.cli || '').trim();
  if (cmd) return `本机 CLI · ${cmd.split(/[\\/]/).pop()}`;
  return '本机成员';
}

export function memberStatusMeta(status?: string): { label: string; cls: string } {
  switch (status) {
    case 'online': return { label: '在线', cls: 'online' };
    case 'busy': return { label: '忙碌', cls: 'busy' };
    case 'error': return { label: '异常', cls: 'error' };
    default: return { label: '离线', cls: 'offline' };
  }
}
