import { runCli } from './cli.js';

export function buildDshArgs(config = {}, prompt = '') {
  return ['--profile', config.profile || 'headless', String(prompt)];
}

export async function runDsh(member, prompt, context = {}, onOutput) {
  const cfg = member.config || {};
  const full = `${context.systemPrompt || ''}\n\n${prompt}`.trim();
  const res = await runCli({
    command: cfg.command || 'dsh',
    args: buildDshArgs(cfg, full),
    cwd: cfg.cwd,
    timeoutMs: cfg.timeoutMs || 180000,
    maxOutput: 256000,
    signal: context.signal,
    onOutput: onOutput ? (chunk, stream) => { if (stream === 'stdout') onOutput(chunk); } : undefined,
  });
  return {
    text: res.ok ? res.text : `DSH 执行失败：${res.error || '未知错误'}`,
    meta: { adapter: 'dsh', ok: res.ok, exitCode: res.exitCode, durationMs: res.durationMs },
  };
}
