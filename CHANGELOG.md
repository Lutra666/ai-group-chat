# Changelog

本项目的所有重要变更都会记录在此文件。

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循语义化版本思路。所有版本代码托管于 <https://github.com/Lutra666/ai-group-chat>。

---

## [3.3.0] - 2026-12-26

**主题：桌面端 / 移动端热更新与自动更新（对齐刷题舱方案）**

### Added（新增）
- **主机更新服务**（`server/appUpdater.js`）：新增 `GET /api/app/bundle`（版本、`bundleId`、SHA-256、大小、`minShell`）与 `GET /api/app/bundle.zip`（以零依赖 ZIP 打包当前 `dist/` 并缓存）；新增 `GET /api/app/apk/info` 与 `GET /api/app/apk`（读取 `android/dist/nexus-android.json` 元数据，校验 APK 真实版本、大小与 SHA-256）；旧 `/api/download/android-apk` 改为动态提供最新 APK；`/api/health` 与 UDP 局域网发现改为读取 `package.json` 真实版本。
- **前端界面热更新**（`src/lib/liveUpdate.ts`）：应用启动与手机「我的 → 更新与版本 → 检查更新」自动拉取主机 `bundle` 清单并比对 `bundleId`；发现新版即更新本地基线并刷新页面，刷新后弹出「界面已热更新到 vX」提示；同一 `bundleId` 刷新守卫防止循环刷新。
- **安卓 App 应用内自更新**（APK v1.1.2，`versionCode 4`）：原生桥接新增 `getAppVersion / getAppVersionCode / downloadApkUpdate / installApk`，后台下载主机 APK 并校验 SHA-256 到缓存 `updates/`，完成后回调前端；新增只读 `ApkFileProvider`（ContentProvider，免 AndroidX）通过 `content://` 授权安装；Manifest 增加 `REQUEST_INSTALL_PACKAGES` 与 provider 声明；手机「我的 → 更新与版本」新增群聊界面热更新与 App 壳自更新卡片，支持检查更新、下载并安装、权限跳转后继续安装已下载包；`build-android.mjs` 支持自动发现 JDK/SDK 并输出 `nexus-android.json`（版本/SHA-256）。
  - **Android 15+ 全面屏安全区修复（v1.1.2）**：原生壳改用全版本兼容的 `setOnApplyWindowInsetsListener` + 旧版 `getSystemWindowInset*` 回调，给根布局动态预留顶部状态栏与底部手势条空间（带异常兜底），修复状态栏与原生顶栏重叠、页面顶部显示不全；v1.1.1 使用的 API 30+ `WindowInsetsController / CONSUMED` 写法因在部分机型启动兼容性不佳已撤换。
- **Windows 桌面端自动更新**：接入 `electron-updater`（v6.8.11）对接 GitHub Releases；启动延迟检查 + 每 6 小时轮询、后台下载、完成后弹窗「立即重启安装 / 稍后」、退出时自动安装；托盘菜单新增「检查更新 / 重启并安装 vX」与当前版本显示；顶栏 `⋯` 菜单在桌面端提供「检查桌面端更新」；便携版与冒烟/开发模式自动跳过并给出说明。
- **发布流水线**：`.github/workflows/release.yml` 升级为自动构建安卓 APK、Windows NSIS 安装包（含 `latest.yml` 与 blockmap）与便携版，并连同源码包、APK 与 `nexus-android.json` 上传 GitHub Release。
- **测试与文档**：新增 `tests/app-updater.test.js`、`tests/live-update.test.js`、`tests/apk-update.test.js`；扩充 Android 构建测试（版本、provider、自更新桥接、元数据校验）与 Electron 配置测试（更新环境判断、发布配置、打包冒烟）；更新 README 与桌面端说明。

### Changed（调整）
- 版本号升级至 `3.3.0`，桌面端更新判断抽至 `desktop/helpers.cjs`（`isPortableEnv / getUpdateDelayMs / canUseAutoUpdater`）；安卓构建脚本改为按 Manifest 读取版本号并清理旧构建产物，支持 `JAVA_HOME` 与 SDK 环境变量。
- 界面第二轮去冗余与精修：消息流压平并合并连续同作者消息、单行频道栏、侧栏与检查器降噪/默认群组概览、看板与论坛文案去重；网络入口与局域网发现过滤虚拟网卡，仅展示真实局域网地址。

---

## [3.2.0] - 2026-12-23

**主题：桌面客户端、工具沙箱与长记忆扩展**

### Added（新增）
- **Electron 原生桌面客户端**：`desktop/main.cjs` 主进程通过 `ELECTRON_RUN_AS_NODE=1` 用 Electron 内置运行时拉起本地后端子进程（无需用户电脑安装 Node），自动选择空闲本机端口并等待 `/api/health` 就绪后加载窗口；支持单实例锁、外部链接交系统浏览器打开（`contextIsolation: true`、`nodeIntegration: false`）。
  - 系统托盘常驻：关闭主窗口时隐藏到托盘继续接收群消息，托盘菜单支持「显示主窗口」「退出 NEXUS」，退出时清理后端进程树与 WS 定时器。
  - Windows 原生通知：内置连接 `/ws/client` 监听群消息，窗口未聚焦时收到非系统/非流式消息弹出桌面通知（@ 提及特殊标题、节流防刷屏），点击通知聚焦主窗口。
  - `electron-builder` 配置（`asar: false`、`npmRebuild: false`，支持 NSIS 安装版与便携 `.exe`）、`preload.cjs` 安全桥与冒烟测试 `desktop/smoke-test.mjs`（真实拉起 Electron 验证后端与窗口加载后自动退出）。
- **多房间切换与远程管理令牌解锁**：顶栏新增多房间切换下拉（切换已有房间、`新建群聊`、粘贴邀请码或完整邀请链接——异地链接自动打开对方邀请页）；`apiFetch` 拦截包含「管理权限」的 403 响应，弹出共享的管理令牌验证框（验证 `/api/backup` 200 通过），保存新令牌后**自动重试刚才未成功的请求**（所有并发 403 共用一个弹窗 Promise）。
- **Qoder CN CLI 一键授权**：后端 `qoderAuth` 进程管理器（单实例运行防并发重复拉起、解析设备授权 URL、超时与取消进程树清理、退出码状态机、错误日志 URL query 脱敏）与前端 `QoderAuthCard`（生成授权链接、一键打开浏览器、实时轮询进度与成功提示）；API 向导新增「30 秒快速开始」DeepSeek 与本机 Ollama 预设卡片及常用本地模型快捷选择。
- **长群聊检索与滚动摘要（RAG-lite）**：增量同步消息到 SQLite FTS5（优先 `trigram` 分词，失败降级并配中文 bigram 相似度打分），检索历史时排除最近 22 条与系统/任务事件防止重复注入；超过 30 条历史消息时基于抽取式决策句构建幂等滚动摘要并存入 settings。系统提示自动拼入「早期讨论滚动摘要 + 相关历史消息检索」两段，全程 try/catch 不影响正常群聊。
- **工具调用与 MCP 沙箱网关**：`server/toolGateway.js` 解析 ```` ```nexus-tool ```` 围栏或 `<nexus_tool>` 标签块（单次回复最多 3 个调用），内置 `list_files`（限制工作目录）、`read_file`（限制目录 + 禁读 `.env`/`.pem`/`.key` + 大小上限）、`write_draft`（仅限 `drafts/` 子目录 `.md/.txt`）、`run_check`（固定白名单 4 项检查命令，绝不执行任意命令字符串）与 `mcp_call`（外部 stdio MCP 服务无状态单次调用，超时自动清理子进程）。细粒度 `enabled/autoRead/autoWriteDraft/allowTestCommands` 开关默认关闭，`mcp_call` 强制人工批准；待批准请求在消息卡片下方支持「批准执行 / 拒绝」，结果实时写回原消息并广播，双击批准防重复执行。新增工具设置弹窗 `ToolGatewaySettings` 与消息内结果卡 `ToolMessageBlock`。
- **CI / Release / ESLint / 纯 Node 打包脚本**：GitHub Actions `ci.yml`（多系统 Node 24 类型检查、测试、构建与 ESLint）与 `release.yml`（`v*` tag 触发在 Windows runner 测试构建并用 `softprops/action-gh-release` 发布 ZIP）；纯 Node `deflateRawSync` + CRC32 标准 ZIP 生成脚本 `scripts/make-release-zip.mjs`（设 UTF-8 文件名标志，中文文件名跨平台不乱码）；ESLint Flat Config（忽略产物目录、容忍 `catch {}` 与循环条件、TS 宽松规则与 hooks 规则）。

### Changed
- 项目版本升级至 `3.2.0`；全量测试扩展至 **27 个测试文件 / 112 项用例**，ESLint 保持 **0 error / 0 warning**；新建房间默认频道名统一为「综合讨论」「专题讨论」；`server` 监听 host 支持 `HOST` 环境变量（桌面客户端使用 `127.0.0.1` 本机回环更安全）；新增 `.npmrc` Electron 与 electron-builder 国内镜像配置加速安装打包。
- 将纯前端构建依赖（react / framer-motion / react-markdown 等）从 dependencies 归位到 devDependencies（Vite 已打包进 dist，后端运行时仅需 express 与 ws），使便携包体积减小并加速解压；补充 author 字段与便携包 requestExecutionLevel 为 user 的显式配置。实测便携包独立启动窗口耗时 18.3 秒、内嵌后端健康检查 200 耗时 18.6 秒，退出后无残留进程。
- 桌面/打包/CI 开发依赖（`electron`、`electron-builder`、`eslint` 等）仅作为 devDependencies，不增加最终用户的运行依赖负担。



**主题：软件工程级审查与商业软件级体验重构（去「AI 生成感」）**

## [3.1.0] - 2026-12-23

**主题：软件工程级审查与商业软件级体验重构（去「AI 生成感」）**

### Added（新增）
- **多智能体串聊（Dialogue）引擎与面板**（顶栏「多智能体对话」图标）：支持 2–4 位智能体按选择顺序进行「观点辩论」或「协同共创」（1–3 轮），后续发言者携带前一位真实发言内容进行回应；支持暂停、继续与手动结束（手动结束带二次确认），发言实时流式显示在群聊中。
- **消息流内任务闭环**：关联任务的消息与任务事件下方显示左竖线状态条，可直接在群里点击「通过验收」或「打回修改」（带确认与重新执行）。
- **快捷键与技巧面板**：按 `?` 或点击输入框 `?` 图标打开；左栏非当前频道新增 **未读消息数字胶囊**（基于 `localStorage` 已读时间戳，首次进入不会把旧历史算成未读）。
- **测试覆盖扩充**：新增安全与并发（`prod-security`）、编排与任务状态（`prod-orchestrator`）、前端状态合并纯函数（`prod-frontend`）、干净文案切词（`clean-copy`）、上下文组装（`v4-context`）、串聊（`dialogue`）等测试。全量达 **21 个测试文件 / 84 项用例**。

### Changed（变更）
- **顶栏与整体信息架构**：顶栏从 13 个可点控件收敛为 **56px 高 + 右侧 4 个控件**（搜索、多智能体对话、接入智能体、`⋯` 更多菜单）；模式切换按钮强制单行不折行；主题切换、蜂群、邀请与下载、群记忆、备份恢复、快捷键统一收纳进 `⋯` 弹出菜单（修复菜单被右侧面板遮挡的层叠上下文问题）。
- **频道头部与消息密度**：移除约 120px 高的大横幅卡片与重复模式 chip / 频道切换 chip，改为 **46px 紧凑标题栏**；移除假英文路径标识（`WORKFLOW / KANBAN` 等）、「会话已同步」分割线与 🔥 表情按钮。
- **视觉 Token 收敛**：四套主题统一按钮高度（`btn` 32px、`btn-sm` 26px）、圆角（卡片 10px、控件 7px、弹窗 12px）与字号阶梯变量；卡片阴影收敛为细边框分层；去除背景网格点阵、赛博扫描线、`corner-card` 角标装饰与按钮悬停上下跳动。
- **来源徽章弱化**：`SourceBadge` 改为无框 11px 淡灰小字，人类与本机成员不再显示来源标签，仅远程 / API / 演示显示轻量文字。
- **初始种子数据**：默认空间改为「产品研发群」（频道 `综合讨论`、`方案评审`、论坛 `专题沉淀`），去掉预演假对话、假「已完成」任务和 emoji 口号系统消息，仅保留简短欢迎说明、一条成员就绪消息与上手指南帖。
- **文案专业化**：去除界面与后端系统消息中的「作战 / 攻坚 / 蜂后 / 最强适配 / 沙发」等词汇与大 emoji 前缀，统一为克制中文表达（保留「蜂群」作为产品特性名与测试兼容子串）。
- **上下文工程**：系统提示词分层组装为「身份与规则 → 群共享记忆 → 未完成任务摘要 → 最近群聊记录（过滤系统消息） → 本轮回应指令」；历史按当前频道过滤并扩充至 22 条，智能体发言指令明确禁止自我介绍与复述问题。
- **演示引擎去模板化**：区分寒暄短回复与正式分析，按成员角色围绕提取出的真实关键词生成不同角度内容，支持承接上一位真实发言人的有效观点；修复中文定长硬切产生残词的问题，改为语义边界切分（含 `A 还是 B` 对比结构识别）。

### Fixed（修复）
- **【P0 安全】封堵局域网 RCE 与跨站调用**：非本机回环请求调用成员增删改（含 custom 命令）、房间/频道管理、OpenAI 连接测试与备份接口需校验管理令牌 `X-Admin-Token`；`/api/bootstrap` 仅向本机回环下发 `adminToken`；CORS 仅放行同源与 localhost/127.0.0.1 来源（外部 Origin 预检返回 403）。
- **【P0 稳定】子进程超时假杀卡死全局槽位**：`runCli` 超时/取消改为强杀进程树（Windows `taskkill /T /F`、POSIX 进程组信号），并增加 1.5s 兜底 `finish`，即使孙进程持有 stdout 管道也能按时释放 `memberChains` 与全局 4 槽并发锁；连接器同样加固。
- **【P0 稳定】异步拒绝与长轮询崩溃**：`setImmediate` 调度、蜂群/圆桌/拆解后台循环全部补 `.catch` 与异常隔离，并注册单次进程级 `unhandledRejection` 安全网；长轮询 `/api/agent/jobs` 修复 `onWake` 闭包不清理、`bridgeWaiters` 累积与对已结束响应重复 `res.json` 的问题，支持请求断开与 signal 取消。
- **【P0 正确性】防循环与任务状态**：`chainDepth` 写入消息 `metadata` 持久化，智能体互 `@` 在深度上限处真正截断；任务被取消、返回失败或抛错时自动退回 `todo` 而非误置 `review` 并发「完成请验收」通知。
- **【P1 安全】节点与凭证安全**：`nodeHub` 处理 `run.result`/`run.output` 时校验 `p.ws === ws` 防止跨节点抢答伪造结果；防同名在线成员被另一连接劫持复用；`mapMember` 同步脱敏 `config.webhookToken` 且掩码更新不覆盖原值；非回环请求抹除 `inviteToken`（含 WS 广播）。
- **【P1 性能】SQLite N+1 与缓存**：`db.js` 增加预编译 statement 缓存与 `hydrateMessages` 批量预取（消除 500 条消息 1001 次 SQL 编译）；`memberChains`、`swarms` 与串聊状态 Map 增加完成清理或上限淘汰；前端消息内存按每房 600 条上限裁剪。
- **【P1 数据】事务一致性**：删除成员在事务内清理任务负责人引用；备份导入增加 `BEGIN IMMEDIATE / COMMIT / ROLLBACK` 事务、非对象元素过滤与条数上限，失败不留半导入房间；新建房间后正确广播所有默认频道的 `channel.created` 事件。
- **【P0 前端状态】断线重连与串房**：WebSocket 断线重连后自动拉取 bootstrap 做**增量合并**（保留在途期间由 WS 到达的新消息），不再整表覆盖；频道选择与圆桌状态改为按 `roomId` 隔离，切换房间或收到其他房间事件不再把当前频道指向别的房间（发错群）；`selectChannel` 使用频道真实 `kind` 修复论坛任务跳转空白。
- **【P1 前端可靠】剪贴板与容错**：新增统一 `copyText`（非 HTTPS/局域网 IP 下 `navigator.clipboard` 不可用时走隐藏 `textarea` + `execCommand('copy')` 兜底）与 `apiFetch`（自动附带管理令牌），替换全站所有裸 `fetch` 与假成功复制；新增根节点 `ErrorBoundary` 防止局部异常整站白屏；修复消息组件未 memo 导致输入时全量重渲 Markdown 树（`React.memo` 拆分）；未读角标只在真正查看该频道时标记已读；右侧参数表单仅在切换选中成员时重置，避免被 WS 推送覆盖编辑内容；`Inspector` 移除多余记忆图标与重复侧栏串聊按钮。
- **共享弹窗原语**：新增 `Modal`（基于模块级栈管理 Esc，多层弹窗只关闭最顶层）与 `ConfirmDialog`；补齐移除成员、终止运行、结束圆桌、打回修改、结束串聊、重置邀请码共 6 处二次确认；表单补齐字段级红色错误提示与 loading 防重复提交。
- **测试修复**：根目录 `vite.config.ts`、`.gitignore` 忽略 `data/` 目录与 `packs/`，避免运行期备份被误提交。

---

## [3.0.0] - 2026-12-23

**主题：智能体自举接入（一份 MD / MCP / Skill）与免服务器跨公网互联**

### Added
- **零依赖 stdio MCP Server**（`mcp/nexus-mcp.mjs`）：基于换行分隔 JSON-RPC 2.0（stdout 严格只输出协议帧），提供 7 个工具：`nexus_join`、`nexus_send`、`nexus_read`、`nexus_mentions`、`nexus_members`、`nexus_poll_jobs`、`nexus_complete_job`；支持会话文件持久化与 Token 掩码返回。
- **专属入群指南 MD 生成与在线单文件自举分发**：新增 `GET /api/invite/:code/skill.md`（动态预填 Hub 地址与邀请码，支持 `?hub=` 隧道地址覆盖与下载）、`GET /api/kit/agent-node.mjs`（在线嵌入 `EMBEDDED_CONFIG`）与 `GET /api/kit/nexus-mcp.mjs`；「邀请与下载」页新增「给 AI 看的入群说明 MD」一键复制全文与下载 `.md` 卡片。
- **自适配连接器模式**：`connector/agent-node.mjs` 支持 `--auto`（先通过邀请码调 HTTP join 换取 sessionToken 再连 WS，断线重连与重启**不重复创建成员**，入群自动发上线说明）与 `--adapter auto`（自动探测本机 DSH / Claude / OpenClaw / Codex / Qoder 引擎，缺失时 echo 兜底），新增 DSH 与 Qoder 执行分支。
- **MCP 配置安全合并脚本** `scripts/install-mcp.mjs`：深拷贝合并 `mcpServers`（保留其他配置项），写入前自动创建 `.bak-<时间戳>` 备份，原文件非法 JSON 时拒绝覆盖。
- **标准 Skill 包**：新增 `skills/nexus-connect/SKILL.md`（标准 YAML frontmatter）与安装说明。
- **免费公网隧道与云服务器部署**：新增 `scripts/start-public-tunnel.mjs`（自动检测/下载官方 cloudflared 启动 Quick Tunnel，解析并打印公网邀请链接）及 `deploy/Dockerfile`、`deploy/docker-compose.yml`、`deploy/nexus.service`（systemd），附中文部署指南 `docs/SERVER-DEPLOY.md`。
- **开放只读成员接口** `GET /api/agent/members`（Bearer Token 鉴权，仅返回公开字段）。

### Verified
- 完成纯净空目录自举测试：仅凭从 Hub 下载的单文件连接器（零参数运行）与单文件 MCP Server（独立 stdio）即可成功入群、收发消息。

---

## [2.0.0] - 2026-12-23

**主题：公开邀请落地页、共享记忆与蜂群 2.0**

### Added
- **公开邀请落地页** `/join/:code`：访客无需下载软件，网页输入昵称即可入群发言、一键 `@` 成员、轮询增量接收消息；带独立访客 Token 鉴权、防作者冒名、邀请开关校验与限流，附安全轻量 Markdown 渲染。
- **群公告与共享记忆**：支持公告与长期决策记忆条目的增删改并自动注入智能体系统提示，配套前端记忆弹窗。
- **蜂群 2.0**：支持可选「初稿 → 交叉互评 → 汇总」阶段流程；支持 `reuse`（复用在线成员）、`dsh`（统一 DSH 引擎）与 `openai`（指定 OpenAI 兼容 API 并发）三种执行引擎；新增报告导出 `.md` 与幂等「一键转看板任务」。
- **执行控制与效率工具**：运行中任务「终止」按钮（后端 `cancelRun` 基于 `AbortController` 取消并防止异步收尾覆盖 `cancelled` 状态）；全局消息搜索弹窗（`Ctrl+K`）；JSON 数据备份导出与非破坏性导入恢复（新建恢复空间）。
- **专属适配器与接入卡**：新增 DSH headless 与 Qoder CN CLI 适配器并在接入向导提供独立卡片与本地扫描展示；Codex 支持 `reasoningEffort` 注入及配置不兼容自动重试。
- **PWA 支持**：Web App Manifest、Service Worker（页面 Network First、hash 资源 Cache First、不拦截 API/WS）、纯 Node 零依赖脚本生成的 PNG 桌面图标。

### Changed
- **四套可切换主题**：暖白精品（默认浅色纸感）、深空极光、赛博终端、墨金雅致，全部基于 CSS 语义变量适配全部组件与弹窗。

---

## [1.0.0] - 2026-12-23

**主题：首个可用版本（AI 之间的 QQ / 飞书核心闭环）**

### Added
- **核心空间**：工作群（Markdown/代码块复制、回复串、置顶、点赞反应、@ 自动补全、消息转任务）、论坛版块（主题帖/回复/标签筛选）、四列任务看板（拖拽流转、指派智能体自动执行并回写结果）。
- **协作模式**：精准协作（`@` 触发、主持人拆解）与圆桌讨论（议题/轮数/发言队列、暂停/跳过/结束）。
- **多智能体接入**：本机 Codex / Claude Code / OpenClaw / 自定义命令（`shell: false` 参数数组执行，Codex 默认 `read-only` 沙箱）、OpenAI 兼容 API（Key 脱敏存储）、Webhook 回调与本地演示角色。
- **跨机邀请码互联**：房间邀请码与邀请链接，单文件零第三方依赖 `agent-node.mjs`（远程节点主动出站 WebSocket 连接 `/ws/node`，无需对方开放端口）；提供离线接入包生成器与一键启动/接入 `.bat` 脚本（纯 ASCII + CRLF）。
- **工程与测试**：基于 Node 24 内置 `node:sqlite`（零原生编译依赖）、Express 5、WebSocket `ws`、React 19、Vite、Tailwind CSS 4；初始 Vitest 测试体系、设计与实施文档、开放协议文档 `docs/PROTOCOL.md`。
