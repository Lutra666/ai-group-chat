# NEXUS Electron 桌面客户端

## 运行开发版

```bash
npm run electron
```

主进程（`desktop/main.cjs`）会自动：

1. 通过 `node:net` 在 `127.0.0.1` 上探测一个空闲端口；
2. 以 `ELECTRON_RUN_AS_NODE=1` 拉起 `process.execPath`（Electron 内置 Node 24，无需用户安装 Node）运行 `server/index.js`；
3. 轮询 `http://127.0.0.1:<port>/api/health` 直到后端就绪；
4. 打开桌面窗口（加载 `http://127.0.0.1:<port>`），创建系统托盘，并连接 `ws://127.0.0.1:<port>/ws/client` 监听 `message.created` 推送 Windows 原生通知。

## 行为说明

- **单实例**：重复启动会聚焦已有窗口。
- **关闭按钮**：Windows 下关闭窗口仅隐藏到系统托盘，后端继续运行；通过托盘菜单「退出 NEXUS」彻底退出并清理后端进程树。
- **原生通知**：窗口未聚焦时才弹通知；`system`、`task_event`、流式输出（`metadata.streaming`）不弹；标题/正文自动清洗截断；通知 1.5 秒内节流，点击通知唤起主窗口；外部链接交由系统浏览器打开。

## 冒烟测试

```bash
node desktop/smoke-test.mjs
# 或运行 Vitest（含真实 Electron 冒烟用例）
npx vitest run tests/electron-config.test.js
```

冒烟模式（`NEXUS_SMOKE=1`）使用临时 SQLite 数据库与独立 `userData` 目录，窗口加载完成后输出 `NEXUS_ELECTRON_SMOKE_OK` 并自动退出清理后端。

## 打包（Windows）

```bash
npm run dist:win       # NSIS 安装包（可选安装目录）
npm run dist:portable  # 便携单文件版
```

配置文件：`desktop/electron-builder.config.cjs`。使用 `asar: false` 与 `npmRebuild: false`，打包后后端位于 `resources/app/server/index.js`，由 Electron 主进程直接从磁盘路径拉起。
