import { describe, it, expect } from 'vitest';
import { buildDshArgs } from '../server/adapters/dsh.js';
import { buildQoderArgs, parseQoderText } from '../server/adapters/qoder.js';

describe('DSH and Qoder CN adapters', () => {
  it('builds dsh headless args with prompt as a single safe argument', () => {
    const args = buildDshArgs({}, '你好; rm -rf /');
    expect(args[0]).toBe('--profile');
    expect(args[1]).toBe('headless');
    expect(args[args.length - 1]).toBe('你好; rm -rf /');
  });

  it('builds qoder print args and strips ANSI escape codes', () => {
    const args = buildQoderArgs({ model: 'qwen3' }, '你好');
    expect(args).toContain('-p');
    expect(args).toContain('--tools');
    expect(args[args.length - 1]).toBe('你好');
    expect(parseQoderText('\u001b[31mNot logged in\u001b[0m')).toBe('Not logged in');
  });
});
