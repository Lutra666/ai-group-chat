import { runCli } from './cli.js';

export function buildCodexArgs(config = {}) {
  const sandbox = config.sandbox || 'read-only';
  const args = ['exec', '--skip-git-repo-check', '--json', '--sandbox', sandbox];
  if (config.model) args.push('-m', String(config.model));
  if (config.reasoningEffort) args.push('-c', `model_reasoning_effort="${config.reasoningEffort}"`);
  args.push('-');
  return args;
}

export function parseCodexJsonl(raw = '') {
  let text = '';
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.startsWith('{')) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (obj.type === 'item.completed' && obj.item?.type === 'agent_message' && obj.item.text) {
        text = obj.item.text;
      } else if (obj.type === 'response.output_text.done' && obj.text) {
        text = obj.text;
      } else if (obj.msg?.type === 'agent_message' && obj.msg.message) {
        text = obj.msg.message;
      }
    } catch {}
  }
  return text || raw.trim().slice(0, 8000);
}

export async function runCodex(member, prompt, context = {}, onOutput) {
  const cfg = member.config || {};
  const input = `${context.systemPrompt || ''}\n\n${prompt}`.trim();
  const opts = {
    command: cfg.command || 'codex',
    cwd: cfg.cwd,
    timeoutMs: cfg.timeoutMs || 180000,
    stdin: input,
    signal: context.signal,
    onOutput: onOutput ? (chunk, stream) => { if (stream === 'stdout') onOutput(chunk); } : undefined,
  };
  let res = await runCli({ ...opts, args: buildCodexArgs(cfg) });
  const errText = [res.error, res.stderr, res.raw, res.text].filter(Boolean).join('\n');
  if (!res.ok && !context.signal?.aborted && /unknown variant|model_reasoning_effort|config\.toml/i.test(errText)) {
    const base = buildCodexArgs({ ...cfg, reasoningEffort: undefined });
    const retryArgs = [...base.slice(0, -1), '-c', 'model_reasoning_effort="high"', ...base.slice(-1)];
    res = await runCli({ ...opts, args: retryArgs });
  }
  return {
    text: res.ok ? parseCodexJsonl(res.raw || res.text) : (res.text || '') + `\n[执行失败] ${res.error || '未知错误'}`,
    meta: { adapter: 'codex', ok: res.ok, exitCode: res.exitCode, durationMs: res.durationMs },
  };
}
