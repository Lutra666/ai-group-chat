# AI 群聊系统（NEXUS 群智中枢）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在桌面构建可直接运行、支持本机 CLI / 远程节点 / API / 演示智能体群聊、论坛与任务看板协作的 NEXUS 群智中枢，并通过真实浏览器验证。

**Architecture:** Node.js 24 单进程中枢（Express + `ws` + 内置 `node:sqlite`）托管 React 前端与 API/WebSocket；本机适配器以 `spawn` 安全调用 Codex/Claude/自定义 CLI 或 OpenAI 兼容接口；远端电脑通过 `connector/index.mjs` 出站 WebSocket 注册为节点成员并执行本地智能体。

**Tech Stack:** Node.js 24（`node:sqlite`）、Express 5、`ws`、React 19、TypeScript、Vite 7、Tailwind CSS 4（`@tailwindcss/vite`）、lucide-react、framer-motion、react-markdown、Vitest。

**Spec:** `docs/superpowers/specs/2026-12-22-ai-group-chat-design.md`

## Global Constraints

- 项目根目录固定为 `C:\Users\24624\Desktop\AI群聊系统`，服务监听 `0.0.0.0:8787`（支持 `PORT` 覆盖）。
- CLI 一律 `spawn(command, args, { shell: false })`；Codex 默认 `--sandbox read-only`；默认超时 180000ms，单成员并发 1，全局并发上限 4。
- 房间邀请令牌保护节点接入与 API 写操作；API Key 不落前端明文（仅返回掩码）。
- 演示角色必须在 UI 明确标注「演示」；不得把演示输出伪装成真实 CLI 结果。
- 遵循 TDD：先写失败测试，再写最小实现，每个任务验证后小步 Git 提交。

---

### Task 1: 工程脚手架与 SQLite 数据层

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `tsconfig.node.json`, `index.html`, `src/main.tsx`
- Create: `server/db.js`
- Test: `tests/db.test.js`

**Interfaces:**
- Produces: `createDatabase(filePath)` 返回 `{ db, close(), listRooms(), createRoom(data), getRoom(id), listChannels(roomId), createChannel(data), listMembers(roomId), createMember(data), updateMember(id, patch), listMessages(channelId, opts), createMessage(data), updateMessage(id, patch), toggleReaction(messageId, memberId, emoji), listTasks(roomId), createTask(data), updateTask(id, patch), listRuns(roomId, limit), createRun(data), updateRun(id, patch), getMember(id), getTask(id), getChannel(id), deleteMember(id), getSetting(key), setSetting(key, value) }`。

- [ ] **Step 1: 写 `package.json` 与构建配置并安装依赖**
  - scripts: `"dev": "vite"`, `"build": "vite build"`, `"server": "node server/index.js"`, `"start": "node server/index.js"`, `"test": "vitest run"`, `"connector": "node connector/index.mjs"`
  - dependencies: `express`, `ws`, `react`, `react-dom`, `lucide-react`, `framer-motion`, `react-markdown`, `remark-gfm`
  - devDependencies: `vite`, `@vitejs/plugin-react`, `typescript`, `@types/react`, `@types/react-dom`, `@types/express`, `@types/ws`, `@types/node`, `tailwindcss`, `@tailwindcss/vite`, `vitest`, `concurrently`
  - 运行 `npm install`。
- [ ] **Step 2: 写失败测试 `tests/db.test.js`**
  - 用内存库 `':memory:'` 断言：默认创建 `focus` 房间与 `group`/`forum` 频道；创建成员/消息/任务后读取字段一致；`toggleReaction` 第二次调用移除回应；更新成员状态持久化。
- [ ] **Step 3: 运行 `npm test` 确认失败（模块不存在）**
- [ ] **Step 4: 实现 `server/db.js`**
  - 使用 `import { DatabaseSync } from 'node:sqlite'`，建表 SQL 严格对应规格 9 张表 + `settings`，开启 WAL（非内存库时）与外键约束；所有 JSON 字段读写自动序列化/反序列化，行映射为 camelCase 对象。
- [ ] **Step 5: 运行 `npm test -- tests/db.test.js` 通过后提交** `feat: scaffold project and sqlite store`

---

### Task 2: 智能体适配器与进程执行器

**Files:**
- Create: `server/adapters/cli.js`, `server/adapters/codex.js`, `server/adapters/claude.js`, `server/adapters/custom.js`, `server/adapters/openai.js`, `server/adapters/demo.js`, `server/adapters/index.js`
- Test: `tests/adapters.test.js`

**Interfaces:**
- Produces:
  - `runCli({ command, args, cwd, timeoutMs, env, stdin, signal, onOutput })` → `Promise<{ ok, text, raw, exitCode, durationMs, error? }>`（`shell: false`）。
  - `detectLocalAgents()` → `Promise<Array<{ type: 'codex'|'claude'|'openclaw', label, available, command, version }>>`。
  - `buildCodexArgs(config)` → `['exec', '--skip-git-repo-check', '--json', '--sandbox', config.sandbox || 'read-only', ...(config.model ? ['-m', config.model] : []), '-']`。
  - `parseCodexJsonl(raw)` → 提取最后一条 agent_message/item.completed 文本。
  - `invokeAgent(member, prompt, context)` → 统一返回 `{ text, meta }`，根据 `member.adapterType` 分发到 `codex`/`claude`/`custom`/`openai`/`demo`；`openclaw` 走 custom 命令模板。

- [ ] **Step 1: 写失败测试 `tests/adapters.test.js`**
  - 断言 `buildCodexArgs({})` 含 `--sandbox` 与 `read-only` 且末项为 `'-'`。
  - 断言 `parseCodexJsonl('{"type":"item.completed","item":{"type":"agent_message","text":"你好"}}\n')` 返回 `'你好'`。
  - 用 Node 自身 `process.execPath` 执行 `-e "process.stdout.write('ok:'+require('fs').readFileSync(0,'utf8'))"` 验证 `runCli` stdin 与输出捕获。
  - 断言 `demo` 适配器对「拆解」提示返回非空且带来源标记的文本。
- [ ] **Step 2: 运行测试确认失败**
- [ ] **Step 3: 实现适配器**
  - `cli.js`：超时 kill、stdout/stderr 收集、截断 64KB、`onOutput` 增量回调、取消信号支持。
  - `codex.js` / `claude.js`：系统提示拼入 prompt（角色身份 + 群聊协作规则 + 最近上下文），分别用 `codex exec` 与 `claude -p --output-format json`；非零退出时返回结构化错误文本供 UI 展示而非伪造回答。
  - `custom.js`：`command` + `argsTemplate`（数组，支持 `{prompt}` 占位），若 `useStdin` 为真则经 stdin 传 prompt。
  - `openai.js`：POST `${baseUrl}/chat/completions`，带 `Authorization: Bearer`，错误返回状态码与可读原因；支持 `testOpenAIConnection(config)`。
  - `demo.js`：根据成员 `roleTitle`/名称与提示内容生成规划、评审、风险清单或讨论观点（内容中标注「演示角色观点」）。
- [ ] **Step 4: 测试通过后提交** `feat: add local, api and demo agent adapters`

---

### Task 3: 编排引擎、远程节点中枢与 HTTP/WS 服务

**Files:**
- Create: `server/orchestrator.js`, `server/nodeHub.js`, `server/index.js`, `server/seed.js`
- Test: `tests/orchestrator.test.js`, `tests/server.test.js`

**Interfaces:**
- Consumes: Task 1 `createDatabase` 与 Task 2 `invokeAgent`。
- Produces:
  - `parseMentions(content, members)` → `Array<member>`（匹配 `@名称`，忽略大小写；`@all`/`@所有人` 返回全部非 human 成员）。
  - `createOrchestrator({ store, broadcast, invoke, logger })` → `{ handleMessage(message), runMember(member, prompt, opts), createTaskAndAssign(data), startRoundtable(opts), roundtableAction(action), getRoundtableState() }`。
  - `attachNodeHub(wss, { store, orchestrator, broadcast, verifyToken })` → `{ getOnlineNodes() }`。
  - `startServer({ port, dbPath, seedDemo })` → `Promise<{ server, wss, close }>`。

- [ ] **Step 1: 写失败测试**
  - `parseMentions('@架构师 请评审，@all 周知', members)` 匹配正确且去重、排除人类。
  - 防循环：智能体消息未显式 @ 其他智能体时不触发；触发深度 >= 2 时拒绝继续触发。
  - 集成测试用临时文件库启动 `startServer({ port: 0, seedDemo: true })`，REST 获取 rooms/channels/members，POST 消息与任务成功，错误令牌连接 `/ws/node` 被关闭，正确令牌连接并发送 `node.register` 后 `members` 出现该远程成员。
- [ ] **Step 2: 运行测试确认失败**
- [ ] **Step 3: 实现编排与服务**
  - 全局并发 4、成员级互斥锁、5s 冷却；任务触发时自动 `doing → 执行 → review`，成功后把结果作为消息发回群频道并广播 `task.updated`。
  - 主持人拆解：优先调用房间指定主持人 OpenAI 成员，否则生成「需求梳理 / 方案设计 / 执行实现 / 质量评审」4 个子任务并指派给匹配角色关键词的成员。
  - 圆桌：状态 `{ active, topic, channelId, round, maxRounds, queue, currentIndex, currentMemberId, paused }`；异步逐轮执行，`pause`/`resume`/`skip`/`stop` 控制，结束后自动发总结系统消息。
  - `seed.js`：首次启动创建「产品研发作战室」房间、默认频道（`# 作战大厅` group、`# 深度讨论区` forum、`# 项目公告` 可再建）、4 个标注演示的角色成员（Nora 产品经理、Atlas 架构师、Forge 研发工程师、Sentry 质量评审）与欢迎帖/示例任务，并自动检测本机 Codex/Claude 在欢迎消息里提示可一键添加（不自动拉起）。
  - REST：房间/频道/成员 CRUD、`/api/local-agents` 检测、`/api/agents/test-openai`、消息 CRUD/reaction/pin、任务 CRUD、`/api/roundtable` start/control/state、`/api/runs`、`/api/network` 返回本机局域网 IPv4 列表与邀请地址/令牌；静态托管 `dist/`。
  - WS `/ws/client` 广播事件；`/ws/node` 走 `attachNodeHub`，处理 `node.register`、`node.heartbeat`、`node.status`、`run.output`、`run.result`、`run.error`。
- [ ] **Step 4: 测试全部通过后提交** `feat: add orchestration, node hub and realtime server`

---

### Task 4: 跨电脑连接器与一键脚本

**Files:**
- Create: `connector/index.mjs`, `启动群聊系统.bat`, `接入其他电脑智能体.bat`
- Test: `tests/connector.test.js`（端到端子进程连入临时中枢并回包）

**Interfaces:**
- Consumes: Task 3 `/ws/node` 协议。
- Produces: `node connector/index.mjs --url ws://HOST:8787/ws/node --token TOKEN --name NAME --adapter codex|claude|openclaw|custom --cwd DIR [--command BIN --args "a,b"]`。

- [ ] **Step 1: 写集成测试**：启动临时中枢，用 `child_process.spawn(process.execPath, ['connector/index.mjs', ...])` 连接，注入一条 `@节点名` 消息（测试用 `--adapter custom --command node --args "-e,process.stdout.write('pong:'+process.argv[1])"` 或直接回显参数），断言群里收到节点成员回复且成员来源为 `remote`。
- [ ] **Step 2: 实现 `connector/index.mjs`**
  - 使用 `ws` 包；解析 argv（不引依赖）；连接后发送 `node.register`（名称、适配器、角色、能力标签），收到 `agent.invoke` 时在远端电脑本地调用对应适配器逻辑（连接器内自带精简 CLI 调用，避免远端必须拷贝整个 server 目录），流式回传输出并回 `run.result`；30s 心跳，断线 2s/4s/8s 重连。
- [ ] **Step 3: 写两个 `.bat`**（GBK/UTF-8 BOM 安全处理：bat 内 `chcp 65001 >nul`）
  - `启动群聊系统.bat`：检查 node，`node_modules` 不存在则 `npm install`，`dist` 不存在则 `npm run build`，打开浏览器 `http://localhost:8787` 并 `npm run server`。
  - `接入其他电脑智能体.bat`：交互式询问中枢地址、令牌、智能体名称、适配器类型与工作目录，启动 `connector/index.mjs`。
- [ ] **Step 4: 测试通过后提交** `feat: add remote agent connector and launcher scripts`

---

### Task 5: Mission Control 前端与完整交互

**Files:**
- Create/Modify: `src/main.tsx`, `src/App.tsx`, `src/styles.css`, `src/types.ts`, `src/api.ts`, `src/store.tsx`
- Create components: `src/components/Sidebar.tsx`, `Topbar.tsx`, `ChatView.tsx`, `ForumView.tsx`, `BoardView.tsx`, `Composer.tsx`, `Inspector.tsx`, `AgentWizardModal.tsx`, `Avatar.tsx`, `Markdown.tsx`, `MemberBadge.tsx`
- Invoke skill: `frontend-design`（编码前加载视觉规范指导）

**Interfaces:**
- Consumes: Task 3 REST API 与 `/ws/client` WebSocket 事件。
- Produces: 三栏响应式 NEXUS 界面，完整功能：
  - 顶栏：NEXUS 标识、当前空间名、精准协作/圆桌讨论切换、WS 在线指示灯、局域网邀请地址复制、接入智能体按钮。
  - 左栏：工作群/论坛频道列表与新建频道弹层、智能体列表（在线状态点、来源标签 `本机`/`远程`/`API`/`演示`、点击选中在右栏查看）、邀请卡（房间令牌可复制，附一行接入命令）。
  - 中栏：频道内切换「群聊消息 / 任务看板」（或顶部独立分段 `群聊` `论坛` `看板`），消息 Markdown 渲染、代码块复制、回复引用、置顶、回应 emoji、转任务按钮；论坛主题帖列表 + 详情楼中楼 + 发帖表单 + 标签筛选 + 请智能体参与勾选；看板四列拖拽（HTML5 drag/drop + 状态快捷按钮）与任务详情编辑。
  - 底部 Composer：自适应高度 textarea、@ 自动补全浮层（输入 `@` 弹出成员过滤列表）、「主持人拆解」开关、发送按钮；圆桌模式下显示议题输入与轮数、开始/暂停/继续/插话/结束控制条及当前发言人进度。
  - 右栏：选中智能体详情（改名称/角色/工作目录/沙箱/模型/并发参数保存）、实时执行动态（runs 状态与耗时、输出摘要）、最近任务列表；可折叠。
  - 接入向导 Modal：本机 CLI（扫描状态卡片 + 一键添加，OpenClaw/Qoder 自定义命令入口）、API 模型（表单 + 测试连接反馈）、远程节点（选择对方智能体类型/名称/工作目录，实时生成含当前局域网 IP 与房间令牌的命令并一键复制）、演示角色（4 张角色卡一键添加）。
  - 视觉：严格按规格色板 `#0B0D12` / `#121620` / `#C4F35B` / `#5EEAD4` / `#FBBF24`；细腻网格噪点背景、玻璃边框、微光状态点、Framer Motion 入场与切换过渡、自定义滚动条、骨架/空态、Toast 通知。

- [ ] **Step 1: 实现 `src/api.ts` 与 `src/store.tsx`**（REST 封装、WS 重连与事件增量更新 state、乐观更新消息与任务）。
- [ ] **Step 2: 实现各视图与组件**，运行 `npm run build` 确保 TypeScript 与 Vite 零报错。
- [ ] **Step 3: 提交** `feat: build NEXUS mission-control frontend`

---

### Task 6: 全量测试、真实浏览器验收与文档交付

**Files:**
- Create: `README.md`
- Modify: 修复验证中发现的问题

- [ ] **Step 1: 运行 `npm test` 与 `npm run build`**，全部通过后提交修复。
- [ ] **Step 2: 启动正式服务（后台 `npm run server`）并用 Chrome DevTools MCP 验证**：
  - 页面加载无 console error；截图检查桌面 1440×900 与窄屏视觉。
  - 添加演示智能体，精准模式发 `@Forge 请给出一个三步落地计划` 收到回复。
  - 切换圆桌讨论，发起议题，观察成员依次发言并暂停/结束。
  - 发论坛帖、回复、创建任务并在看板流转。
  - 本机 spawn 一个真实 `connector` 进程连入，确认右侧/左栏出现 `远程` 成员并测试触发回包。
  - 验证本机检测 API 能返回 Codex / Claude / OpenClaw 可用状态。
- [ ] **Step 3: 编写 `README.md`**（快速启动、局域网邀请、跨公网 Tailscale/frp 接入、本机 Codex/Claude/OpenClaw/Qoder 自定义命令配置、API 模型配置、安全说明与目录结构），提交 `docs: add usage guide and complete verification`。
