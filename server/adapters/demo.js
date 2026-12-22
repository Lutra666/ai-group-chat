const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runDemo(member, prompt, context = {}, onToken) {
  const role = member.roleTitle || '协作者';
  const cleaned = prompt.includes('【总目标】')
    ? (prompt.match(/【总目标】([^\n]+)/)?.[1] || prompt)
    : prompt.includes('议题：')
      ? (prompt.match(/议题：([^\n]+)/)?.[1] || prompt)
      : prompt.replace(/^[\s\S]*?在群里(?:说| @ 你)：\s*/, '');
  const topic = cleaned.replace(/@[\w\u4e00-\u9fa5-]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 70) || '当前议题';
  const name = member.name;
  const sr = member.config?.swarmRole;
  let body;
  if (sr === 'scout') {
    body = `### 需求侦察结论\n围绕「${topic}」，先锁定三件事：\n1. **核心对象与场景**：谁在最痛？先服务高频刚需场景，避免一上来做大而全。\n2. **边界约束**：时间、预算、网络与数据安全边界必须先画死，否则后面反复返工。\n3. **最小成功指标**：一周内能看到的一个可量化结果（如完成率、响应时长或留存）。\n建议把模糊目标收敛为一句可验收的目标陈述，再进入方案设计。`;
  } else if (sr === 'architect') {
    body = `### 架构参谋方案\n针对「${topic}」建议采用「薄核心 + 可插拔外围」结构：\n- **核心层**：只保留状态流转与规则仲裁，接口保持小而稳定。\n- **适配层**：外部能力通过标准接口挂载（WebSocket / HTTP / 队列），替换实现不影响核心。\n- **数据层**：事件追加记录 + 当前状态快照分离，方便回放排障与审计。\n取舍上优先选择单进程可起步、水平可拆分的方案，避免过早微服务化。`;
  } else if (sr === 'builder') {
    body = `### 执行工匠落地路径\n把「${topic}」拆成三个可交付里程碑：\n- **M1（跑通闭环）**：完成最简端到端主链路，允许硬编码配置，先证明流程能走通。\n- **M2（接真实能力）**：替换为真实数据源/执行器，补齐错误重试、超时与日志。\n- **M3（体验与交付）**：完善交互细节、一键启动脚本与使用文档。\n关键技术点先写最小原型验证，不在纸面上过度设计。`;
  } else if (sr === 'critic') {
    body = `### 红队风险清单\n我必须泼几盆冷水，「${topic}」最容易翻车的点：\n1. **连锁放大风险**：多方互相触发导致成本与噪音失控，必须设最大深度和并发闸门。\n2. **伪进展风险**：产出看似丰富但缺乏可验证证据，验收必须绑定可复现结果。\n3. **网络与权限边界**：跨机器访问令牌泄露或目录权限过宽，默认最小权限。\n4. **单点阻塞**：一个慢节点拖垮整批任务，需独立超时与降级兜底。`;
  } else if (sr === 'tester') {
    body = `### 验收专家清单\n给「${topic}」定下可执行的验收标准：\n- [ ] 正常路径：从零启动到完成一次完整协作闭环 ≤ 5 分钟。\n- [ ] 异常路径：断网/节点掉线/超时后系统可自恢复且数据不丢。\n- [ ] 边界测试：空输入、超长输入、并发重复触发都有明确行为。\n- [ ] 证据留存：每次执行都有日志、耗时和产物链接，支持事后复盘。`;
  }
  if (body) return { text: body, meta: { demo: true, ok: true } };

  body = buildContextualReply(member, prompt, context);
  if (onToken) {
    for (const chunk of body.match(/.{1,18}/gs) || []) {
      await sleep(18);
      onToken(chunk);
    }
  }
  return { text: body, meta: { demo: true, ok: true } };
}

const STOPWORDS = new Set([
  '请问', '一下', '这个', '那个', '我们', '可以', '进行', '相关', '什么', '怎么', '帮忙',
  '如何', '为什么', '大家', '一个', '没有', '觉得', '应该', '还是', '就是', '还有', '关于',
  '针对', '看看', '能不能', '是否', '现在', '目前', '需要', '希望', '请', '以及', '或者',
  'the', 'and', 'for', 'with', 'how', 'what', 'please', 'can', 'you', 'your',
]);
const STOP_SPLIT_RE = /(?:请问|帮忙|可以|进行|相关|什么|怎么|如何|为什么|我们|你们|一下|关于|针对|以及|或者)/;
const HARD_SPLIT_RE = /[\s，。！？、；：,.!?;:…—\-（）()\[\]《》「」"'“”]+/;

function cleanGeneralInput(prompt = '') {
  const raw = String(prompt || '');
  if (raw.includes('【总目标】')) return (raw.match(/【总目标】([^\n]+)/)?.[1] || raw).trim();
  if (raw.includes('议题：')) return (raw.match(/议题：([^\n]+)/)?.[1] || raw).trim();
  return raw
    .replace(/^[\s\S]*?在群里(?:说| @ 你)：\s*/, '')
    .replace(/【[^】]*】/g, ' ')
    .replace(/@[\w一-龥-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTopicParts(rawPrompt) {
  const cleaned = cleanGeneralInput(rawPrompt);
  const segments = cleaned.split(HARD_SPLIT_RE).map((s) => s.trim()).filter(Boolean);

  const keywords = [];
  const pushKw = (kw) => {
    const v = String(kw || '').replace(/^[的是]+|[的了]+$/g, '').trim();
    if (v.length < 2 || v.length > 14) return;
    if (STOPWORDS.has(v.toLowerCase()) || STOPWORDS.has(v)) return;
    if (!keywords.includes(v)) keywords.push(v);
  };

  const actionCmp = cleaned.match(/先做([^，。！？还是]{2,10})还是(?:先做)?([^，。！？]{2,10})/);
  if (actionCmp) {
    const a = actionCmp[1].trim();
    const b = actionCmp[2].replace(/[？?]+$/, '').trim();
    if (a.length >= 2 && b.length >= 2) {
      pushKw(a); pushKw(b);
      return { cleaned, keywords: keywords.slice(), mainPhrase: cleaned.replace(/[？?！!]+$/, '').slice(0, 24), k1: a, k2: b, k3: '落地成本' };
    }
  }

  const cmp = cleaned.match(/([一-龥A-Za-z0-9]{2,8})(?:好|更好|更合适|划算|值得)?还是([一-龥A-Za-z0-9]{2,8})(?:好|更好|更合适)?/);
  if (cmp) {
    const a = cmp[1].replace(/好$/, '');
    const b = cmp[2].replace(/好$/, '');
    if (a.length >= 2 && b.length >= 2) {
      pushKw(a); pushKw(b);
      const cleanQ = cleaned.replace(/[？?！!]+$/, '');
      return { cleaned, keywords: keywords.slice(), mainPhrase: cleanQ.slice(0, 20), k1: a, k2: b, k3: '落地成本' };
    }
  }

  for (const seg of segments) {
    for (const run of seg.split(/(?:还是|或者|以及|的|和|与|及|或|在|对|把|让|向|从|到|里|中|是|给|用|做)/).filter(Boolean)) {
      if (!/[一-龥]/.test(run)) continue;
      const pieces = run.split(STOP_SPLIT_RE).filter((p) => p.length >= 2);
      for (const piece of pieces) {
        const trimmed = piece.replace(/^(?:请给出|帮我|请|麻烦|聊聊|讨论下|分析一下|谈谈|讨论)/, '').replace(/[吗呢吧啊呀]+$/, '').trim();
        pushKw(trimmed);
      }
    }
    for (const m of seg.match(/[a-zA-Z][a-zA-Z0-9_+#.-]{1,}/g) || []) pushKw(m);
  }

  const phrases = [];
  for (const seg of segments) {
    const cleanSeg = seg.replace(/^(?:请给出|帮我|请|麻烦|聊聊|讨论下|分析一下)+/, '').replace(/[吗呢吧？?]+$/g, '').trim();
    if (cleanSeg.length < 2 || cleanSeg.length > 14 || STOPWORDS.has(cleanSeg)) continue;
    phrases.push(cleanSeg);
    if (phrases.length >= 4) break;
  }

  const kw = keywords.slice(0, 5);
  const mainPhrase = phrases[0] || kw.slice(0, 2).join('与') || cleaned.replace(/[？?]+$/, '').slice(0, 16) || '当前讨论的问题';
  const k1 = kw[0] || mainPhrase;
  const k2 = kw.find((k) => k !== k1 && k !== mainPhrase) || phrases.find((p) => p !== mainPhrase) || '落地效果';
  const k3 = kw.find((k) => k !== k1 && k !== k2) || '边界兜底';
  return { cleaned, keywords: kw, mainPhrase, k1, k2, k3 };
}

function pickPeerHistory(context, member, prompt) {
  const history = Array.isArray(context?.history) ? context.history : [];
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    const content = String(h?.content || '').replace(/\r/g, '').trim();
    if (!content || content.includes('正在思考与执行')) continue;
    if (/^(?:⚔️|🤝|🎙️|🐝|👋|✅|⏹️)?\s*(?:串聊|对话开始|协同讨论|圆桌讨论|加入了群聊|已启动并行|已将目标拆解)/.test(content) || content.includes('加入了群聊') || content.includes('提到了「刚才')) continue;
    if (h.isSelf || (member.id && h.authorMemberId === member.id) || (h.name && h.name === member.name)) continue;
    if (content === String(prompt).trim() || (content.length >= 8 && String(prompt).includes(content))) continue;
    const lines = content.split('\n').map((l) => l.trim()).filter(Boolean);
    const bullet = lines.find((l) => /^-\s+\*\*/.test(l));
    let rawClause = bullet ? bullet.replace(/^-\s+\*\*[^*]+\*\*[：:]\s*/, '') : content;
    rawClause = rawClause.replace(/@[\w一-龥-]+/g, '').replace(/^刚才\s*\S+\s*提到「([^」]+)」.*/, '$1');
    if (!bullet) rawClause = rawClause.replace(/^(?:从用户场景看|我理解)[，,]?/, '').split(/[，,；;]/)[0].trim();
    const snippet = rawClause.split(/[，,；;\n]/)[0].replace(/\s+/g, ' ').replace(/^[「“『]+|[」”』\s]+$/g, '').trim().slice(0, 26);
    if (!snippet) continue;
    return { name: h.name || h.author?.name || '前面同学', snippet };
  }
  return null;
}

function buildContextualReply(member, prompt, context = {}) {
  const role = member.roleTitle || '协作者';
  const name = member.name || '';
  const tag = role + name;
  const { cleaned, k1, k2, k3, mainPhrase } = extractTopicParts(prompt);
  const peer = pickPeerHistory(context, member, prompt);
  const myTurnCount = (Array.isArray(context?.history) ? context.history : [])
    .filter((h) => h && (h.isSelf || h.name === name || (member.id && h.authorMemberId === member.id))).length;
  if (myTurnCount >= 1 && peer) {
    const v = myTurnCount % 2;
    if (/产品|规划|经理|PM/i.test(tag)) {
      return v === 1
        ? [
            `接着刚才 ${peer.name} 说的「${peer.snippet}」，「${peer.snippet}」这个判断方向我认可，但我不完全同意直接按这个顺序全量投入。围绕${k1}和${k2}，我更建议用两周小范围试点来定胜负，而不是靠拍脑袋。`,
            `- **先用对照试点说话**：找两组真实用户分别试${k1}和${k2}的最简版，只看次周留存和核心动作完成率，数据差就直接砍掉弱的一边。`,
            `- **修正我上一轮的观点**：之前我把${k1}的闭环想得太简单了，实际操作里用户首次进入的前三步引导如果漏了，后续留存数字会失真。`,
            `- **控制范围**：这一轮我们只定义可量化的通过线（比如核心动作完成率 > 60%），达到线再谈扩展。`,
            `${peer.name}，如果按这个试点标准，你觉得${k2}那边最容易卡在哪一环？`,
          ].join('\n\n')
        : [
            `顺着刚才 ${peer.name} 的「${peer.snippet}」再往前推一步：现在争议点其实不在${k1}还是${k2}本身，而在谁先形成可持续的使用习惯。结合 ${peer.name} 提到的「${peer.snippet}」，我建议把方案收敛成一条主线加一个可关闭的实验入口。`,
            `- **主线收敛**：默认界面只突出${k1}的主路径，${k2}收进次级入口观察自然点击率，避免两个入口互相抢注意力。`,
            `- **风险兜底**：提前埋好点选来源和流失原因，两周后看数据再决定是否把${k2}提为主路径，而不是反复来回改方向。`,
            `这一步落地后，我建议请评审同学直接盯试点期间有没有刷量或异常打卡，保证我们看到的是真数据。`,
          ].join('\n\n');
    }
    return v === 1
      ? [
          `接着刚才 ${peer.name} 说的「${peer.snippet}」往下拆，但有一点想纠偏：架构上如果一开始就把${k1}和${k2}耦合在一个模块里，后面想对照试验时拆都拆不开。`,
          `- **边界重划**：把${k1}的核心状态做成独立接口，${k2}先实现为同一接口下的第二种策略，主流程只依赖抽象层，改优先级时不用重写业务代码。`,
          `- **回应上一轮方案**：上一轮我建议先冻结接口签名，这在试点阶段反而太僵——试点期接口应保持小步兼容演进，只冻结数据主键和事件格式即可。`,
          `- **落地动作**：先用 feature flag 包住${k2}分支，默认关闭，实验组按用户白名单开启。`,
          `${peer.name}，按这个解耦方式，你那边最担心的状态同步问题是不是就缓解大半了？`,
        ].join('\n\n')
      : [
          `再补一个工程落地层面的具体顾虑，回应 ${peer.name} 的「${peer.snippet}」：试点想法没问题，但如果两套策略同时在线，日志和指标口径必须先统一，否则数据根本没法对比。`,
          `- **指标口径统一**：不管是走${k1}还是${k2}，上报的统一事件名、触发时机和分桶字段先定死，避免两套实现各埋各的点。`,
          `- **回滚开关**：实验分支必须带一键切回主策略的开关，一旦异常率超过阈值自动关闭${k2}流量。`,
          `这两点补上后，我这边就没阻塞问题了，可以按白名单灰度先跑起来。`,
        ].join('\n\n');
  }

  const bridge = peer ? `刚才 ${peer.name} 提到「${peer.snippet}」，我顺着这个思路补一点：\n` : '';
  const hash = [...mainPhrase].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);

  if (cleaned.length <= 20 && /你好|您好|嗨|hello|hi|在吗|欢迎/i.test(cleaned)) {
    let half = '看方案、拆任务或者改代码都可以直接叫我。';
    if (/架构/.test(tag)) half = '模块边界、方案取舍或者接口设计有拿不准的都可以直接叫我。';
    else if (/产品|规划|经理|PM/i.test(tag)) half = '需求优先级、用户场景梳理这块随时可以找我一起对。';
    else if (/研发|工程|开发|Forge|Codex|测试|评审|质量|Sentry/i.test(tag)) {
      half = /测试|评审|质量|Sentry/.test(tag)
        ? '有拿不准的风险点或者要补测试用例的地方随时叫我。'
        : '写代码、查 bug 或者本地跑验证都可以直接喊我。';
    }
    const hello = hash % 2 === 0 ? `哈喽！我在群里，刚看完前面的讨论。${half}` : `嗨，我在！欢迎欢迎～${half}`;
    return hello.slice(0, 110);
  }

  if (/架构/.test(tag)) {
    return [
      `${bridge}我理解「${mainPhrase}」的核心在于先把${k1}和${k2}的边界切清楚，而不是急着堆组件——尤其${k1}的状态归属一旦模糊，后面改起来最贵。`,
      `- **模块划分**：${k1}收敛为独立模块，只暴露窄接口；${k2}通过事件或只读快照与它协作，避免直接读写对方内部状态。`,
      `- **数据流与一致性**：涉及${k3}的链路先画清同步与异步边界，能最终一致的别做强事务，把补偿规则写显式。`,
      `- **落地取舍**：第一版优先单进程内分模块跑通，接口签名先冻结，等调用量和规则复杂度上来再拆服务。`,
      hash % 2 === 0
        ? `要不先把${k1}的接口契约和状态归属定下来？我按这个拆一版模块清单。`
        : `你更倾向先把${k1}做厚还是保持轻核心？定了我就按对应方向细化数据流。`,
    ].join('\n\n');
  }

  if (/评审|Sentry|测试|质量|QA/i.test(tag)) {
    return [
      `${bridge}「${mainPhrase}」方向可行，但我会重点盯${k1}的异常边界和${k2}失败时的兜底，只测 happy path 肯定不够。`,
      `- **风险点 1（${k1}）**：并发或重复触发下容易出现脏状态，必须验证幂等键与去重窗口，不能依赖调用方自觉。`,
      `- **风险点 2（${k2} / ${k3}）**：外部依赖超时或半途失败时，要确认有没有半截写入；建议默认超时熔断 + 明确回滚/补偿路径。`,
      `- **测试用例清单**：1) ${k1} 空值/超长/非法入参直接拒绝且不产生副作用；2) ${k2} 并发 50 次相同请求结果一致；3) ${k3} 链路人为注入超时，检查重试不放大流量。`,
      `建议先补这 3 条最小回归用例再合入，需要我先把${k1}的用例骨架写出来吗？`,
    ].join('\n\n');
  }

  if (/产品|规划|经理|PM/i.test(tag)) {
    return [
      `${bridge}从用户场景看，「${mainPhrase}」得先回答“谁在什么情况下最痛”：建议第一优先级押在${k1}上，把${k2}的高频路径打磨顺，别一口气铺全功能。`,
      `- **核心场景优先级**：P0 只保留围绕${k1}的最短闭环（进来 → 完成目标 → 拿到结果），${k3}相关花哨能力先放 P1，避免稀释验证信号。`,
      `- **边界与例外**：提前定好${k2}异常时用户看到什么（明确提示 + 可重试，而不是静默失败），这是口碑最容易翻车的地方。`,
      `- **验收指标**：用可量化结果说话，比如${k1}任务完成率、平均耗时或流失节点，上线后按这个数据决定下一步。`,
      `要不我们先对一下${k1}的目标用户和使用频率？确认后我直接拆 P0 需求清单。`,
    ].join('\n\n');
  }

  // 研发 / Forge / 默认执行角色：贴关键词的实现步骤 + 简短代码块
  const codeBlock = [
    '```ts',
    `// ${k1} -> ${k2} 最小流程骨架`,
    'export async function run(input) {',
    `  const ctx = validate(input);        // 校验${k1}入参`,
    `  const out = await execute(ctx);     // 核心处理${k2}`,
    '  return persist(out).catch(retry); // 失败兜底',
    '}',
    '```',
  ].join('\n');
  return [
    `${bridge}「${mainPhrase}」这块可以直接按最小闭环落地：先把${k1}的主流程跑通，再补${k2}的异常分支，别一上来铺大架子。`,
    `- **目录与分层**：拆成 \`src/core/\`（${k1}纯规则与状态转换，零 IO、方便单测）、\`src/adapters/\`（${k2}的外部读写与超时控制）和一层薄入口。`,
    `- **实现顺序**：1) 写死${k1}的入参校验与错误码；2) 实现主状态转换并配表驱动单测；3) 接${k3}相关的并发锁/幂等保护，最后补结构化日志。`,
    codeBlock,
    `下一步建议先拿 3 组真实样例（正常、边界、并发各一）把${k1}的单测跑绿。要我直接按这个骨架把第一版文件列出来吗？`,
  ].join('\n\n');
}
