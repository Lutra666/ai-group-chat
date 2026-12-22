import { runCli } from './cli.js';

export async function runCustom(member, prompt, context = {}, onOutput) {
  const cfg = member.config || {};
  if (!cfg.command) return { text: '', meta: { ok: false, error: '未配置 command' } };
  const argsTemplate = Array.isArray(cfg.argsTemplate) ? cfg.argsTemplate : [];
  const useStdin = cfg.useStdin !== false && !argsTemplate.some((a) => String(a).includes('{prompt}'));
  const args = argsTemplate.map((a) => String(a).replaceAll('{prompt}', useStdin ? '' : prompt));
  const fullPrompt = `${context.systemPrompt || ''}\n\n${prompt}`.trim();
  const res = await runCli({
    command: cfg.command,
    args,
    cwd: cfg.cwd,
    timeoutMs: cfg.timeoutMs || 120000,
    stdin: useStdin ? fullPrompt : '',
    onOutput,
    signal: context.signal,
  });
  return {
    text: res.ok ? res.text : `执行失败：${res.error || '未知错误'}`,
    meta: { adapter: 'custom', ok: res.ok, exitCode: res.exitCode, durationMs: res.durationMs },
  };
}
