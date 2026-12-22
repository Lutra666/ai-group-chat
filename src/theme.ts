export type ThemeId = 'light' | 'aurora' | 'cyber' | 'inkgold';

export interface ThemeMeta {
  id: ThemeId; name: string; short: string; en: string;
  swatch: string; desc: string;
}

export const THEMES: ThemeMeta[] = [
  { id: 'light', name: '暖白精品', short: '暖白', en: 'PAPER STUDIO', swatch: 'linear-gradient(135deg, #F4F2ED 0%, #FFFFFF 55%, #FF5A36 56%, #FF5A36 100%)', desc: '米白纸感 · 珊瑚橙 · 精品协作' },
  { id: 'aurora', name: '深空极光', short: '极光', en: 'AURORA DECK', swatch: 'linear-gradient(135deg, #060A13 0%, #0F2238 50%, #38BDF8 51%, #A3E635 100%)', desc: '深空蓝黑 · 极光青 · 立体科技舱' },
  { id: 'cyber', name: '赛博终端', short: '赛博', en: 'CYBER GRID', swatch: 'linear-gradient(135deg, #040706 0%, #062419 58%, #00FF88 59%, #00E5FF 100%)', desc: '荧光矩阵 · 切角霓虹 · 极客终端' },
  { id: 'inkgold', name: '墨金雅致', short: '墨金', en: 'INK & GOLD', swatch: 'linear-gradient(135deg, #11100E 0%, #211D16 55%, #C9A96A 56%, #C84B31 100%)', desc: '墨玉宣纸 · 香槟金 · 朱砂印章' },
];

export function getInitialTheme(): ThemeId {
  try {
    const saved = localStorage.getItem('nexus-theme') as ThemeId | null;
    if (saved && THEMES.some((t) => t.id === saved)) return saved;
  } catch {}
  return 'light';
}

export function applyTheme(id: ThemeId) {
  document.documentElement.setAttribute('data-theme', id);
  document.documentElement.style.colorScheme = id === 'light' ? 'light' : 'dark';
  try { localStorage.setItem('nexus-theme', id); } catch {}
}

applyTheme(getInitialTheme());
