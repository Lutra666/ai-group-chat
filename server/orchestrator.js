import { invokeAgent, buildSystemPrompt } from './adapters/index.js';
import { getRoomMemory, formatMemoryPrompt } from './memory.js';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseMentions(content = '', members = []) {
  const text = String(content);
  const bots = members.filter((m) => m.source !== 'human');
  if (/(?:^|\s)@(all|所有人|全体)(?=$|\s|[，。！？,.!?：:])/i.test(text)) return bots;
  const hits = [];
  const seen = new Set();
  const sorted = [...members].sort((a, b) => b.name.length - a.name.length);
  for (const m of sorted) {
    if (m.source === 'human' || seen.has(m.id)) continue;
    const re = new RegExp(`@${escapeRe(m.name)}(?=$|[\\s，。！？,.!?：:；;、\\n])`, 'i');
    if (re.test(text)) { seen.add(m.id); hits.push(m); }
  }
  return hits.sort((a, b) => {
    const ia = text.toLowerCase().indexOf(`@${a.name.toLowerCase()}`);
    const ib = text.toLowerCase().indexOf(`@${b.name.toLowerCase()}`);
    return ia - ib;
  });
}

export function shouldTriggerFocus(member, message, opts = {}) {
  if (member.source === 'human' || (member.status === 'offline' && member.adapterType !== 'bridge')) return false;
  if (message.authorMemberId === member.id) return false;
  const chainDepth = opts.chainDepth ?? message.metadata?.chainDepth ?? 0;
  const meta = message.metadata || {};
  if (Array.isArray(meta.targetMemberIds) && meta.targetMemberIds.includes(member.id)) return chainDepth < 3;

  const knownAuthor = opts.allMembers?.find((m) => m.id === message.authorMemberId);
  const authorSource = opts.authorSource ?? message.metadata?._authorSource ?? knownAuthor?.source ?? (chainDepth > 0 ? 'agent' : 'human');
  const authorIsHuman = authorSource === 'human';
  const nameRe = new RegExp(`@${escapeRe(member.name)}(?=$|[\\s，。！？,.!?：:；;、\\n])`, 'i');
  const allRe = /(?:^|\s)@(all|所有人)(?=$|\s|[，。！？,.!?])/i;
  if (authorIsHuman) {
    return nameRe.test(message.content) || allRe.test(message.content);
  }
  if (chainDepth >= 2) return false;
  return nameRe.test(message.content) && !allRe.test(message.content);
}

export function createOrchestrator({ store, broadcast, externalRunner, invoke = invokeAgent, logger = console, getExtraContext, toolGateway }) {
  let activeCount = 0;
  const MAX_GLOBAL = 4;
  const waiters = [];
  const memberChains = new Map();
  const controllers = new Map();
  const cancelledRunIds = new Set();
  const placeholderMap = new Map();

  async function withGlobalSlot(fn) {
    if (activeCount >= MAX_GLOBAL) {
      await new Promise((r) => waiters.push(r));
    }
    activeCount++;
    try { return await fn(); } finally {
      activeCount--;
      const next = waiters.shift();
      if (next) next();
    }
  }

  function roomHistory(roomId, excludeId, channelId) {
    return store.listMessages({ roomId, limit: 100 })
      .filter((m) => m.id !== excludeId && !m.metadata?.streaming && m.kind !== 'task_event' && m.kind !== 'system')
      .filter((m) => !channelId || m.channelId === channelId)
      .slice(-22)
      .map((m) => ({
        name: m.author?.name || '成员',
        roleTitle: m.author?.roleTitle || '',
        content: String(m.content || '').slice(0, 700),
        authorMemberId: m.authorMemberId || null,
      }));
  }

  function defaultGroupChannel(roomId) {
    return store.listChannels(roomId).find((c) => c.kind === 'group');
  }

  async function runMemberInner(member, prompt, opts = {}) {
    const room = store.getRoom(member.roomId);
    const channelId = opts.channelId || opts.taskChannelId || defaultGroupChannel(member.roomId)?.id;
    if (!room || !channelId) return null;
    const triggerType = opts.triggerType || 'mention';
    const run = store.createRun({ roomId: room.id, taskId: opts.taskId || null, messageId: opts.sourceMessageId || null, memberId: member.id, triggerType, status: 'running', prompt: prompt.slice(0, 2000), startedAt: new Date().toISOString() });
    store.touchMember(member.id, 'busy');
    broadcast('member.updated', { member: store.getMember(member.id) });
    broadcast('run.started', { run });

    const placeholder = opts.silent ? null : store.createMessage({
      roomId: room.id, channelId, authorMemberId: member.id,
      kind: opts.kind || 'chat', title: opts.title || '', content: '正在思考与执行…',
      replyToId: opts.replyToId || null, parentId: opts.parentId || null,
      metadata: { streaming: true, runId: run.id, triggerType, demo: member.source === 'demo', chainDepth: opts.chainDepth ?? 0 },
    });
    if (placeholder) {
      placeholderMap.set(run.id, placeholder.id);
      broadcast('message.created', { message: placeholder });
    }

    const controller = new AbortController();
    controllers.set(run.id, controller);
    let streamed = '';
    let lastFlush = 0;
    const flushStream = (force = false) => {
      if (!placeholder) return;
      const nowMs = Date.now();
      if (!force && nowMs - lastFlush < 180) return;
      lastFlush = nowMs;
      const updated = store.updateMessage(placeholder.id, { content: streamed || '正在思考与执行…' });
      broadcast('message.updated', { message: updated, delta: force ? '' : undefined });
    };
    const onToken = (chunk) => {
      streamed += chunk;
      broadcast('run.output', { runId: run.id, memberId: member.id, delta: chunk });
      flushStream();
    };

    const statusLabels = { todo: '待办', doing: '进行中', review: '待验收', cancelled: '已取消' };
    const taskText = store.listTasks(member.roomId)
      .filter((t) => t.status !== 'done')
      .slice(0, 8)
      .map((t) => {
        const assignee = t.assignee?.name
          || (t.assigneeMemberId ? store.getMember(t.assigneeMemberId)?.name : '')
          || '未指派';
        return `- [${statusLabels[t.status] || t.status}] ${t.title}（负责人：${assignee}）`;
      })
      .join('\n')
      .slice(0, 800);
    let directive = typeof opts.directive === 'string' ? opts.directive : '';
    if (!directive && opts.triggerType === 'mention' && opts.authorName) {
      directive = `本轮你在回应 ${opts.authorName} 刚才的发言（见上下文末尾你的输入）。请直接针对他提出的具体问题/观点作答：先给出结论或判断，再给依据或步骤，禁止自我介绍、禁止复述他的问题原文、禁止客套寒暄。`;
    }
    const history = roomHistory(room.id, placeholder?.id, channelId)
      .map((h) => ({ ...h, isSelf: h.authorMemberId === member.id }));
    let ragExtra = '';
    if (getExtraContext) {
      try { ragExtra = (await Promise.resolve(getExtraContext(member.roomId, prompt))) || ''; } catch {}
    }
    const context = {
      room, history, channelId, runId: run.id, signal: controller.signal,
      memoryText: [formatMemoryPrompt(getRoomMemory(store, member.roomId)), ragExtra].filter(Boolean).join('\n'),
      taskText, directive,
    };
    const started = Date.now();
    let result;
    try {
      result = await withGlobalSlot(() => {
        if (externalRunner && externalRunner.canHandle(member)) {
          return externalRunner.run(member, prompt, context, onToken);
        }
        return invoke(member, prompt, context, onToken);
      });
    } catch (e) {
      result = { text: `执行异常：${e.message}`, meta: { ok: false, error: e.message } };
    }
    if (cancelledRunIds.has(run.id) || store.getRun(run.id)?.status === 'cancelled' || result?.meta?.cancelled) {
      cancelledRunIds.delete(run.id);
      controllers.delete(run.id);
      const pid = placeholderMap.get(run.id);
      placeholderMap.delete(run.id);
      const prevRun = store.getRun(run.id);
      if (prevRun && prevRun.status !== 'cancelled') {
        const cancelledRun = store.updateRun(run.id, {
          status: 'cancelled', finishedAt: new Date().toISOString(),
          error: result?.meta?.error || '已被主持人终止',
        });
        broadcast('run.finished', { run: cancelledRun });
      }
      if (pid) {
        const prevMsg = store.getMessage(pid);
        if (prevMsg?.metadata?.streaming) {
          const msg = store.updateMessage(pid, {
            content: '⏹️ 本次执行已被终止',
            metadata: { ...(prevMsg.metadata || {}), streaming: false, runId: run.id, chainDepth: opts.chainDepth ?? 0, cancelled: true },
          });
          broadcast('message.updated', { message: msg, runFinished: true });
        }
      }
      store.touchMember(member.id, 'online');
      broadcast('member.updated', { member: store.getMember(member.id) });
      return {
        text: '已被主持人终止',
        meta: { ok: false, cancelled: true, error: '已被主持人终止' },
        run: store.getRun(run.id),
        message: pid ? store.getMessage(pid) : null,
      };
    }
    placeholderMap.delete(run.id);
    const text = (result?.text || '').trim() || '（智能体未返回文本内容）';
    const finalMsg = placeholder ? store.updateMessage(placeholder.id, {
      content: text,
      metadata: { streaming: false, runId: run.id, triggerType, demo: member.source === 'demo', chainDepth: opts.chainDepth ?? 0, ok: result?.meta?.ok !== false, durationMs: result?.meta?.durationMs || Date.now() - started, taskId: opts.taskId || null },
    }) : null;
    const finishedRun = store.updateRun(run.id, {
      status: result?.meta?.ok === false ? 'error' : 'done',
      output: text, error: result?.meta?.ok === false ? text.slice(0, 400) : '',
      finishedAt: new Date().toISOString(), durationMs: Date.now() - started,
    });
    controllers.delete(run.id);
    store.touchMember(member.id, member.source === 'remote' && member.nodeId ? 'online' : 'online');
    let finalMessage = finalMsg;
    if (toolGateway && finalMsg && result?.meta?.ok !== false) {
      try {
        const handled = await toolGateway.handleAgentReply({ member, messageId: finalMsg.id, roomId: member.roomId, channelId, text });
        if (handled?.message) finalMessage = handled.message;
      } catch (e) { logger.error?.('toolGateway error:', e?.message || e); }
    }
    if (finalMessage && finalMessage !== finalMsg) {
      // toolGateway already broadcast the updated message
    } else if (finalMessage) broadcast('message.updated', { message: finalMessage, runFinished: true });
    broadcast('run.finished', { run: finishedRun });
    broadcast('member.updated', { member: store.getMember(member.id) });
    return { text: finalMessage?.content || text, meta: result?.meta || {}, run: finishedRun, message: finalMessage };
  }

  function runMember(member, prompt, opts = {}) {
    const prev = memberChains.get(member.id) || Promise.resolve();
    const next = prev.catch(() => {}).then(() => runMemberInner(member, prompt, opts));
    memberChains.set(member.id, next);
    const cleanup = () => {
      if (memberChains.get(member.id) === next) memberChains.delete(member.id);
    };
    next.then(cleanup, cleanup);
    return next;
  }

  async function handleMessage(message) {
    const room = store.getRoom(message.roomId);
    if (!room) return;
    const author = message.authorMemberId ? store.getMember(message.authorMemberId) : null;
    const members = store.listMembers(room.id);
    const meta = message.metadata || {};
    const rawDepth = Number(meta.chainDepth || 0);
    const chainDepth = Number.isFinite(rawDepth) ? rawDepth : 0;

    if (meta.decompose && (author?.source === 'human' || !author)) {
      try {
        await decomposeGoal(message, author);
      } catch (e) {
        logger.error?.('decompose goal error', e);
      }
      return;
    }
    if (room.mode !== 'focus') return;
    if (author?.source !== 'human' && !parseMentions(message.content, members).length) return;

    const targets = members.filter((m) => shouldTriggerFocus(m, { ...message, metadata: { ...meta, _authorSource: author?.source || 'human' } }, { chainDepth, allMembers: members, authorSource: author?.source }));
    if (!targets.length) return;
    targets.slice(0, 6).forEach((m, idx) => {
      const prompt = author?.source === 'human'
        ? `${author?.name || '主持人'} 在群里说：\n${message.content}`
        : `${author?.name || '成员'} 在群里 @ 你：\n${message.content}`;
      runMember(m, prompt, {
        channelId: message.channelId, sourceMessageId: message.id,
        triggerType: 'mention', chainDepth: chainDepth + 1,
        authorName: author?.name || '成员',
        replyToId: message.kind === 'reply' ? (message.replyToId || message.id) : (message.kind === 'post' ? message.id : null),
      }).catch((e) => logger.error?.(e));
    });
  }

  async function runTask(taskId) {
    try {
      const task = store.getTask(taskId);
      if (!task || !task.assigneeMemberId) return null;
      const member = store.getMember(task.assigneeMemberId);
      if (!member || member.status === 'offline') return null;
      const chId = task.channelId || defaultGroupChannel(task.roomId)?.id;
      store.updateTask(task.id, { status: 'doing' });
      broadcast('task.updated', { task: store.getTask(task.id) });
      const prompt = `【分配给你的任务】${task.title}\n【任务说明】${task.description || '请结合群聊上下文完成'}\n请给出结构化、可直接使用的交付结果。完成后我会将结果移入待验收。`;
      const res = await runMember(member, prompt, {
        channelId: chId,
        taskId: task.id, sourceMessageId: task.sourceMessageId || null, triggerType: 'task', chainDepth: 0,
      });
      const runStatus = res?.run?.id ? store.getRun(res.run.id)?.status : res?.run?.status;
      const cancelled = !res || res.meta?.cancelled || res.run?.status === 'cancelled' || runStatus === 'cancelled';
      if (cancelled) {
        const updated = store.updateTask(task.id, { status: 'todo', result: '' });
        broadcast('task.updated', { task: updated });
        return res;
      }
      if (res.meta?.ok === false || res.run?.status === 'error') {
        const updated = store.updateTask(task.id, { status: 'todo', result: '' });
        broadcast('task.updated', { task: updated });
        if (chId) {
          const sys = store.createMessage({
            roomId: task.roomId, channelId: chId, authorMemberId: null,
            kind: 'task_event', content: `任务「${task.title}」执行未完成，已退回待办。`,
            metadata: { taskId: task.id, status: 'todo' },
          });
          broadcast('message.created', { message: sys });
        }
        return res;
      }
      const updated = store.updateTask(task.id, { status: 'review', result: res.text });
      broadcast('task.updated', { task: updated });
      if (chId) {
        const sys = store.createMessage({
          roomId: task.roomId, channelId: chId, authorMemberId: null,
          kind: 'task_event', content: `任务「${task.title}」已提交结果，请验收。`,
          metadata: { taskId: task.id, status: 'review' },
        });
        broadcast('message.created', { message: sys });
      }
      return res;
    } catch (e) {
      logger.error?.('runTask error', e);
      try {
        const t = store.getTask(taskId);
        if (t && t.status === 'doing') {
          const updated = store.updateTask(t.id, { status: 'todo' });
          broadcast('task.updated', { task: updated });
        }
      } catch {}
      return null;
    }
  }

  async function decomposeGoal(message, author) {
    const goal = message.content.replace(/@[\w\u4e00-\u9fa5-]+/g, '').trim() || message.content;
    const bots = store.listMembers(message.roomId).filter((m) => m.source !== 'human' && m.status !== 'offline');
    const pick = (re, fallbackIdx) => bots.find((m) => re.test(`${m.roleTitle} ${m.name}`)) || bots[fallbackIdx % Math.max(1, bots.length)];
    const stages = [
      { title: `需求拆解与边界确认：${goal.slice(0, 24)}`, desc: `围绕目标「${goal}」梳理核心需求、约束、优先级和验收标准。`, member: pick(/产品|规划|经理|PM/i, 0) },
      { title: `方案与架构设计：${goal.slice(0, 24)}`, desc: `针对目标「${goal}」给出技术架构、模块划分与关键取舍。`, member: pick(/架构|设计/i, 1) },
      { title: `执行实现与原型：${goal.slice(0, 24)}`, desc: `根据目标「${goal}」产出核心实现步骤、关键代码或可执行方案。`, member: pick(/研发|工程|开发|Codex/i, 2) },
      { title: `质量评审与验收：${goal.slice(0, 24)}`, desc: `审视目标「${goal}」的潜在风险，给出测试清单与验收结论。`, member: pick(/评审|测试|质量|QA/i, 3) },
    ];
    const sys = store.createMessage({
      roomId: message.roomId, channelId: message.channelId, authorMemberId: author?.id || null,
      kind: 'task_event', content: `已将目标拆解为 ${stages.length} 个子任务并指派负责人：「${goal.slice(0, 40)}」`,
      metadata: { decompose: true },
    });
    broadcast('message.created', { message: sys });
    for (const s of stages) {
      try {
        const task = store.createTask({
          roomId: message.roomId, channelId: message.channelId, title: s.title,
          description: `${s.desc}\n\n原始需求（by ${author?.name || '主持人'}）：${goal}`,
          assigneeMemberId: s.member?.id || null, priority: 'high', sourceMessageId: message.id,
        });
        broadcast('task.created', { task });
        if (s.member) runTask(task.id).catch(() => {});
      } catch (e) {
        logger.error?.('decompose task error', e);
      }
    }
  }

  const rtStates = new Map();
  const rtGenerations = new Map();

  function getRoundtableState(roomId) {
    return rtStates.get(roomId) || { active: false, round: 0, maxRounds: 0, paused: false, queue: [], currentIndex: 0 };
  }

  function broadcastRt(roomId) {
    broadcast('roundtable.state', { roomId, state: getRoundtableState(roomId) });
  }

  async function startRoundtable({ roomId, topic, channelId, memberIds, maxRounds = 2 }) {
    const room = store.getRoom(roomId);
    if (!room) throw new Error('房间不存在');
    const chId = channelId || defaultGroupChannel(roomId)?.id;
    let ids = Array.isArray(memberIds) && memberIds.length
      ? memberIds
      : store.listMembers(roomId).filter((m) => m.source !== 'human' && m.status !== 'offline').slice(0, 4).map((m) => m.id);
    const queue = ids.filter((id) => store.getMember(id)?.source !== 'human');
    if (!queue.length) throw new Error('请至少选择一位在线智能体参与圆桌');
    const prevGen = rtGenerations.get(roomId) || 0;
    rtGenerations.set(roomId, prevGen + 1);
    const gen = prevGen + 1;
    const state = {
      active: true, topic: String(topic || '开放议题'), channelId: chId,
      round: 1, maxRounds: Math.max(1, Math.min(5, Number(maxRounds) || 1)),
      queue, currentIndex: 0, currentMemberId: null, paused: false,
    };
    rtStates.set(roomId, state);
    store.updateRoom(roomId, { mode: 'roundtable' });
    broadcast('room.updated', { room: store.getRoom(roomId) });
    broadcastRt(roomId);
    const sys = store.createMessage({
      roomId, channelId: chId, authorMemberId: null, kind: 'system',
      content: `圆桌讨论开始｜议题：${state.topic}｜共 ${state.maxRounds} 轮，${queue.length} 位成员参与`,
    });
    broadcast('message.created', { message: sys });
    loopRoundtable(roomId, gen).catch((e) => {
      logger.error?.('roundtable loop error', e);
      const st = rtStates.get(roomId);
      if (st) {
        st.active = false;
        st.currentMemberId = null;
        broadcastRt(roomId);
      }
    });
    return state;
  }

  async function loopRoundtable(roomId, gen) {
    const state = rtStates.get(roomId);
    while (state?.active && rtGenerations.get(roomId) === gen) {
      if (state.paused) { await sleep(350); continue; }
      if (state.currentIndex >= state.queue.length) {
        if (state.round >= state.maxRounds) break;
        state.round++;
        state.currentIndex = 0;
        const sys = store.createMessage({ roomId, channelId: state.channelId, kind: 'system', content: `—— 第 ${state.round} / ${state.maxRounds} 轮 ——` });
        broadcast('message.created', { message: sys });
      }
      const memberId = state.queue[state.currentIndex];
      const member = store.getMember(memberId);
      state.currentMemberId = memberId;
      broadcastRt(roomId);
      if (!member || member.status === 'offline') { state.currentIndex++; continue; }
      const prompt = `【圆桌讨论 · 第 ${state.round}/${state.maxRounds} 轮】\n议题：${state.topic}\n请你基于以上群里的最新发言发表自己的观点，可以赞同、补充或反驳前面的同学，控制在 180 字左右，不要重复别人已经说过的内容。`;
      try {
        await runMember(member, prompt, { channelId: state.channelId, triggerType: 'roundtable', chainDepth: 0 });
      } catch (e) {
        logger.error?.('roundtable member error', e);
      }
      state.currentIndex++;
      broadcastRt(roomId);
      await sleep(350);
    }
    if (rtGenerations.get(roomId) !== gen) return;
    if (state) {
      state.active = false;
      state.currentMemberId = null;
      broadcastRt(roomId);
      if (state.topic) {
        const sys = store.createMessage({ roomId, channelId: state.channelId, kind: 'system', content: `圆桌讨论已结束｜议题：${state.topic}` });
        broadcast('message.created', { message: sys });
      }
    }
  }

  function roundtableAction(roomId, action, payload = {}) {
    const state = rtStates.get(roomId);
    if (action === 'start') return startRoundtable({ roomId, ...payload });
    if (!state) return getRoundtableState(roomId);
    if (action === 'pause') state.paused = true;
    if (action === 'resume') state.paused = false;
    if (action === 'next') state.currentIndex++;
    if (action === 'stop' || action === 'finish') {
      state.active = false;
      state.currentMemberId = null;
      rtGenerations.set(roomId, (rtGenerations.get(roomId) || 0) + 1);
      const sys = store.createMessage({ roomId, channelId: state.channelId, kind: 'system', content: '圆桌讨论已手动结束。' });
      broadcast('message.created', { message: sys });
    }
    broadcastRt(roomId);
    return state;
  }

  function cancelRun(runId) {
    const run = store.getRun(runId);
    if (!run || run.status !== 'running') return { ok: false, error: '运行不存在或已结束' };
    cancelledRunIds.add(run.id);
    const controller = controllers.get(run.id);
    if (controller) { try { controller.abort(); } catch {} }
    const updated = store.updateRun(run.id, {
      status: 'cancelled', finishedAt: new Date().toISOString(), error: '已被主持人终止',
    });
    const pid = placeholderMap.get(run.id);
    if (pid) {
      const prev = store.getMessage(pid);
      const msg = store.updateMessage(pid, {
        content: '⏹️ 本次执行已被终止',
        metadata: { ...(prev?.metadata || {}), streaming: false, runId: run.id, cancelled: true },
      });
      broadcast('message.updated', { message: msg, runFinished: true });
    }
    store.touchMember(run.memberId, 'online');
    broadcast('run.finished', { run: updated });
    broadcast('member.updated', { member: store.getMember(run.memberId) });
    return { ok: true, run: store.getRun(run.id) };
  }

  return { handleMessage, runMember, runTask, cancelRun, decomposeGoal, startRoundtable, roundtableAction, getRoundtableState };
}
