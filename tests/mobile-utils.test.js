import { describe, it, expect } from 'vitest';
import {
  MOBILE_THEMES, FONT_SCALES,
  getMobileTheme, normalizeThemeId, normalizeFontScale,
  insertMentionAtCursor, formatMobileTime,
  filterTasksByStatus, countTasksByStatus, memberSourceLabel,
} from '../src/mobile/mobileThemes.ts';

const REQUIRED_TOKENS = [
  'bg', 'surface', 'surface2', 'ink', 'muted', 'line',
  'primary', 'primarySoft', 'primaryInk', 'onPrimary', 'ok', 'warn', 'bad',
];

describe('mobileThemes 主题定义完整性', () => {
  it('提供青空蓝、暖白珊瑚、深海夜蓝三套主题且 token 完整', () => {
    expect(MOBILE_THEMES).toHaveLength(3);
    expect(MOBILE_THEMES.map((t) => t.id)).toEqual(['qingkong', 'coral', 'night']);
    for (const t of MOBILE_THEMES) {
      expect(t.name).toBeTruthy();
      for (const key of REQUIRED_TOKENS) {
        expect(t[key], `${t.id}.${key}`).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
      expect(Array.isArray(t.swatches)).toBe(true);
      expect(t.swatches).toHaveLength(4);
    }
  });

  it('默认主题青空蓝配色与规范一致', () => {
    const t = getMobileTheme();
    expect(t.id).toBe('qingkong');
    expect(t.bg).toBe('#eefaf8');
    expect(t.primary).toBe('#4e77e0');
    expect(getMobileTheme('night').dark).toBe(true);
  });

  it('normalizeThemeId / getMobileTheme 对非法输入回退默认主题', () => {
    expect(normalizeThemeId('coral')).toBe('coral');
    expect(normalizeThemeId('unknown')).toBe('qingkong');
    expect(normalizeThemeId(null)).toBe('qingkong');
    expect(normalizeThemeId(undefined)).toBe('qingkong');
    expect(getMobileTheme('bogus').id).toBe('qingkong');
  });

  it('normalizeFontScale 支持三档缩放并回退 1', () => {
    expect(FONT_SCALES.map((f) => f.value).sort()).toEqual([0.92, 1, 1.12]);
    expect(normalizeFontScale(1.12)).toBe(1.12);
    expect(normalizeFontScale('0.92')).toBe(0.92);
    expect(normalizeFontScale(1)).toBe(1);
    expect(normalizeFontScale(99)).toBe(1);
    expect(normalizeFontScale('abc')).toBe(1);
  });
});

describe('insertMentionAtCursor', () => {
  it('空文本插入 @名字 并返回光标位置', () => {
    const res = insertMentionAtCursor('', 0, 'DSH 助手');
    expect(res.nextText).toBe('@DSH 助手 ');
    expect(res.nextCursor).toBe('@DSH 助手 '.length);
    expect(res.nextCursor).toBe(8);
  });

  it('在光标处插入，不影响光标之后文本', () => {
    const res = insertMentionAtCursor('请问 怎么办', 3, '小助手');
    expect(res.nextText).toBe('请问 @小助手 怎么办');
    expect(res.nextCursor).toBe('请问 @小助手 '.length);
  });

  it('替换光标前已输入的半截 @xx 而不重复 @', () => {
    const res = insertMentionAtCursor('@DS 帮我写代码', 3, 'DSH 助手');
    expect(res.nextText).toBe('@DSH 助手 帮我写代码');
    expect(res.nextCursor).toBe('@DSH 助手 '.length);
  });

  it('仅替换最近一个半截 @，保留更早的 @成员', () => {
    const text = '@A 和 @B';
    const res = insertMentionAtCursor(text, text.length, 'C');
    expect(res.nextText).toBe('@A 和 @C ');
  });

  it('名字自带 @ 或光标越界时安全处理', () => {
    const r1 = insertMentionAtCursor('hi', 99, '@Bob');
    expect(r1.nextText).toBe('hi @Bob ');
    expect(r1.nextCursor).toBe('hi @Bob '.length);

    const r2 = insertMentionAtCursor('abc', -5, 'Bob');
    expect(r2.nextText).toBe('@Bob abc');
    expect(r2.nextCursor).toBe(5);
  });

  it('光标参数为空或 NaN 时追加到末尾', () => {
    expect(insertMentionAtCursor('你好', undefined, 'AI').nextText).toBe('你好 @AI ');
    expect(insertMentionAtCursor('你好', NaN, 'AI').nextText).toBe('你好 @AI ');
  });
});

describe('formatMobileTime', () => {
  const now = new Date(2026, 11, 22, 15, 30, 0); // 2026-12-22 15:30 local

  it('今天显示 HH:mm（补零）', () => {
    const iso = new Date(2026, 11, 22, 9, 5).toISOString();
    expect(formatMobileTime(iso, now)).toBe('09:05');
  });

  it('昨天显示 昨天 HH:mm（含跨午夜边界）', () => {
    const iso = new Date(2026, 11, 21, 23, 59).toISOString();
    expect(formatMobileTime(iso, now)).toBe('昨天 23:59');
    const midnightYesterday = new Date(2026, 11, 21, 0, 3).toISOString();
    expect(formatMobileTime(midnightYesterday, now)).toBe('昨天 00:03');
  });

  it('更早日期显示 M/D HH:mm', () => {
    const iso = new Date(2026, 10, 3, 8, 7).toISOString();
    expect(formatMobileTime(iso, now)).toBe('11/3 08:07');
  });

  it('非法或空时间返回空字符串', () => {
    expect(formatMobileTime('')).toBe('');
    expect(formatMobileTime('not-a-date', now)).toBe('');
    expect(formatMobileTime(null, now)).toBe('');
  });
});

describe('任务筛选与成员来源标签', () => {
  const tasks = [
    { id: '1', status: 'todo' },
    { id: '2', status: 'doing' },
    { id: '3', status: 'review' },
    { id: '4', status: 'done' },
    { id: '5', status: 'todo' },
  ];

  it('filterTasksByStatus 与 countTasksByStatus 正确统计', () => {
    expect(filterTasksByStatus(tasks, 'all')).toHaveLength(5);
    expect(filterTasksByStatus(tasks, 'todo').map((t) => t.id)).toEqual(['1', '5']);
    expect(filterTasksByStatus(tasks, 'review')).toHaveLength(1);
    expect(filterTasksByStatus(tasks, 'done')).toHaveLength(1);
    const counts = countTasksByStatus(tasks);
    expect(counts).toEqual({ all: 5, todo: 2, doing: 1, review: 1, done: 1 });
  });

  it('memberSourceLabel 明确区分演示角色与真实 CLI / API', () => {
    expect(memberSourceLabel({ source: 'demo', adapterType: 'demo' })).toBe('演示角色');
    expect(memberSourceLabel({ source: 'local', adapterType: 'dsh' })).toBe('CLI · dsh');
    expect(memberSourceLabel({ source: 'api', adapterType: 'openai' })).toBe('API · openai');
    expect(memberSourceLabel({ source: 'human' })).toBe('人类成员');
  });
});
