import { describe, expect, it } from 'vitest';
import { insertMentionAtCursor } from '../src/lib/mentions.ts';

describe('insertMentionAtCursor', () => {
  it('空输入框插入 @名称 并返回光标位置', () => {
    const r = insertMentionAtCursor('', 0, 'Atlas');
    expect(r.nextText).toBe('@Atlas ');
    expect(r.nextCursor).toBe(7);
  });

  it('在已有文本末尾插入时自动补空格', () => {
    const r = insertMentionAtCursor('帮我评审一下', 6, 'Atlas');
    expect(r.nextText).toBe('帮我评审一下 @Atlas ');
    expect(r.nextCursor).toBe(r.nextText.length);
  });

  it('在光标处插入并保留后续文本', () => {
    const r = insertMentionAtCursor('请评估一下', 1, 'Atlas');
    expect(r.nextText).toBe('请 @Atlas 评估一下');
    expect(r.nextCursor).toBe('请 @Atlas '.length);
  });

  it('替换光标前未完成的 @ 输入而不是重复拼接', () => {
    const r = insertMentionAtCursor('你好 @At', 7, 'Atlas');
    expect(r.nextText).toBe('你好 @Atlas ');
    expect(r.nextCursor).toBe('你好 @Atlas '.length);
  });

  it('名称前多余 @ 与空白会被清理，空名称回退为 @all', () => {
    expect(insertMentionAtCursor('', 0, '@@DSH 助手').nextText).toBe('@DSH 助手 ');
    expect(insertMentionAtCursor('', 0, '   ').nextText).toBe('@all ');
  });

  it('光标越界会被限制在合法范围', () => {
    expect(insertMentionAtCursor('abc', 99, 'Nora').nextText).toBe('abc @Nora ');
    expect(insertMentionAtCursor('abc', -5, 'Nora').nextText).toBe('@Nora abc');
  });
});
