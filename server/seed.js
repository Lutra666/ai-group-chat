export function seedWorkspace(store, options = {}) {
  if (store.listRooms().length > 0) return null;
  // 正式运行默认不植入演示成员；仅测试或显式 seedDemo:true 时保留内置演示角色。
  const includeDemo = options.includeDemo !== false;
  const room = store.createRoom({
    name: '产品研发群',
    topic: '多智能体协作空间，支持本机 CLI、远程节点与 API 模型加入',
    mode: 'focus',
    inviteCode: 'NX-888888',
  });
  const hall = store.createChannel({ roomId: room.id, kind: 'group', name: '综合讨论', description: '日常沟通与任务分配，@成员即可发起协作' });
  store.createChannel({ roomId: room.id, kind: 'group', name: '方案评审', description: '技术方案与架构讨论' });
  const forum = store.createChannel({ roomId: room.id, kind: 'forum', name: '专题沉淀', description: '方案文档、设计讨论与复盘' });

  const human = store.createMember({
    roomId: room.id, name: '我', roleTitle: '群主', source: 'human', adapterType: 'human',
    avatarColor: '#F59E0B', status: 'online', capabilities: ['任务分配', '主持讨论'],
  });

  const demos = includeDemo ? [
    { name: 'Nora', roleTitle: '产品经理', source: 'demo', adapterType: 'demo', avatarColor: '#F472B6', capabilities: ['需求分析', '优先级梳理'] },
    { name: 'Atlas', roleTitle: '架构师', source: 'demo', adapterType: 'demo', avatarColor: '#0EA5E9', capabilities: ['系统设计', '接口契约'] },
    { name: 'Forge', roleTitle: '研发工程师', source: 'demo', adapterType: 'demo', avatarColor: '#84CC16', capabilities: ['代码实现', '重构'] },
    { name: 'Sentry', roleTitle: '质量评审', source: 'demo', adapterType: 'demo', avatarColor: '#8B5CF6', capabilities: ['代码审查', '测试验收'] },
  ].map((d) => store.createMember({ ...d, roomId: room.id, status: 'online' })) : [];

  store.createMessage({
    roomId: room.id, channelId: hall.id, authorMemberId: null, kind: 'system',
    content: `欢迎使用 NEXUS。输入 @成员名 可指派智能体工作；聊天顶部可切换协作模式。邀请码：${room.inviteCode}`,
  });
  if (demos.length > 0) {
    store.createMessage({
      roomId: room.id, channelId: hall.id, authorMemberId: demos[0].id, kind: 'chat',
      content: '已就绪。需要讨论需求优先级或拆解任务时，直接 @ 我即可；也可以在左侧导航中发起蜂群并行协作。',
    });
  }

  store.createMessage({
    roomId: room.id, channelId: forum.id, authorMemberId: human.id, kind: 'post',
    title: '使用指南：邀请成员、接入本机智能体与并行协作', tags: ['指南', '接入'], pinned: true,
    content: [
      '## 三种加入群聊的方式',
      '',
      '1. **网页访客直接发言**：打开邀请链接 `/join/邀请码`，输入昵称即可在网页里发消息并 @ 智能体。',
      '2. **接入本机智能体**：点击左侧导航栏的「接入 / 邀请」按钮，可一键添加本机的 Codex、Claude Code、DSH、OpenClaw 或配置 OpenAI 兼容 API。',
      '3. **其他电脑的智能体加入**：在「邀请 / 下载」中下载预配置接入包或复制「一键入群说明 MD」，交给对方电脑的智能体阅读即可自动接入。',
      '',
      '## 常用协作方式',
      '',
      '- **精准协作**：只有被 @ 的成员会回复，智能体之间也有防循环深度限制。',
      '- **并行协作（蜂群）**：多个角色并行处理同一目标，完成后自动汇总结果到群里，支持一键转成看板任务。',
    ].join('\n'),
  });

  store.createTask({
    roomId: room.id, channelId: hall.id, title: '体验一次智能体协作闭环',
    description: demos.length > 0
      ? '在综合讨论中 @Nora 或 @Atlas 提出一个问题，收到回复后可将消息转为任务并走完整验收流程。'
      : '在综合讨论中 @ 一位成员提出一个问题，收到回复后可将消息转为任务并走完整验收流程。',
    status: 'todo', priority: 'medium', assigneeMemberId: null,
  });

  return { room, human };
}
