#!/usr/bin/env node
// 安全合并 NEXUS MCP 配置（零第三方依赖）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function mergeMcpServers(configObj, entry) {
  const source = configObj && typeof configObj === 'object' && !Array.isArray(configObj) ? configObj : {};
  const next = structuredClone(source);
  if (!next.mcpServers || typeof next.mcpServers !== 'object' || Array.isArray(next.mcpServers)) {
    next.mcpServers = {};
  }
  next.mcpServers['nexus-group-chat'] = structuredClone(entry);
  return next;
}

export function installMcpConfig({ filePath, entry }) {
  let current = {};
  let backupPath = null;
  if (fs.existsSync(filePath)) {
    const raw = fs.readFileSync(filePath, 'utf8');
    try {
      current = JSON.parse(raw);
    } catch (e) {
      throw new Error(`原 MCP 配置文件不是合法 JSON，已拒绝写入且未覆盖原文件：${filePath}（${e.message}）`);
    }
    backupPath = `${filePath}.bak-${Date.now()}`;
    fs.copyFileSync(filePath, backupPath);
  }
  const config = mergeMcpServers(current, entry);
  fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(config, null, 2) + '\n', 'utf8');
  return { filePath, backupPath, config };
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) out[key] = true;
    else { out[key] = next; i++; }
  }
  return out;
}

function defaultTargetPath(target) {
  const home = os.homedir();
  switch (target) {
    case 'project': return path.join(process.cwd(), '.mcp.json');
    case 'claude': return path.join(home, '.claude.json');
    case 'cursor': return path.join(home, '.cursor', 'mcp.json');
    case 'qoder': return path.join(home, '.qoder', 'mcp.json');
    default: return null;
  }
}

function main() {
  const cli = parseArgs(process.argv.slice(2));
  if (cli.help) {
    console.log(`NEXUS MCP 配置安全合并工具
用法：
  node scripts/install-mcp.mjs --hub http://127.0.0.1:8787 --code NX-XXXXXX [--target project] [--path 自定义路径]
参数：
  --hub       NEXUS 中枢 HTTP 地址（必填）
  --code      群邀请码（也写入 NEXUS_TOKEN 环境变量）
  --target    project（默认：./.mcp.json）| claude（~/.claude.json）| cursor（~/.cursor/mcp.json）| qoder（~/.qoder/mcp.json）
              各客户端全局配置位置可能随版本变化，不确定时请用 --path 显式指定
  --path      自定义 mcp.json / .mcp.json 路径（优先于 --target 默认路径）
  --mcp-path  nexus-mcp.mjs 绝对路径（默认仓库 mcp/nexus-mcp.mjs，也可指向下载的单文件）
已有配置会先解析校验并备份为 <file>.bak-<时间戳>；非法 JSON 绝不覆盖。`);
    return;
  }
  if (!cli.hub || cli.hub === true) {
    console.error('错误：必须提供 --hub <http://IP:8787>。使用 --help 查看帮助。');
    process.exitCode = 1;
    return;
  }
  const target = String(cli.target || 'project');
  const filePath = cli.path && cli.path !== true ? path.resolve(String(cli.path)) : defaultTargetPath(target);
  if (!filePath) {
    console.error(`错误：未知 target "${target}"，请使用 project|qoder|claude|cursor 或用 --path 指定路径。`);
    process.exitCode = 1;
    return;
  }
  const hubUrl = String(cli.hub).replace(/\/+$/, '');
  const code = cli.code && cli.code !== true ? String(cli.code) : '';
  const mcpPath = path.resolve(cli['mcp-path'] && cli['mcp-path'] !== true ? String(cli['mcp-path']) : path.resolve(__dirname, '..', 'mcp', 'nexus-mcp.mjs'));
  const entry = {
    command: process.execPath,
    args: [mcpPath, '--hub', hubUrl, '--token', code],
    env: { NEXUS_HUB: hubUrl, NEXUS_TOKEN: code },
  };
  try {
    const result = installMcpConfig({ filePath, entry });
    console.log(`NEXUS MCP 配置已写入：${result.filePath}`);
    if (result.backupPath) console.log(`原配置已备份：${result.backupPath}`);
    console.log(JSON.stringify(result.config.mcpServers['nexus-group-chat'], null, 2));
  } catch (e) {
    console.error(`安装失败：${e.message}`);
    process.exitCode = 1;
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) main();
