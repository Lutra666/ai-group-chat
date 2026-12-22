import { uid, now } from './db.js';
import { invokeAgent } from './adapters/index.js';

export const SWARM_ROLES = {
  scout: { label: '需求侦察兵', short: '侦察', match: /产品|需求|规划|经理|scout|pm/i, color: '#60A5FA', capabilities: ['需求洞察', '边界拆解'] },
  architect: { label: '架构参谋', short: '架构', match: /架构|设计|architect/i, color: '#38BDF8', capabilities: ['系统设计', '技术选型'] },
  builder: { label: '执行工匠', short: '实现', match: /研发|工程|开发|Codex|Forge|实现/i, color: '#A3E635', capabilities: ['方案落地', '代码实现'] },
  critic: { label: '红队挑刺官', short: '红队', match: /评审|挑刺|风险|红队|Sentry|质量/i, color: '#FB7185', capabilities: ['风险审查', '反例挖掘'] },
  tester: { label: '验收专家', short: '验收', match: /测试|验收|QA|test/i, color: '#C9A96A', capabilities: ['测试设计', '验收指标'] },
};

function memoryTextFor(store, roomId) {
  try {
    const mem = store.getSetting?.(`room_memory:${roomId}`);
    if (!mem) return '';
    if (typeof mem === 'string') return mem;
    const lines = [];
    if (mem.announcement) lines.push(`群公告：${mem.announcement}`);
    if (Array.isArray(mem.facts) && mem.facts.length) {
      lines.push('群共享事实：');
      for (const f of mem.facts) lines.push(`- ${typeof f === 'string' ? f : (f.text || f.content || JSON.stringify(f))}`);
    }
    return lines.join('\n');
  } catch {
    return '';
  }
}

function withTimeout(promise, ms, label = '调用超时') {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label)), ms);
      timer.unref?.();
    }),
  ]).finally(() => clearTimeout(timer));
}

function extractText(res) {
  if (typeof res === 'string') return res;
  return String(res?.text ?? '');
}

export function createSwarmManager({ store, orchestrator, broadcast, invokeDirect = invokeAgent }) {
  const swarms = new Map();

  function emit(swarm) {
    broadcast('swarm.updated', { swarm });
  }

  function pruneSwarms() {
    if (swarms.size <= 60) return;
    const inactive = [...swarms.values()]
      .filter((s) => s.status !== 'running' && s.status !== 'synthesizing')
      .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
    for (const item of inactive) {
      if (swarms.size <= 60) break;
      swarms.delete(item.id);
    }
  }

  function defaultChannel(roomId) {
    return store.listChannels(roomId).find((c) => c.kind === 'group');
  }

  function resolveMembers(roomId, keys, useExisting) {
    const assigned = new Set();
    const all = store.listMembers(roomId).filter((m) => m.source !== 'human');
    const result = [];
    for (const key of keys) {
      const spec = SWARM_ROLES[key];
      let member = null;
      if (useExisting !== false) {
        member = all.find((m) => !assigned.has(m.id) && m.status !== 'offline' && !m.config?.swarmRole && !m.config?.virtualEngine && spec.match.test(`${m.roleTitle} ${m.name}`));
        if (!member) {
          member = all.find((m) => !assigned.has(m.id) && m.status !== 'offline' && !m.config?.swarmRole && !m.config?.virtualEngine && m.source !== 'demo');
        }
      }
      if (!member) {
        member = all.find((m) => !assigned.has(m.id) && m.config?.swarmRole === key && !m.config?.virtualEngine);
      }
      if (!member) {
        member = store.createMember({
          roomId, name: `蜂群·${spec.short}`, roleTitle: spec.label, source: 'demo', adapterType: 'demo',
          avatarColor: spec.color, status: 'online', capabilities: spec.capabilities,
          config: { swarmRole: key, swarmWorker: true },
        });
        broadcast('member.updated', { member, created: true });
      } else if (member.status === 'offline') {
        member = store.updateMember(member.id, { status: 'online' });
        broadcast('member.updated', { member });
      }
      assigned.add(member.id);
      result.push({ key, spec, member });
    }
    return result;
  }

  function resolveDshMembers(roomId, keys) {
    const result = [];
    const existing = store.listMembers(roomId).filter((m) => m.config?.virtualEngine);
    for (const key of keys) {
      const spec = SWARM_ROLES[key];
      let member = existing.find((m) => m.config?.swarmRole === key && m.adapterType === 'dsh');
      if (!member) {
        member = store.createMember({
          roomId, name: `DSH·${spec.short}`, roleTitle: spec.label, source: 'demo', adapterType: 'dsh',
          avatarColor: spec.color, status: 'online', capabilities: spec.capabilities,
          config: { swarmRole: key, virtualEngine: true, profile: 'headless' },
        });
        existing.push(member);
        broadcast('member.updated', { member, created: true });
      }
      result.push({ key, spec, member, displayName: `DSH·${spec.short}` });
    }
    return result;
  }

  async function invokeEngine({ engine, room, group, member, prompt, channelId, taskId }) {
    const t0 = Date.now();
    if (engine === 'reuse') {
      const res = await orchestrator.runMember(member, prompt, {
        channelId: channelId || group.id, triggerType: 'swarm', silent: true, chainDepth: 0,
      });
      return {
        text: extractText(res),
        ok: res?.meta?.ok !== false,
        durationMs: res?.meta?.durationMs || (Date.now() - t0),
      };
    }

    const target = engine === 'dsh'
      ? { ...member, adapterType: 'dsh', config: { ...member.config, profile: member.config?.profile || 'headless' } }
      : member;
    let run = null;
    try {
      run = store.createRun?.({
        roomId: room.id, taskId, memberId: target.id || null,
        triggerType: 'swarm', status: 'running', prompt,
      }) || null;
    } catch { run = null; }

    try {
      const res = await invokeDirect(target, prompt, {
        room, history: [], memoryText: memoryTextFor(store, room.id),
      });
      const text = extractText(res);
      const ok = res?.meta?.ok !== false && Boolean(text.trim());
      const durationMs = Date.now() - t0;
      if (run) {
        try { store.updateRun?.(run.id, { status: ok ? 'done' : 'error', output: text, durationMs, finishedAt: now() }); } catch { /* ignore */ }
      }
      return { text, ok, durationMs };
    } catch (e) {
      if (run) {
        try { store.updateRun?.(run.id, { status: 'error', error: e.message, durationMs: Date.now() - t0, finishedAt: now() }); } catch { /* ignore */ }
      }
      throw e;
    }
  }

  async function startSwarm({
    roomId, goal, roles, useExisting = true, engine = 'reuse',
    openaiConfig = null, crossReview = false,
  } = {}) {
    const room = store.getRoom(roomId);
    if (!room) throw new Error('房间不存在');
    if (!['reuse', 'dsh', 'openai'].includes(engine)) throw new Error(`不支持的蜂群引擎：${engine}`);
    const cleanOpenAI = engine === 'openai'
      ? {
          baseUrl: String(openaiConfig?.baseUrl || '').trim(),
          apiKey: openaiConfig?.apiKey || '',
          model: String(openaiConfig?.model || '').trim(),
        }
      : null;
    if (engine === 'openai' && !cleanOpenAI.model) throw new Error('请填写蜂群 OpenAI 模型名称');

    const keys = (Array.isArray(roles) ? roles : []).filter((k) => SWARM_ROLES[k]).slice(0, 5);
    const chosen = keys.length ? keys : ['scout', 'architect', 'builder', 'critic'];
    const cleanGoal = String(goal || '').trim().slice(0, 2000);
    if (!cleanGoal) throw new Error('请输入蜂群目标');

    let resolved;
    if (engine === 'dsh') {
      resolved = resolveDshMembers(roomId, chosen).map((r) => ({ ...r, virtualName: r.displayName }));
    } else if (engine === 'openai') {
      resolved = chosen.map((key) => {
        const spec = SWARM_ROLES[key];
        return {
          key, spec,
          member: {
            id: `virtual_openai_${key}`, name: `蜂群·${spec.short}`, roleTitle: spec.label,
            adapterType: 'openai', config: { ...cleanOpenAI },
          },
          virtual: true,
        };
      });
    } else {
      resolved = resolveMembers(roomId, chosen, useExisting);
    }

    const swarm = {
      id: uid('swarm'), roomId, goal: cleanGoal, engine,
      crossReview: Boolean(crossReview), phase: 'draft', status: 'running',
      bees: resolved.map(({ key, spec, member, virtual, virtualName }) => ({
        key, role: spec.label, memberId: member.id,
        memberName: virtualName || member.name, engine,
        status: 'queued', output: '', draft: '', reviewNote: '', durationMs: 0,
        ...(virtual ? { virtual: true } : {}),
      })),
      summary: '', createdAt: now(),
    };
    swarms.set(swarm.id, swarm);
    pruneSwarms();
    emit(swarm);

    const group = defaultChannel(roomId);
    const sys = store.createMessage({
      roomId, channelId: group.id, authorMemberId: null, kind: 'system',
      content: `已启动并行协作（${resolved.length} 个角色），完成后自动汇总：「${cleanGoal.slice(0, 50)}」`,
      metadata: { swarmId: swarm.id },
    });
    broadcast('message.created', { message: sys });

    const startedAt = Date.now();
    const task = store.createTask({
      roomId, channelId: group.id, title: `蜂群协作：${cleanGoal.slice(0, 32)}`,
      description: `由 ${swarm.bees.length} 只智能体并行处理：${cleanGoal}`, status: 'doing', priority: 'high',
    });
    broadcast('task.created', { task });

    void (async () => {
      // 阶段一：并行初稿
      await Promise.all(swarm.bees.map(async (bee, idx) => {
        const member = engine === 'reuse' ? store.getMember(bee.memberId) : resolved[idx].member;
        bee.status = 'running';
        emit(swarm);
        const rolePrompt = [
          `【蜂群并行任务】你是一只蜂群中的「${bee.role}」，请只从你的专业视角独立完成这一部分，不要替其他角色代劳。`,
          `【总目标】${cleanGoal}`,
          '要求：直接给出高密度、可执行的具体结论，300字以内，条理清晰（3-5个要点），不要寒暄。',
        ].join('\n');
        try {
          const res = await invokeEngine({ engine, room, group, member, prompt: rolePrompt, taskId: task.id });
          bee.output = res.text;
          bee.status = !res.ok ? 'error' : 'done';
          bee.durationMs = res.durationMs;
        } catch (e) {
          bee.status = 'error';
          bee.output = `执行失败：${e.message}`;
          bee.durationMs = 0;
        }
        bee.draft = bee.status === 'done' ? bee.output : '';
        emit(swarm);
      }));

      // 阶段二：交叉互评与修订（单蜂失败保留初稿，不阻断整体）
      const okDraftBees = swarm.bees.filter((b) => b.status === 'done' && b.draft);
      let reviewed = false;
      if (crossReview && okDraftBees.length >= 2) {
        swarm.phase = 'review';
        swarm.status = 'running';
        emit(swarm);
        reviewed = true;
        await Promise.all(okDraftBees.map(async (bee) => {
          const others = okDraftBees.filter((o) => o.key !== bee.key || o.memberId !== bee.memberId || o.role !== bee.role);
          const otherText = (others.length ? others : swarm.bees.filter((b) => b !== bee))
            .map((b) => `### ${b.role}（${b.memberName}）初稿：\n${(b.draft || b.output || '').slice(0, 600)}`)
            .join('\n\n');
          const reviewPrompt = [
            `【交叉互评与修订】你是蜂群中的「${bee.role}」。现在进入第二阶段：交叉互评。`,
            `【总目标】${cleanGoal}`,
            `【其他蜂初稿摘要】\n${otherText}`,
            `【你的初稿】\n${bee.draft}`,
            '任务：找出其他角色方案中的 2 个关键漏洞或盲区，吸收其合理之处，提出融合改进，并输出修订后的最终本角色方案。',
            '请严格按以下格式输出：\n【互评摘要】（200字内，列出他人漏洞与你的融合要点）\n【修订后方案】（你本角色的最终完整方案）',
          ].join('\n\n');
          try {
            const idx = swarm.bees.indexOf(bee);
            const member = engine === 'reuse' ? store.getMember(bee.memberId) : resolved[idx].member;
            const res = await withTimeout(
              invokeEngine({ engine, room, group, member, prompt: reviewPrompt, taskId: task.id }),
              90_000, '交叉互评超时',
            );
            if (res.ok && res.text.trim()) {
              const text = res.text.trim();
              const noteMatch = text.match(/【互评摘要】([\s\S]*?)(?=【修订后方案】|$)/);
              const finalMatch = text.match(/【修订后方案】([\s\S]*)/);
              bee.reviewNote = (noteMatch ? noteMatch[1].trim() : text).slice(0, 500);
              bee.output = finalMatch ? finalMatch[1].trim() : text;
            }
          } catch {
            // 互评失败或超时：保留初稿
            bee.reviewNote = bee.reviewNote || '';
            bee.output = bee.draft;
          }
          emit(swarm);
        }));
      }

      // 阶段三：蜂后汇总
      swarm.phase = 'synthesize';
      swarm.status = 'synthesizing';
      emit(swarm);
      const okBees = swarm.bees.filter((b) => b.output && b.status !== 'error');
      const lines = [
        `# 蜂群汇总报告`,
        `**目标**：${cleanGoal}`,
        `> ${swarm.bees.length} 只智能体并行完成（${okBees.length} 成功），总耗时 ${((Date.now() - startedAt) / 1000).toFixed(1)}s · 参与：${swarm.bees.map((b) => `${b.memberName}（${b.role}）`).join('、')}`,
        '',
        '## 跨角色综合行动建议',
        '1. **先收敛目标**：采用「侦察」结论界定核心场景与最小成功指标，一周内验证关键假设。',
        '2. **按架构路线搭骨架**：以「架构」给出的薄核心 + 可插拔外围作为底座，优先跑通单链路。',
        '3. **执行蜂并行落地**：按 M1 闭环 → M2 真实能力 → M3 体验交付三个里程碑推进。',
        '4. **红队与验收双闸门**：合入「红队」风险对策作为上线门禁，并以「验收」清单逐项核验。',
        '',
        '## 各蜂独立产出原文',
      ];
      for (const b of swarm.bees) {
        lines.push(`\n### ${b.role} · ${b.memberName}\n${b.output || '（该蜂未产出有效内容）'}`);
      }
      if (reviewed) {
        lines.push('\n---\n本报告经过 初稿 → 交叉互评 → 汇总 三阶段打磨');
      }
      swarm.summary = lines.join('\n');
      swarm.phase = 'done';
      swarm.status = 'done';
      swarm.finishedAt = now();
      emit(swarm);

      store.updateTask(task.id, { status: 'review', result: swarm.summary });
      broadcast('task.updated', { task: store.getTask(task.id) });

      const post = store.createMessage({
        roomId, channelId: group.id, authorMemberId: null, kind: 'chat',
        title: `蜂群汇总报告：${cleanGoal.slice(0, 20)}`, content: swarm.summary,
        metadata: { swarmId: swarm.id, swarmReport: true },
      });
      broadcast('message.created', { message: post });
    })().catch((e) => {
      swarm.status = 'error';
      swarm.summary = `蜂群执行异常：${e.message}`;
      emit(swarm);
    });

    return swarm;
  }

  function exportMarkdown(id) {
    const swarm = swarms.get(id);
    if (!swarm) return null;
    const ms = swarm.finishedAt ? Math.max(0, Date.parse(swarm.finishedAt) - Date.parse(swarm.createdAt)) : 0;
    const durationText = ms ? `${(ms / 1000).toFixed(2)} 秒（${ms} ms）` : '进行中 / 未知';
    const lines = [
      `# 蜂群 2.0 执行报告`,
      '',
      `- **蜂群 ID**：${swarm.id}`,
      `- **目标**：${swarm.goal}`,
      `- **状态**：${swarm.status}（阶段：${swarm.phase || '-'}）`,
      `- **执行引擎**：${swarm.engine || 'reuse'}${swarm.crossReview ? '（含交叉互评）' : ''}`,
      `- **用时**：${durationText}`,
      `- **创建时间**：${swarm.createdAt}`,
      `- **完成时间**：${swarm.finishedAt || '未完成'}`,
      '',
      '## 蜂后汇总报告',
      '',
      swarm.summary || '（暂无汇总）',
      '',
      '## 各蜂产出明细',
    ];
    for (const b of swarm.bees) {
      lines.push(`\n### ${b.role} · ${b.memberName}（${b.status}，${b.durationMs || 0} ms）`);
      if (b.reviewNote) lines.push(`\n**互评摘要**：${b.reviewNote}`);
      if (b.draft && b.draft !== b.output) lines.push(`\n<details><summary>初稿</summary>\n\n${b.draft}\n\n</details>`);
      lines.push(`\n**最终产出**：\n\n${b.output || '（无）'}`);
    }
    return lines.join('\n');
  }

  function toTasks(id) {
    const swarm = swarms.get(id);
    if (!swarm) throw new Error('蜂群记录不存在');
    if (Array.isArray(swarm.exportedTaskIds) && swarm.exportedTaskIds.length) {
      const existing = swarm.exportedTaskIds.map((tid) => store.getTask(tid)).filter(Boolean);
      if (existing.length) return existing;
    }
    const group = defaultChannel(swarm.roomId);
    const channelId = group?.id || null;

    let items = [];
    const summary = swarm.summary || '';
    const secMatch = summary.match(/##\s*跨角色综合行动建议([\s\S]*?)(?:\n##\s|$)/);
    if (secMatch) {
      const section = secMatch[1];
      for (const line of section.split('\n')) {
        const m = line.match(/^\s*(?:\d+\s*[.、)]|[-*•])\s+(.+?)\s*$/);
        if (m && m[1]) {
          const clean = m[1].replace(/\*\*/g, '').trim();
          if (clean) items.push({ title: clean.slice(0, 60), detail: clean });
        }
        if (items.length >= 5) break;
      }
    }
    if (!items.length) {
      items = swarm.bees
        .filter((b) => b.status === 'done' && b.output)
        .map((b) => ({
          title: `落实${b.role}建议：${swarm.goal.slice(0, 20)}`.slice(0, 60),
          detail: `${b.role}方案要点：\n${(b.output || '').slice(0, 600)}`,
        }))
        .slice(0, 5);
    }

    const tasks = items.map((item) => {
      const task = store.createTask({
        roomId: swarm.roomId,
        channelId,
        title: item.title,
        description: `来源：蜂群报告 ${swarm.id}「跨角色综合行动建议」\n总目标：${swarm.goal}\n\n行动详情：${item.detail}`,
        priority: 'medium',
      });
      broadcast('task.created', { task });
      return task;
    });
    swarm.exportedTaskIds = tasks.map((t) => t.id);
    return tasks;
  }

  return {
    startSwarm,
    exportMarkdown,
    toTasks,
    listSwarms: (roomId) => [...swarms.values()].filter((s) => !roomId || s.roomId === roomId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}
