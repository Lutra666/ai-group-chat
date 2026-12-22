import { runCli } from './cli.js';

export function buildClaudeArgs(config = {}) {
  const args = ['-p', '--output-format', 'json'];
  if (config.model) args.push('--model', String(config.model));
  if (config.allowedTools) args.push('--allowedTools', String(config.allowedTools));
  return args;
}

export function parseClaudeOutput(raw = '') {
  try {
    const obj = JSON.parse(raw);
    if (typeof obj.result === 'string') return obj.result;
  } catch {}
  return raw.trim();
}

export async function runClaude(member, prompt, context = {}, onOutput) {
  const cfg = member.config || {};
  const input = `${context.systemPrompt || ''}\n\n${prompt}`.trim();
  const res = await runCli({
    command: cfg.command || 'claude',
    args: buildClaudeArgs(cfg),
    cwd: cfg.cwd,
    timeoutMs: cfg.timeoutMs || 180000,
    stdin: input,
    signal: context.signal,
  });
  onOutput?.('');
  return {
    text: res.ok ? parseClaudeOutput(res.text) : `执行失败：${res.error || '未知错误'}\n${res.stderr || ''}`,
    meta: { adapter: 'claude', ok: res.ok, exitCode: res.exitCode, durationMs: res.durationMs },
  };
}
