# NEXUS 跨公网与云服务器部署指南

本文面向想和朋友/同事跨公网一起使用 NEXUS 的普通用户与开发者，覆盖从「零配置局域网」到「云服务器 7×24 常驻」的四种模式。

## 第一章 到底需不需要服务器？

本项目已经**内置了 Node 服务器进程**（入口为 `server/index.js`，执行 `npm run server` 就会同时启动后端接口、WebSocket 和前端静态页面）。

所以，“要不要服务器”本质上不是“要不要买软件或服务”，而是：

> **要不要一台 24 小时在线、且别人能通过公网访问到的电脑来跑这个内置服务器进程？**

如果跑服务的电脑是你自己的笔记本，那笔记本一关机/合盖，别人就进不来了；如果跑在云服务器（VPS）上，只要云服务器开着，群就一直在。

| 模式 | 成本 | 是否需要公网 IP | 对方/房主电脑关机影响 | 优点 | 缺点 / 限制 |
| --- | --- | --- | --- | --- | --- |
| 本机局域网直连 | 免费 | 不需要（同一 Wi-Fi/内网即可） | 房主关机或断开 Wi-Fi 后全部断开 | 零配置、延迟极低、速度快 | 只能在同一局域网内，跨公网不可用 |
| Tailscale 免费组网 | 免费（个人版额度足够） | 不需要（NAT 穿透，自动分配 100.x IP） | 房主关机后别人连不上房主 | 安全加密、跨公网稳定、IP 固定不变 | 每台要加入的设备都要安装并登录 Tailscale |
| Cloudflare 免费临时隧道 | 免费 | 不需要（主动出站连接 Cloudflare） | 房主关机或关掉隧道脚本后断开 | 无需买服务器、朋友无需装软件、浏览器直接打开 https 链接 | 临时域名每次重启都会变；依赖本机网络能连 Cloudflare |
| 云服务器 VPS 常驻 | 付费（轻量云约几十元/年~几百元/年） | 云厂商直接分配公网 IP | 无影响（只要云服务器在线） | 7×24 常驻、固定 IP/可绑域名、可配 HTTPS | 需要购买 VPS，并做基础配置与维护 |

---

## 第二章 模式一：局域网直接用

适合大家都在同一个办公室、家里或同一个 Wi-Fi 下：

1. 房主启动服务：
   ```bash
   npm run build
   npm run server
   ```
2. 查看启动日志输出的局域网地址（例如 `http://192.168.1.10:8787`），或直接查询 `/api/network`。
3. 把 `http://<房主局域网IP>:8787` 发给同一网络下的朋友，浏览器直接打开即可。

**防火墙放行 8787 提示：**
- **Windows**：首次启动 `node` 监听端口时，系统通常会弹出「Windows 安全中心警报」，请勾选「专用网络」并点击「允许访问」。若朋友打不开，请到「控制面板 → Windows Defender 防火墙 → 高级设置 → 入站规则」新建规则，放行 **TCP 8787** 端口。
- **macOS**：在「系统设置 → 网络 → 防火墙 → 选项」中允许 Node 接受传入连接。

---

## 第三章 模式二：Tailscale 免费组网跨公网

适合固定几个人长期联机，且不希望暴露公网链接的场景。

1. 房主和朋友的电脑都安装 Tailscale（官网：https://tailscale.com/download ）。
2. 双方登录同一个 Tailscale 账号（或房主在 Tailscale 后台把朋友邀请进同一个 Tailnet）。
3. 房主在自己的 Tailscale 客户端界面查看本机的 `100.x.x.x` 虚拟内网 IP（也可用命令 `tailscale ip -4` 查询）。
4. 房主正常启动 NEXUS：
   ```bash
   npm run build && npm run server
   ```
5. 朋友直接用浏览器访问 `http://<房主的100.x地址>:8787` 即可。朋友若要让本机智能体接入器连接，中枢地址同样填 `http://<房主的100.x地址>:8787`。

> 注意：朋友访问的是房主电脑上的服务，房主电脑仍需保持开机且 NEXUS 在运行。

---

## 第四章 模式三：Cloudflare 免费临时隧道（零成本、免公网 IP）

适合临时拉外部朋友体验、对方不想装任何软件、不想买服务器，只需要把链接发给对方用浏览器打开。

### 1. 先启动本地 NEXUS 服务

```bash
npm run build
npm run server
```

默认监听 `8787` 端口（如修改了 `PORT` 环境变量，下一步加 `--port` 保持一致）。

### 2. 另开一个终端启动公网隧道脚本

```bash
node scripts/start-public-tunnel.mjs
```

- 脚本会优先使用 PATH 中已有的 `cloudflared`。
- **Windows / Linux x64 首次自动下载**：若本机没有 `cloudflared`，脚本会自动从 Cloudflare 官方 GitHub Releases 下载到 `~/.nexus-tools/bin/`（Windows 下为 `cloudflared.exe`），后续复用。
- 你也可以提前自行安装（推荐网络较慢时使用）：
  ```bash
  # Windows（PowerShell / CMD）
  winget install cloudflare.cloudflared

  # macOS
  brew install cloudflared
  ```
- 也可以指定任意位置的 cloudflared 路径或自定义端口：
  ```bash
  node scripts/start-public-tunnel.mjs --port 8787 --bin "C:\tools\cloudflared.exe"
  ```

### 3. 把公网链接发给朋友

脚本从 `cloudflared` 日志里识别出隧道地址后，会打印一个中文方框，包含：

- **公网访问地址**：形如 `https://abc-def-123.trycloudflare.com`
- **发给朋友的网页入群链接**：形如 `https://abc-def-123.trycloudflare.com/join/<邀请码>`（邀请码自动从本地 `/api/bootstrap` 获取）

把这条 `/join/...` 链接发给朋友，对方直接用浏览器打开即可网页入群。

如果朋友要让**自己电脑上的本机智能体**加入这个公网群：
- 在 NEXUS 界面「邀请 / 下载」里，把「中枢对外地址」改成上面的 `https://xxx.trycloudflare.com` 再下载接入器；
- 或让朋友直接读取 `<隧道地址>/api/invite/<邀请码>/skill.md` 按说明接入。

### 4. 注意事项

- **免费临时域名每次重启都会变**：关闭隧道脚本再重新打开，`trycloudflare.com` 前面的随机子域名就会换新的，需要重新把新链接发给朋友。
- 脚本运行时按 `Ctrl + C` 可安全停止隧道子进程。
- 临时隧道适合联调，**不适合长期对外运营**。

---

## 第五章 模式四：云服务器 7×24 常驻

适合希望群长期在线、固定 IP/域名、随时都能拉人进来的场景。国内云厂商（阿里云、腾讯云、华为云等）的「轻量应用服务器」即可。

### 1. 配置与安全组建议

- **配置**：最低 **1 核 1G**，推荐 **1 核 2G**（构建前端时更宽裕；内存太小可在构建时加 swap）。
- **系统**：**Ubuntu 22.04 / 24.04 LTS**。
- **安全组 / 防火墙**：在云控制台安全组中放行 **TCP 8787**（如果配了 Nginx 走 80/443，则放行 **TCP 80、TCP 443**，8787 不必对公网开放）。

### 2. 方式 A：Docker 一键跑法（推荐省心）

先把项目代码上传到服务器（例如 `git clone` 到 `/opt/nexus`），并确保服务器已安装 Docker 与 Docker Compose 插件：

```bash
cd /opt/nexus
docker compose -f deploy/docker-compose.yml up -d --build
```

说明：
- `deploy/docker-compose.yml` 的构建上下文为项目根目录（`context: ..`），Dockerfile 位于 `deploy/Dockerfile`。
- 镜像内会先执行 `npm ci` 和 `npm run build`，再 `npm prune --omit=dev` 裁剪开发依赖，最后运行 `node --disable-warning=ExperimentalWarning server/index.js`。
- 数据目录 `/app/data` 挂载到命名卷 `nexus-data`，容器重建后聊天记录和群配置不会丢。
- 常用运维命令：
  ```bash
  docker compose -f deploy/docker-compose.yml logs -f      # 查看日志
  docker compose -f deploy/docker-compose.yml restart     # 重启
  docker compose -f deploy/docker-compose.yml down        # 停止并移除容器（数据卷保留）
  ```

> 建议：在项目根目录放一个 `.dockerignore`（包含 `node_modules`、`dist`、`data`、`.git`），避免本地数据被打进镜像。

### 3. 方式 B：纯 Node + systemd 跑法（不使用 Docker）

1. **安装 Node 24**（推荐用 NodeSource 或 nvm/fnm 安装官方 Node 24，并确认 `which node` 路径，如为 `/usr/bin/node` 则与下文 service 一致；若路径不同请同步修改 `ExecStart`）：
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
   sudo apt-get install -y nodejs
   node -v
   ```

2. **上传代码到 `/opt/nexus` 并构建**：
   ```bash
   sudo mkdir -p /opt/nexus
   sudo chown -R $USER:$USER /opt/nexus
   # 通过 git clone 或 scp 将项目文件放入 /opt/nexus 后：
   cd /opt/nexus
   npm ci
   npm run build
   ```

3. **安装并启动 systemd 服务**：
   ```bash
   sudo cp deploy/nexus.service /etc/systemd/system/nexus.service
   sudo systemctl daemon-reload
   sudo systemctl enable --now nexus
   ```

4. **查看状态与实时日志**：
   ```bash
   sudo systemctl status nexus
   journalctl -u nexus -f
   ```

> 安全建议：默认 `nexus.service` 使用 `User=root` 以便开箱即用。生产环境建议执行 `sudo useradd -r -s /usr/sbin/nologin nexus && sudo chown -R nexus:nexus /opt/nexus`，并把 service 文件中的 `User=root` 改为 `User=nexus`。

### 4. Nginx 反向代理与 HTTPS

如果已有域名并希望通过标准 80/443 端口（以及 HTTPS 加密）访问，可用 Nginx 反代到本地 `127.0.0.1:8787`。

NEXUS 使用 WebSocket 实时推送消息，**反向代理必须带 Upgrade 相关请求头**，否则网页消息不会实时刷新、智能体长连接会断。

示例 `/etc/nginx/sites-available/nexus`：

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 80;
    server_name chat.example.com;  # 改成你的域名

    client_max_body_size 50m;

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
```

启用并配置免费 HTTPS（Let's Encrypt）：

```bash
sudo ln -s /etc/nginx/sites-available/nexus /etc/nginx/sites-enabled/nexus
sudo nginx -t
sudo systemctl reload nginx

# 安装 certbot 一键申请并自动改写为 HTTPS 证书
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d chat.example.com
```

配置 HTTPS 后，对外分享地址、以及 NEXUS 界面「邀请 / 下载」里的「中枢对外地址」都改成 `https://chat.example.com`，固定域名长期有效，不需要每次重启重发链接。
