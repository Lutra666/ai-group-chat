export type ThemeId = 'feishu' | 'qq' | 'telegram';

export interface ThemeMeta {
  id: ThemeId; name: string; short: string; en: string;
  swatch: string; desc: string;
}

export const THEMES: ThemeMeta[] = [
  {
    id: 'feishu',
    name: '飞书浅色',
    short: '飞书',
    en: 'FEISHU LIGHT',
    swatch: 'linear-gradient(135deg, #3370FF 0%, #3370FF 36%, #FFFFFF 36%, #F5F6F7 100%)',
    desc: '洁净白 · 协作蓝 · 办公 IM 风格',
  },
  {
    id: 'qq',
    name: 'QQ 蓝',
    short: 'QQ',
    en: 'QQ BLUE',
    swatch: 'linear-gradient(135deg, #0099FF 0%, #0099FF 36%, #FFFFFF 36%, #EFF6FF 100%)',
    desc: '清透浅蓝 · 圆润气泡 · 轻快社交',
  },
  {
    id: 'telegram',
    name: 'Telegram 夜',
    short: 'TG',
    en: 'TELEGRAM DARK',
    swatch: 'linear-gradient(135deg, #0E1621 0%, #17212B 50%, #3390EC 50%, #2B5278 100%)',
    desc: '深海蓝黑 · 玻璃气泡 · 夜间专注',
  },
];

const LEGACY_MAP: Record<string, ThemeId> = {
  light: 'feishu',
  aurora: 'telegram',
  cyber: 'telegram',
  inkgold: 'telegram',
};

export function getInitialTheme(): ThemeId {
  try {
    const saved = localStorage.getItem('nexus-theme');
    if (saved && THEMES.some((t) => t.id === saved)) return saved as ThemeId;
    if (saved && LEGACY_MAP[saved]) {
      localStorage.setItem('nexus-theme', LEGACY_MAP[saved]);
      return LEGACY_MAP[saved];
    }
  } catch {}
  return 'feishu';
}

export function applyTheme(id: ThemeId) {
  document.documentElement.setAttribute('data-theme', id);
  const dark = id === 'telegram';
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  try { localStorage.setItem('nexus-theme', id); } catch {}
}

applyTheme(getInitialTheme());
