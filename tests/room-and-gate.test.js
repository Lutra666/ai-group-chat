import { describe, expect, it } from 'vitest';
import { parseInviteInput } from '../src/utils/invite';

describe('parseInviteInput', () => {
  it('normalizes lowercase nx- pure invite code', () => {
    expect(parseInviteInput('  nx-888888 ')).toEqual({ ok: true, code: 'NX-888888', origin: null });
  });

  it('parses full invite URL and extracts code and origin', () => {
    const res = parseInviteInput('http://10.0.0.5:8787/join/nx-abc123');
    expect(res).toEqual({ ok: true, code: 'NX-ABC123', origin: 'http://10.0.0.5:8787' });
  });

  it('parses invite code from query parameter ?invite=', () => {
    const res = parseInviteInput('https://example.com/join?invite=NX-TEST99');
    expect(res).toEqual({ ok: true, code: 'NX-TEST99', origin: 'https://example.com' });
  });

  it('rejects empty input', () => {
    const res = parseInviteInput('   ');
    expect(res.ok).toBe(false);
    expect(res.error).toBe('请输入邀请码或邀请链接');
  });

  it('rejects invalid characters and bad URLs', () => {
    expect(parseInviteInput('NX-88!!').ok).toBe(false);
    expect(parseInviteInput('中文邀请码').ok).toBe(false);
    expect(parseInviteInput('ab').ok).toBe(false);
    expect(parseInviteInput('http://[bad-url').ok).toBe(false);
    expect(parseInviteInput('http://10.0.0.5:8787/join/!!').ok).toBe(false);
  });
});
