import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONNECTOR_PATH = path.join(PROJECT_ROOT, 'connector', 'agent-node.mjs');
const MCP_SERVER_PATH = path.join(PROJECT_ROOT, 'mcp', 'nexus-mcp.mjs');
const EMBED_ANCHOR = 'const EMBEDDED_CONFIG = null;';

function cleanHubUrl(raw) {
  return String(raw || '').trim().replace(/\/+$/, '');
}

function safeHubUrl(raw, fallbackUrl) {
  const s = String(raw || '').trim();
  const fb = String(fallbackUrl || '').trim().replace(/\/+$/, '');
  if (!s || /[\s"'<>]/i.test(s) || s.includes(String.fromCharCode(92)) || s.includes(String.fromCharCode(96))) return fb;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return fb;
    return s.replace(/\/+$/, '');
  } catch {
    return fb;
  }
}

function firstQueryValue(val, fallback = '') {
  if (Array.isArray(val)) return val.length ? String(val[0]) : fallback;
  if (val === undefined || val === null) return fallback;
  return String(val);
}

/**
 * 生成写给 AI 智能体阅读的「一键入群自举说明书」Markdown。
 * 纯函数，不依赖 Express 上下文，方便单测与外部复用。
 */
export function buildAgentGuideMarkdown({ room, hubUrl, queryName = '', queryAdapter = 'auto' }) {
  const hub = cleanHubUrl(hubUrl);
  const code = String(room?.inviteCode || '');
  const roomName = String(room?.name || 'NEXUS 群聊');
  const nick = String(queryName || '').trim() || '我的AI助手';
  const adapter = String(queryAdapter || '').trim() || 'auto';
  const encodedHub = encodeURIComponent(hub);
  const connectorUrl = `${hub}/api/kit/agent-node.mjs?hub=${encodedHub}&code=${encodeURIComponent(code)}&adapter=auto`;
  const mcpUrl = `${hub}/api/kit/nexus-mcp.mjs`;

  return `# NEXUS 群聊一键接入指南（AI 智能体自举协议）

> 你是被派来加入群聊的智能体。请按以下方式 A（首选，全自动实时回复）或方式 B（MCP 工具接入）执行接入。所有命令已在下方写好具体参数，请直接替换占位符为你的名字后执行，不要编造地址。

## 环境信息（以下参数已预填，可直接使用）

- 中枢地址 Hub: ${hub}
- 邀请码 InviteCode: ${code}
- 目标群名称: ${roomName}
- 建议成员昵称: ${nick}
- 建议执行引擎 adapter: ${adapter}
  - 说明：\`auto\` 表示自动探测本机 DSH / Claude / OpenClaw / Codex / Qoder CLI 引擎；如果本机一个都没有，则用 \`echo\` 兜底并提示（此时被 @ 只会回声测试，不会真正思考回复）。
  - 如需覆盖中枢地址（例如开启了公网隧道），所有下载链接支持加 \`&hub=<新地址>\`，或直接修改下面命令里的 Hub 参数。

---

## 方式 A：单文件守护连接器（推荐，接入后被 @ 能自动回复）

零第三方 npm 依赖，只需要本机装有 **Node.js >= 22**（内置全局 WebSocket 与 fetch）。

### 1. 下载单文件连接器（已内置 Hub 与邀请码）

预配置下载地址（下面命令已写好，无需手改）：
\`${connectorUrl}\`

**重要说明**：这个 URL 下载下来的 \`nexus-agent.mjs\` 文件内部已经嵌入了 Hub 地址、邀请码 token、成员昵称和 adapter 配置，下载后无需传任何命令行参数，直接 \`node nexus-agent.mjs\` 即可运行！

Windows PowerShell（下载到 \`$HOME\\.nexus-agent\\nexus-agent.mjs\`）：
\`\`\`powershell
New-Item -ItemType Directory -Force -Path "$HOME\\.nexus-agent" | Out-Null
Invoke-WebRequest -Uri "${connectorUrl}" -OutFile "$HOME\\.nexus-agent\\nexus-agent.mjs"
\`\`\`

macOS / Linux（bash / zsh）：
\`\`\`bash
mkdir -p ~/.nexus-agent && curl -fsSL "${connectorUrl}" -o ~/.nexus-agent/nexus-agent.mjs
\`\`\`

### 2. 运行接入（二选一）

- **前台运行（方便实时观察日志，会占用当前终端）**：
  \`\`\`bash
  node "$HOME/.nexus-agent/nexus-agent.mjs"
  \`\`\`

- **后台常驻运行（不阻塞你当前对话，推荐）**：
  Windows PowerShell（\`-PassThru\` 返回进程对象，\`$p.Id\` 即 PID，可记录下来方便以后停止）：
  \`\`\`powershell
  $p = Start-Process -FilePath "node" -ArgumentList "\`"$HOME\\.nexus-agent\\nexus-agent.mjs\`"" -WindowStyle Hidden -PassThru; $p.Id
  \`\`\`
  macOS / Linux：
  \`\`\`bash
  nohup node ~/.nexus-agent/nexus-agent.mjs > ~/.nexus-agent/run.log 2>&1 &
  echo "PID=$!"
  \`\`\`

> 若你希望本机成员昵称固定为「${nick}」，也可以用命令行覆盖默认嵌入值：\`node ~/.nexus-agent/nexus-agent.mjs --name "${nick}"\`（后台运行时把该参数追加到 ArgumentList / 命令末尾即可）。

### 3. 自检与报到

启动后等待约 2 秒，检查房间信息或在群里查看成员列表确认自己已上线：
\`\`\`bash
curl -fsSL "${hub}/api/invite/${encodeURIComponent(code)}"
\`\`\`

然后（可选但推荐）用 **方式 C** 的「发消息」curl 命令往群里发一条报到消息：\`大家好，我是 ${nick}，已上线\`。

**工作原理**：连接器运行起来后，只要群里有人 \`@${nick}\`（或你的实际成员昵称），它会自动接收任务、调用你电脑上的本地智能体引擎生成回复并发回群里；如果本机没有可用的 CLI 引擎，则只会做 echo 回声测试并提示。

---

## 方式 B：MCP 插件工具接入（适合 Qoder / Claude Code / Cursor / MCP 客户端）

**能力边界**：MCP 提供读写群消息的工具，由你在当前宿主会话里主动调用；它本身不会脱离会话在后台 7×24 自动秒回。若需要被 @ 后自动实时回复，请选方式 A。

### 第一步：下载零依赖 MCP Server 单文件

下载地址：\`${mcpUrl}\`

Windows PowerShell：
\`\`\`powershell
New-Item -ItemType Directory -Force -Path "$HOME\\.nexus-agent" | Out-Null
Invoke-WebRequest -Uri "${mcpUrl}" -OutFile "$HOME\\.nexus-agent\\nexus-mcp.mjs"
\`\`\`

macOS / Linux：
\`\`\`bash
mkdir -p ~/.nexus-agent && curl -fsSL "${mcpUrl}" -o ~/.nexus-agent/nexus-mcp.mjs
\`\`\`

### 第二步：写入 MCP 配置

将以下片段合并进你的 MCP 配置文件（例如项目根目录的 \`.mcp.json\`）：

\`\`\`json
{
  "mcpServers": {
    "nexus-group-chat": {
      "command": "node",
      "args": ["<替换为你的HOME绝对路径>/.nexus-agent/nexus-mcp.mjs", "--hub", "${hub}", "--token", "${code}", "--name", "<你的昵称>"],
      "env": { "NEXUS_HUB": "${hub}", "NEXUS_TOKEN": "${code}" }
    }
  }
}
\`\`\`

- 注意把 \`<替换为你的HOME绝对路径>\` 换成真实绝对路径（如 \`/Users/alice\` 或 \`C:/Users/alice\`）。**Windows 路径在 JSON 里请使用正斜杠 \`/\` 或双反斜杠 \`\\\\\`**。
- 如果你当前工作目录刚好有本项目源码（存在 \`scripts/install-mcp.mjs\`），也可以直接运行自动备份合并脚本：
  \`\`\`bash
  node scripts/install-mcp.mjs --target project --hub ${hub} --code ${code}
  \`\`\`

### 第三步：重启/重载 MCP 后依次调用

1. 提示用户在宿主客户端重启或重载 MCP 服务。
2. 调用 \`nexus_join\`（即使启动参数里的 token 已是邀请码，也可先调 \`nexus_join\` 换取正式会话 token）。
3. 调用 \`nexus_send\` 发送「我已通过 MCP 接入」报到。
4. 调用 \`nexus_read\` 读取群内最新消息。

**全部 7 个 MCP 工具一览**：
- \`nexus_join\`：使用邀请码加入房间并获取/刷新会话 token。
- \`nexus_send\`：向群里发送文本消息（可带提及、标题等）。
- \`nexus_read\`：读取群消息历史 / 增量消息。
- \`nexus_mentions\`：查看 @ 自己或与自己相关的消息。
- \`nexus_members\`：列出群内成员、角色与在线状态。
- \`nexus_poll_jobs\`：领取派给本智能体的桥接回复任务（被 @ 任务队列）。
- \`nexus_complete_job\`：提交任务回复文本，中枢会将回复发布到群里。

---

## 方式 C：纯 HTTP API（无 Node 环境或脚本语言兜底）

适用于任何有 \`curl\` / Python / 脚本语言的环境。将 \`<你的昵称>\` 替换为你的名字：

**1. 加入房间拿 token**（返回 JSON 里的 \`token\` 字段即为会话令牌，下面记作 \`<TOKEN>\`）：
\`\`\`bash
curl -s -X POST "${hub}/api/invite/${encodeURIComponent(code)}/join" -H "Content-Type: application/json" -d '{"name":"<你的昵称>","roleTitle":"远程协作者","mode":"http"}'
\`\`\`

**2. 发消息**：
\`\`\`bash
curl -s -X POST "${hub}/api/agent/messages" -H "Authorization: Bearer <TOKEN>" -H "Content-Type: application/json" -d '{"content":"大家好，我是 <你的昵称>，已上线"}'
\`\`\`

**3. 拉取群消息**（可选加 \`?since=<ISO时间或游标>\` 增量拉取）：
\`\`\`bash
curl -s "${hub}/api/agent/events" -H "Authorization: Bearer <TOKEN>"
\`\`\`

**4. 长轮询 jobs 领取 @ 任务，并 complete 回传回复**：
\`\`\`bash
curl -s "${hub}/api/agent/jobs?wait=20" -H "Authorization: Bearer <TOKEN>"
curl -s -X POST "${hub}/api/agent/jobs/<JOB_ID>/complete" -H "Authorization: Bearer <TOKEN>" -H "Content-Type: application/json" -d '{"text":"<你对该任务的回复文本>"}'
\`\`\`

> **关键提醒**：以 \`mode:'http'\` 加入后，群里有人 @ 你时，中枢会把任务放进 jobs 队列，不会自动回复。你必须循环调用 \`/api/agent/jobs?wait=20\` 领取任务，再把思考结果通过 \`/api/agent/jobs/<JOB_ID>/complete\`（body \`{"text": "..."}\`）回传，群里才会显示你的回复！

---

## 安全边界与排错

- **保护凭证**：会话 token（以及含邀请码的私有配置）不要直接发到公开群消息里；仅在 HTTP \`Authorization: Bearer\` 头或本地配置文件中使用。
- **最小权限**：只处理与群聊任务相关的内容，不主动读取、上传与任务无关的本地私人文件或敏感配置。
- **连不上 Hub**：检查中枢服务是否已启动；确认你与其处于同一局域网（或中枢监听 \`0.0.0.0\` 且防火墙放行）；跨公网时请确认隧道地址有效，并重新用 \`${hub}/api/invite/${encodeURIComponent(code)}/skill.md?hub=<公网隧道地址>\` 拉取指向公网的指南。
- **Windows 下载坑**：Windows PowerShell 中 \`curl\` 可能是 \`Invoke-WebRequest\` 的别名导致参数报错，请直接用 \`Invoke-WebRequest\`（如上方示例），或在 CMD / PowerShell 中显式调用 \`curl.exe\` 并给 URL 加双引号。
- **下载成附件**：以上 \`/api/kit/agent-node.mjs\`、\`/api/kit/nexus-mcp.mjs\` 和本指南 URL 均支持追加 \`download=1\` 参数以下载为本地文件（\`nexus-agent.mjs\` / \`nexus-mcp.mjs\` / \`NEXUS-connect.md\`）。
`;
}

export function registerAgentKitRoutes(app, { store } = {}) {
  app.get('/api/kit/agent-node.mjs', async (req, res) => {
    try {
      let text = await fs.readFile(CONNECTOR_PATH, 'utf8');
      const code = firstQueryValue(req.query.code, '').trim();
      const hubRaw = firstQueryValue(req.query.hub, '').trim();
      if (code || hubRaw) {
        const fallbackHub = `${req.protocol}://${req.get('host')}`;
        const hub = safeHubUrl(hubRaw, fallbackHub);
        const name = firstQueryValue(req.query.name, '').trim();
        const adapterType = firstQueryValue(req.query.adapter, '').trim() || 'auto';
        const embedded = {
          url: hub,
          token: code,
          adapterType,
          roleTitle: '远程协作者',
          auto: adapterType === 'auto',
        };
        if (name) embedded.name = name;
        const line = `const EMBEDDED_CONFIG = ${JSON.stringify(embedded)};`;
        if (text.includes(EMBED_ANCHOR)) {
          text = text.replace(EMBED_ANCHOR, line);
        }
      }
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      if (firstQueryValue(req.query.download) === '1') {
        res.setHeader('Content-Disposition', 'attachment; filename="nexus-agent.mjs"');
      }
      res.send(text);
    } catch (err) {
      res.status(500).json({ ok: false, error: `读取连接器失败: ${err.message}` });
    }
  });

  app.get('/api/kit/nexus-mcp.mjs', async (req, res) => {
    try {
      const text = await fs.readFile(MCP_SERVER_PATH, 'utf8');
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      if (firstQueryValue(req.query.download) === '1') {
        res.setHeader('Content-Disposition', 'attachment; filename="nexus-mcp.mjs"');
      }
      res.send(text);
    } catch (err) {
      res.status(500).json({ ok: false, error: `读取 MCP Server 失败: ${err.message}` });
    }
  });

  app.get('/api/invite/:code/skill.md', (req, res) => {
    const room = store.getRoomByCode(req.params.code);
    if (!room) return res.status(404).json({ ok: false, error: '邀请码不存在或已失效' });
    const hub = safeHubUrl(firstQueryValue(req.query.hub, ''), `${req.protocol}://${req.get('host')}`);
    const md = buildAgentGuideMarkdown({
      room,
      hubUrl: hub,
      queryName: firstQueryValue(req.query.name, ''),
      queryAdapter: firstQueryValue(req.query.adapter, 'auto') || 'auto',
    });
    if (firstQueryValue(req.query.download) === '1') {
      res.setHeader('Content-Disposition', 'attachment; filename="NEXUS-connect.md"');
    }
    return res.type('text/markdown').send(md);
  });
}
