import { runCodex } from './codex.js';
import { runClaude } from './claude.js';
import { runCustom } from './custom.js';
import { runOpenAI } from './openai.js';
import { runDemo } from './demo.js';
import { runDsh } from './dsh.js';
import { runQoder } from './qoder.js';
import { runCli, detectLocalAgents } from './cli.js';

async function runWebhook(member, prompt, context = {}) {
  if (!member.webhookUrl) return { text: 'Webhook 地址未配置', meta: { ok: false } };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), member.config?.timeoutMs || 60000);
  try {
    const signal = context.signal ? AbortSignal.any([controller.signal, context.signal]) : controller.signal;
    const res = await fetch(member.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(member.config?.webhookToken ? { Authorization: `Bearer ${member.config.webhookToken}` } : {}) },
      body: JSON.stringify({ event: 'invoke', member: { id: member.id, name: member.name, roleTitle: member.roleTitle }, prompt, context }),
      signal,
    });
    if (!res.ok) return { text: `Webhook 返回 HTTP ${res.status}`, meta: { ok: false } };
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('json')) {
      const data = await res.json();
      return { text: String(data.text ?? data.reply ?? data.output ?? JSON.stringify(data)), meta: { ok: true, adapter: 'webhook' } };
    }
    return { text: await res.text(), meta: { ok: true, adapter: 'webhook' } };
  } catch (e) {
    return { text: `Webhook 调用失败：${e.message}`, meta: { ok: false, error: e.message } };
  } finally {
    clearTimeout(timer);
  }
}

export function buildSystemPrompt(member, context = {}) {
  const identityAndRules = [
    `你是 AI 群聊「${context.room?.name || 'NEXUS 群聊'}」中的成员「${member.name}」，角色定位：${member.roleTitle || '智能协作者'}。`,
    member.config?.persona || '',
    context.room?.topic ? `当前群主题：${context.room.topic}。` : '',
    '协作规则：1) 像同事在飞书/QQ群里发言一样简洁直接，重点前置，避免客套与复述；2) 需要别人配合时明确写出 @成员名；3) 不要冒充其他成员，只代表你自己发言；4) 输出使用简洁 Markdown，代码给关键片段。',
  ].filter(Boolean).join('\n');

  const sections = [identityAndRules];
  if (context.memoryText) sections.push(`【群共享记忆】\n${String(context.memoryText).trim()}`);
  if (context.taskText) sections.push(`【当前未完成任务】\n${context.taskText}`);
  if (context.history?.length) {
    const lines = context.history.map((h) => {
      const speaker = h.name || h.author?.name || '成员';
      const role = h.roleTitle || h.author?.roleTitle || '';
      const selfTag = h.isSelf || (member.id && h.authorMemberId === member.id) ? '（我）' : '';
      return `${speaker}${role ? `(${role})` : ''}${selfTag}：${String(h.content || '').slice(0, 700)}`;
    });
    sections.push(`【最近群聊记录】\n${lines.join('\n')}`);
  }
  if (context.directive) sections.push(`【本轮回复要求】\n${context.directive}`);
  return sections.join('\n\n');
}

export async function invokeAgent(member, prompt, context = {}, onToken) {
  const ctx = { ...context, systemPrompt: context.systemPrompt || buildSystemPrompt(member, context) };
  switch (member.adapterType) {
    case 'codex': return runCodex(member, prompt, ctx, onToken);
    case 'claude': return runClaude(member, prompt, ctx, onToken);
    case 'openai': return runOpenAI(member, prompt, ctx, onToken);
    case 'webhook': return runWebhook(member, prompt, ctx);
    case 'custom': return runCustom(member, prompt, ctx, onToken);
    case 'dsh': return runDsh(member, prompt, ctx, onToken);
    case 'qoder': return runQoder(member, prompt, ctx, onToken);
    case 'demo': default: return runDemo(member, prompt, ctx, onToken);
  }
}

export { detectLocalAgents, runCli };
