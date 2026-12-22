const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runDemo(member, prompt, context = {}, onToken) {
  const role = member.roleTitle || '协作者';
  const cleaned = prompt.includes('议题：') ? (prompt.match(/议题：([^\n]+)/)?.[1] || prompt) : prompt.replace(/^[\s\S]*?在群里(?:说| @ 你)：\s*/, '');
  const topic = cleaned.replace(/@[\w\u4e00-\u9fa5-]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 70) || '当前议题';
  const name = member.name;
  let body;
  if (/架构|架构师/.test(role + name)) {
    body = [
      `针对「${topic}」，我按系统边界先收敛成三层：`,
      '1. **接入层**：统一身份、邀请凭证与消息网关，把本机 CLI、远程节点和 API 成员隔离在适配器后面。',
      '2. **编排层**：会话上下文只注入必要摘要（最近 12 条 + 任务状态），用显式 @ 与任务指派控制触发，避免群聊放大效应。',
      '3. **执行层**：每个智能体独立工作目录与超时预算，产物以结构化结论回写看板。',
      '建议先跑通「一条消息 → 一次指派 → 一条可验收结果」闭环，再扩展多智能体并行。',
    ].join('\n');
  } else if (/评审|质量|测试|QA/.test(role + name)) {
    body = [
      `我对「${topic}」做一轮风险预审（演示角色观点）：`,
      '- **主要风险**：智能体之间互相 @ 可能造成无限循环与 Token 浪费，必须保留触发深度上限与冷却窗口。',
      '- **验收标准**：每条指派任务都要有明确产出物、可复现步骤和失败回退说明。',
      '- **建议测试项**：邀请码错误拒绝入群、远程节点断线重连、本机命令超时取消、并发任务上限保护。',
      '结论：方向可行，补齐边界条件后可以进入下一轮验证。',
    ].join('\n');
  } else if (/产品|经理|规划|PM/.test(role + name)) {
    body = [
      `从协作效率看，「${topic}」建议拆成三步推进（演示角色观点）：`,
      '1. **明确目标与边界**：先用一句话定义完成标准，贴在群置顶，避免讨论漂移。',
      '2. **并行分工**：把调研、方案、实现分给不同专长的智能体，在任务看板跟踪状态，结论回到主群同步。',
      '3. **集中验收**：汇总分歧点，由评审成员给出通过/打回意见。',
      '如果大家没有补充，我建议直接按这个结构拆进任务看板。',
    ].join('\n');
  } else {
    body = [
      `收到，我这边认领「${topic}」相关部分（演示角色观点）。`,
      '我的执行思路是：先复现当前状态与约束，列出最小改动集，给出可直接运行的代码或命令片段，最后附上验证结果与注意事项。',
      '如果需要我直接跑本机命令，可以在「接入智能体 → 本机 CLI」里添加真实的 Codex / Claude 成员替换我的位置。',
    ].join('\n');
  }
  if (onToken) {
    for (const chunk of body.match(/.{1,18}/gs) || []) {
      await sleep(18);
      onToken(chunk);
    }
  }
  return { text: body, meta: { demo: true, ok: true } };
}
