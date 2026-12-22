const sleepSession = (session, ms = 300) => new Promise((resolve) => {
  const timer = setTimeout(() => {
    session.timers.delete(timer);
    resolve();
  }, ms);
  session.timers.set(timer, resolve);
});

function wakeSession(session) {
  for (const [timer, resolve] of session.timers) {
    clearTimeout(timer);
    session.timers.delete(timer);
    resolve();
  }
}

function emptyState(roomId = '') {
  return {
    active: false,
    roomId,
    channelId: '',
    topic: '',
    mode: 'debate',
    memberIds: [],
    round: 1,
    maxRounds: 2,
    currentIndex: 0,
    currentMemberId: null,
    paused: false,
    turnsDone: 0,
  };
}

export function createDialogueManager({ store, orchestrator, broadcast = () => {} }) {
  const sessions = new Map();
  const generations = new Map();

  const nextGeneration = (roomId) => {
    const gen = (generations.get(roomId) || 0) + 1;
    generations.set(roomId, gen);
    return gen;
  };

  const broadcastState = (roomId, state) => {
    broadcast('dialogue.state', { roomId, state: { ...state, memberIds: [...state.memberIds] } });
  };

  const postSystem = (roomId, channelId, content) => {
    if (!channelId) return;
    const message = store.createMessage({
      roomId, channelId, authorMemberId: null, kind: 'system', content,
    });
    broadcast('message.created', { message });
  };

  function notifyFinished(session, manual) {
    if (session.finishedNotified) return;
    session.finishedNotified = true;
    wakeSession(session);
    const { state } = session;
    state.active = false;
    state.paused = false;
    state.currentMemberId = null;
    if (sessions.get(state.roomId) === session && generations.get(state.roomId) === session.gen) {
      generations.delete(state.roomId);
    }
    if (manual) {
      postSystem(state.roomId, state.channelId, '串聊已手动结束（⏹️ 串聊已被主持人结束）');
    } else {
      postSystem(
        state.roomId,
        state.channelId,
        `对话结束（共 ${state.turnsDone} 次发言）｜🏁 串聊结束`,
      );
    }
    broadcastState(state.roomId, state);
  }

  function stopSession(session, manual = true) {
    const { roomId } = session.state;
    wakeSession(session);
    if (sessions.get(roomId) === session) generations.delete(roomId);
    session.gen = -1;
    notifyFinished(session, manual);
  }

  function findRecentSpeech(session, member) {
    try {
      const list = store.listMessages(session.state.channelId, { limit: 12 }) || [];
      const found = [...list].reverse().find((m) => (
        m.authorMemberId
        && m.authorMemberId !== member.id
        && m.kind !== 'system'
        && m.kind !== 'task_event'
        && !m.metadata?.streaming
        && String(m.content || '').trim()
      ));
      if (found) {
        return {
          name: found.author?.name || store.getMember(found.authorMemberId)?.name || '上一位发言者',
          text: String(found.content).slice(0, 400),
        };
      }
    } catch {}
    return null;
  }

  function buildTurn(session, member, prevSpeaker, recentSpeech) {
    const { state } = session;
    const prev = prevSpeaker?.text
      ? prevSpeaker
      : (recentSpeech || { name: '上一位发言者', text: '' });
    const isOpening = state.round === 1 && state.currentIndex === 0;
    let directive;

    if (state.mode === 'collab') {
      directive = prev.text
        ? `请在上一位想法基础上接力补全或解决他指出的难点，推进可落地实现，不重复已有内容。控制在 180 字左右，直接给出具体补充、改进或下一步方案。`
        : '请针对议题提出你的核心思路与最关键的落地方案，简洁务实，控制在 180 字左右。';
    } else if (isOpening || !prev.text) {
      directive = '请针对议题亮明核心立场与 2-3 个最有力的论点（简洁有锋芒），控制在 180 字左右，像真实讨论会发言。';
    } else {
      directive = '请直接回应对方刚刚的具体论点——指出你最不认同或需要补充的 1-2 点（可以反驳、质疑或指出漏洞，但不要人身攻击、不要客套），再给出你自己的修正/新观点。控制在 150 字左右，有观点交锋感，像真实讨论会发言，不要复述议题。';
    }

    const prevBlock = prev.text
      ? `上一位发言者「${prev.name}」刚刚的观点是：\n“${prev.text.slice(0, 400)}”\n`
      : '';
    const prompt = `【${state.mode === 'debate' ? '观点交锋' : '协同共创'} · 第 ${state.round}/${state.maxRounds} 轮】\n议题：${state.topic}\n${prevBlock}${directive}`;

    return { prompt, directive, authorName: prev.text ? prev.name : '主持人' };
  }

  function advanceCursor(state) {
    state.currentIndex += 1;
    if (state.currentIndex >= state.memberIds.length) {
      state.currentIndex = 0;
      state.round += 1;
    }
  }

  async function loop(session) {
    const { state, gen } = session;
    const isCurrent = () => (
      generations.get(state.roomId) === gen
      && sessions.get(state.roomId) === session
      && state.active
    );

    try {
      while (isCurrent() && state.round <= state.maxRounds) {
        if (state.paused) {
          await sleepSession(session, 300);
          continue;
        }

        const memberId = state.memberIds[state.currentIndex];
        const member = store.getMember(memberId);
        if (!member || member.source === 'human' || member.status === 'offline') {
          advanceCursor(state);
          broadcastState(state.roomId, state);
          continue;
        }

        state.currentMemberId = member.id;
        broadcastState(state.roomId, state);

        const recentSpeech = session.prevSpeaker ? null : (state.turnsDone > 0 ? findRecentSpeech(session, member) : null);
        const { prompt, directive, authorName } = buildTurn(session, member, session.prevSpeaker, recentSpeech);

        try {
          const res = await orchestrator.runMember(member, prompt, {
            channelId: state.channelId,
            triggerType: 'dialogue',
            silent: false,
            chainDepth: 0,
            authorName,
            directive,
          });
          if (!isCurrent()) return;
          const text = String(res?.text || '').trim();
          if (text) session.prevSpeaker = { name: member.name, text: text.slice(0, 400) };
          state.turnsDone += 1;
        } catch {
          if (!isCurrent()) return;
        }

        advanceCursor(state);
        broadcastState(state.roomId, state);
      }
    } catch {
      // Fall through to cleanup below so an unexpected error never leaves a stuck active state.
    }

    if (generations.get(state.roomId) === gen && sessions.get(state.roomId) === session && !session.finishedNotified) {
      notifyFinished(session, false);
    }
  }

  function startDialogue(opts = {}) {
    const { roomId, topic, memberIds, rounds = 2, mode = 'debate', channelId } = opts || {};
    const room = store.getRoom(roomId);
    if (!room) throw new Error('房间不存在');

    const cleanTopic = String(topic || '').trim();
    if (!cleanTopic) throw new Error('请输入串聊议题');

    const ids = Array.isArray(memberIds) ? [...new Set(memberIds.filter(Boolean))] : [];
    const allBots = ids.length >= 2 && ids.every((id) => {
      const m = store.getMember(id);
      return m && (!m.roomId || m.roomId === roomId) && m.source !== 'human';
    });
    if (!allBots) throw new Error('请至少选择 2 位智能体参与串聊');

    const old = sessions.get(roomId);
    if (old) stopSession(old, old.state.active);

    const groupChannel = store.listChannels(roomId).find((c) => c.kind === 'group')
      || store.listChannels(roomId)[0];
    const chId = channelId || groupChannel?.id || '';
    const selectedIds = ids.slice(0, 4);
    const selectedMembers = selectedIds.map((id) => store.getMember(id));
    const names = selectedMembers.map((m) => m.name).join('、');
    const normalizedMode = mode === 'collab' ? 'collab' : 'debate';
    const parsedRounds = Number(rounds);
    const maxRounds = Number.isFinite(parsedRounds)
      ? Math.max(1, Math.min(4, Math.floor(parsedRounds)))
      : 2;
    const gen = nextGeneration(roomId);

    const state = {
      active: true,
      roomId,
      channelId: chId,
      topic: cleanTopic,
      mode: normalizedMode,
      memberIds: selectedIds,
      round: 1,
      maxRounds,
      currentIndex: 0,
      currentMemberId: null,
      paused: false,
      turnsDone: 0,
    };
    const session = { state, gen, prevSpeaker: null, finishedNotified: false, timers: new Map() };
    sessions.set(roomId, session);

    postSystem(
      roomId,
      chId,
      normalizedMode === 'debate'
        ? `串聊开始｜议题：${state.topic}｜${names} 参与，共 ${state.maxRounds} 轮（⚔️ 观点交锋开始）`
        : `协同讨论开始｜议题：${state.topic}｜${names} 参与，共 ${state.maxRounds} 轮`,
    );
    broadcastState(roomId, state);
    loop(session).catch(() => {});
    return state;
  }

  function getState(roomId) {
    return sessions.get(roomId)?.state || emptyState(roomId);
  }

  function action(roomId, actionName) {
    const session = sessions.get(roomId);
    if (!session) return emptyState(roomId);
    const { state } = session;

    if (actionName === 'stop') {
      if (state.active) stopSession(session, true);
      else wakeSession(session);
      return state;
    }
    if (actionName === 'pause') {
      if (state.active) {
        state.paused = true;
        broadcastState(roomId, state);
      }
      return state;
    }
    if (actionName === 'resume') {
      state.paused = false;
      broadcastState(roomId, state);
      return state;
    }
    return state;
  }

  return { startDialogue, getState, action };
}
