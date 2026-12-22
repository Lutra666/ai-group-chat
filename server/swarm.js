import { uid, now } from './db.js';

export const SWARM_ROLES = {
  scout: { label: '需求侦察兵', short: '侦察', match: /产品|需求|规划|经理|scout|pm/i, color: '#60A5FA', capabilities: ['需求洞察', '边界拆解'] },
  architect: { label: '架构参谋', short: '架构', match: /架构|设计|architect/i, color: '#38BDF8', capabilities: ['系统设计', '技术选型'] },
  builder: { label: '执行工匠', short: '实现', match: /研发|工程|开发|Codex|Forge|实现/i, color: '#A3E635', capabilities: ['方案落地', '代码实现'] },
  critic: { label: '红队挑刺官', short: '红队', match: /评审|挑刺|风险|红队|Sentry|质量/i, color: '#FB7185', capabilities: ['风险审查', '反例挖掘'] },
  tester: { label: '验收专家', short: '验收', match: /测试|验收|QA|test/i, color: '#C9A96A', capabilities: ['测试设计', '验收指标'] },
};

export function createSwarmManager({ store, orchestrator, broadcast }) {
  const swarms = new Map();

  function emit(swarm) {
    broadcast('swarm.updated', { swarm });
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
        member = all.find((m) => !assigned.has(m.id) && m.status !== 'offline' && !m.config?.swarmRole && spec.match.test(`${m.roleTitle} ${m.name}`));
        if (!member) {
          member = all.find((m) => !assigned.has(m.id) && m.status !== 'offline' && !m.config?.swarmRole && m.source !== 'demo');
        }
      }
      if (!member) {
        member = all.find((m) => !assigned.has(m.id) && m.config?.swarmRole === key);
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

  async function startSwarm({ roomId, goal, roles, useExisting = true }) {
    const room = store.getRoom(roomId);
    if (!room) throw new Error('房间不存在');
    const keys = (Array.isArray(roles) ? roles : []).filter((k) => SWARM_ROLES[k]).slice(0, 5);
    const chosen = keys.length ? keys : ['scout', 'architect', 'builder', 'critic'];
    const cleanGoal = String(goal || '').trim().slice(0, 2000);
    if (!cleanGoal) throw new Error('请输入蜂群目标');

    const resolved = resolveMembers(roomId, chosen, useExisting);
    const swarm = {
      id: uid('swarm'), roomId, goal: cleanGoal, status: 'running',
      bees: resolved.map(({ key, spec, member }) => ({
        key, role: spec.label, memberId: member.id, memberName: member.name,
        status: 'queued', output: '', durationMs: 0,
      })),
      summary: '', createdAt: now(),
    };
    swarms.set(swarm.id, swarm);
    emit(swarm);

    const group = defaultChannel(roomId);
    const sys = store.createMessage({
      roomId, channelId: group.id, authorMemberId: null, kind: 'system',
      content: `🐝 蜂群出动！目标：「${cleanGoal.slice(0, 50)}」—— ${resolved.map((r) => r.member.name).join('、')} 正在并行作业`,
      metadata: { swarmId: swarm.id },
    });
    broadcast('message.created', { message: sys });

    const startedAt = Date.now();
    const task = store.createTask({
      roomId, channelId: group.id, title: `蜂群协作：${cleanGoal.slice(0, 32)}`,
      description: `由 ${resolved.length} 只智能体并行处理：${cleanGoal}`, status: 'doing', priority: 'high',
    });
    broadcast('task.created', { task });

    void (async () => {
      await Promise.all(swarm.bees.map(async (bee) => {
        const member = store.getMember(bee.memberId);
        bee.status = 'running';
        emit(swarm);
        const t0 = Date.now();
        const rolePrompt = [
          `【蜂群并行任务】你是一只蜂群中的「${bee.role}」，请只从你的专业视角独立完成这一部分，不要替其他角色代劳。`,
          `【总目标】${cleanGoal}`,
          '要求：直接给出高密度、可执行的具体结论，300字以内，条理清晰（3-5个要点），不要寒暄。',
        ].join('\n');
        try {
          const res = await orchestrator.runMember(member, rolePrompt, {
            channelId: group.id, triggerType: 'swarm', silent: true, chainDepth: 0,
          });
          bee.output = res?.text || '';
          bee.status = res?.meta?.ok === false ? 'error' : 'done';
          bee.durationMs = res?.meta?.durationMs || (Date.now() - t0);
        } catch (e) {
          bee.status = 'error';
          bee.output = `执行失败：${e.message}`;
          bee.durationMs = Date.now() - t0;
        }
        emit(swarm);
      }));

      swarm.status = 'synthesizing';
      emit(swarm);
      const okBees = swarm.bees.filter((b) => b.output && b.status !== 'error');
      const lines = [
        `# 🐝 蜂群汇总报告`,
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
      swarm.summary = lines.join('\n');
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

  return {
    startSwarm,
    listSwarms: (roomId) => [...swarms.values()].filter((s) => !roomId || s.roomId === roomId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}
