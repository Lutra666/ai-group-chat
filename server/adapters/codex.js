import { runCli } from './cli.js';

export function buildCodexArgs(config = {}) {
  const sandbox = config.sandbox || 'read-only';
  const args = ['exec', '--skip-git-repo-check', '--json', '--sandbox', sandbox];
  if (config.model) args.push('-m', String(config.model));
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
  const res = await runCli({
    command: cfg.command || 'codex',
    args: buildCodexArgs(cfg),
    cwd: cfg.cwd,
    timeoutMs: cfg.timeoutMs || 180000,
    stdin: input,
    onOutput: onOutput ? (chunk, stream) => { if (stream === 'stdout') onOutput(chunk); } : undefined,
  });
  return {
    text: res.ok ? parseCodexJsonl(res.raw || res.text) : (res.text || '') + `\n[执行失败] ${res.error || '未知错误'}`,
    meta: { adapter: 'codex', ok: res.ok, exitCode: res.exitCode, durationMs: res.durationMs },
  };
}
