import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { runCli } from './cli.js';

export function resolveQoderScript(config = {}) {
  if (config.script && fs.existsSync(config.script)) return config.script;
  const candidates = [
    path.join(os.homedir(), '.nexus-tools', 'node_modules', '@qodercn-ai', 'qoderclicn', 'bundle', 'qoderclicn.js'),
    path.join(os.homedir(), '.nexus-tools', 'node_modules', '@qoder-ai', 'qodercli', 'bundle', 'qodercli.js'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

export function buildQoderArgs(config = {}, prompt = '') {
  const script = resolveQoderScript(config);
  const args = [script || config.script || 'qoderclicn', '-p', '--tools', ''];
  if (config.model) args.push('-m', String(config.model));
  if (script) return args.concat(String(prompt));
  return ['-p', '--tools', '', ...(config.model ? ['-m', String(config.model)] : []), String(prompt)];
}

export function parseQoderText(raw = '') {
  return String(raw).replace(/\u001b\[[0-9;]*m/g, '').trim();
}

export async function runQoder(member, prompt, context = {}, onOutput) {
  const cfg = member.config || {};
  const script = resolveQoderScript(cfg);
  const full = `${context.systemPrompt || ''}\n\n${prompt}`.trim();
  const args = buildQoderArgs({ ...cfg, script }, full);
  const res = await runCli({
    command: script ? process.execPath : (cfg.command || 'qoderclicn'),
    args,
    cwd: cfg.cwd,
    timeoutMs: cfg.timeoutMs || 120000,
    signal: context.signal,
    onOutput: onOutput ? (chunk, stream) => { if (stream === 'stdout') onOutput(chunk); } : undefined,
  });
  const text = parseQoderText(res.text || '');
  return {
    text: res.ok ? text : `Qoder CLI 执行失败（如提示未登录需先运行 qoderclicn login）：${res.error || text}`,
    meta: { adapter: 'qoder', ok: res.ok && !/Not logged in/.test(text), durationMs: res.durationMs },
  };
}
