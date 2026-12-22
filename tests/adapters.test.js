import { describe, it, expect } from 'vitest';
import { runCli } from '../server/adapters/cli.js';
import { buildCodexArgs, parseCodexJsonl } from '../server/adapters/codex.js';
import { buildClaudeArgs, parseClaudeOutput } from '../server/adapters/claude.js';
import { invokeAgent } from '../server/adapters/index.js';

describe('agent adapters', () => {
  it('builds safe Codex args with read-only sandbox by default', () => {
    const args = buildCodexArgs({});
    expect(args).toContain('--sandbox');
    expect(args[args.indexOf('--sandbox') + 1]).toBe('read-only');
    expect(args[args.length - 1]).toBe('-');
    const rw = buildCodexArgs({ sandbox: 'workspace-write', model: 'gpt-5' });
    expect(rw).toContain('workspace-write');
    expect(rw).toContain('gpt-5');
  });

  it('parses Codex JSONL events and Claude JSON output', () => {
    const raw = '{"type":"thread.started"}\n{"type":"item.completed","item":{"type":"agent_message","text":"方案A"}}\n{"type":"item.completed","item":{"type":"agent_message","text":"最终结论"}}';
    expect(parseCodexJsonl(raw)).toBe('最终结论');
    expect(parseClaudeOutput('{"type":"result","result":"Claude回复"}')).toBe('Claude回复');
    expect(buildClaudeArgs()).toContain('-p');
  });

  it('runs child process without shell and passes prompt via stdin', async () => {
    const res = await runCli({
      command: process.execPath,
      args: ['-e', "process.stdout.write('echo:'+require('fs').readFileSync(0,'utf8'))"],
      stdin: '安全;$(touch hack)',
      timeoutMs: 8000,
    });
    expect(res.ok).toBe(true);
    expect(res.text).toBe('echo:安全;$(touch hack)');
  });

  it('handles non-zero exit and timeout cleanly', async () => {
    const bad = await runCli({ command: process.execPath, args: ['-e', 'process.exit(3)'], timeoutMs: 5000 });
    expect(bad.ok).toBe(false);
    expect(bad.exitCode).toBe(3);
    const slow = await runCli({ command: process.execPath, args: ['-e', 'setTimeout(()=>{},5000)'], timeoutMs: 300 });
    expect(slow.ok).toBe(false);
    expect(slow.error).toMatch(/超时/);
  });

  it('invokes demo and custom adapters through unified invokeAgent', async () => {
    const demo = await invokeAgent(
      { name: 'Atlas', roleTitle: '架构师', adapterType: 'demo' },
      '请给出模块拆分方案',
      { room: { name: '研发群' }, history: [] },
    );
    expect(demo.text.length).toBeGreaterThan(20);
    expect(demo.meta.demo).toBe(true);

    const custom = await invokeAgent(
      { name: 'Echo', adapterType: 'custom', config: { command: process.execPath, argsTemplate: ['-e', 'process.stdout.write("ok")'], useStdin: false } },
      'hi',
      {},
    );
    expect(custom.text).toBe('ok');
  });
});
