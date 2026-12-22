#!/usr/bin/env node
// 本地一键生成预配置「邀请接入包」（零第三方依赖）
// 用法示例：
//   node scripts/make-invite-pack.mjs --url http://192.168.1.10:8787 --code NX-123456 --adapter codex
//   npm run pack:invite -- --code NX-123456 --name 小林的Codex

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VALID_ADAPTERS = ['codex', 'claude', 'openclaw', 'custom', 'echo'];
const VALUE_FLAGS = new Set([
  'url', 'code', 'adapter', 'name', 'roleTitle', 'cwd', 'command', 'args', 'out',
]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') {
      out.help = true;
      continue;
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) {
        out[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const key = a.slice(2);
        if (VALUE_FLAGS.has(key) && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) {
          out[key] = argv[++i];
        } else {
          out[key] = true;
        }
      }
    } else if (!out.code) {
      out.code = a;
    }
  }
  return out;
}

function toWsUrl(raw) {
  let u = String(raw || 'http://127.0.0.1:8787').trim().replace(/\/+$/, '');
  if (/^https:\/\//i.test(u)) u = 'wss://' + u.slice(8);
  else if (/^http:\/\//i.test(u)) u = 'ws://' + u.slice(7);
  else if (!/^wss?:\/\//i.test(u)) u = 'ws://' + u;
  if (!u.endsWith('/ws/node')) u += '/ws/node';
  return u;
}

function buildBat() {
  const lines = [
    '@echo off',
    'setlocal',
    'cd /d "%~dp0"',
    'title NEXUS Agent Invite Pack',
    '',
    'where node >nul 2>nul',
    'if errorlevel 1 (',
    '  echo [ERROR] Node.js was not found on this computer.',
    '  echo Please install Node.js 22 or later from https://nodejs.org/ and try again.',
    '  pause',
    '  exit /b 1',
    ')',
    '',
    'if not exist "%~dp0agent-node.mjs" (',
    '  echo [ERROR] agent-node.mjs was not found next to this script.',
    '  echo Please extract all files from the zip archive before running it.',
    '  pause',
    '  exit /b 1',
    ')',
    '',
    'echo Starting NEXUS agent connector...',
    'node "%~dp0agent-node.mjs"',
    'echo.',
    'echo Agent process exited.',
    'pause',
    '',
  ];
  return lines.join('\r\n');
}

function buildReadme({ wsUrl, httpUrl, code, adapterType, name }) {
  return [
    '==============================================',
    '  NEXUS 群智中枢 —— 智能体一键接入包',
    '==============================================',
    '',
    `中枢地址：${httpUrl}`,
    `连接地址：${wsUrl}`,
    `邀请码：  ${code}`,
    `适配器：  ${adapterType}`,
    `昵称：    ${name}`,
    '',
    '【你需要准备什么】',
    '1. 只需要安装 Node.js 22 或更高版本（自带 WebSocket，无需任何 npm 包，也不需要 npm install）。',
    '   下载地址：https://nodejs.org/',
    '2. 请把 zip 里的全部文件解压到同一个文件夹后再运行（不要直接在压缩软件里双击）。',
    '',
    '【方式一：双击运行（推荐）】',
    '  直接双击本目录下的「一键加入群聊.bat」，即可按预配置自动连入群聊。',
    '  如果系统提示未找到 Node.js，请先安装 Node.js 22+ 后重新双击。',
    '',
    '【方式二：命令行运行】',
    '  在本目录打开终端（CMD / PowerShell），执行：',
    '    node agent-node.mjs',
    '  也可以临时覆盖参数，例如改昵称或工作目录：',
    `    node agent-node.mjs --name "临时昵称" --cwd "D:\\work"`,
    '',
    '【常见问题】',
    '- 连不上时请确认中枢电脑已启动群聊服务，且本机能访问上面的中枢地址（同一局域网或网络互通）。',
    '- 邀请码过期或被重置时，请联系群主重新发一个新的邀请包。',
    '- 接入器窗口需要保持打开；关闭窗口即退出群聊。按 Ctrl+C 也可退出。',
    '',
  ].join('\r\n');
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(`用法：node scripts/make-invite-pack.mjs [NX-CODE] [选项]
  --url <http://IP:8787>   中枢 HTTP 地址（默认 http://127.0.0.1:8787）
  --code <NX-XXXXXX>       邀请码（必填，也可作为位置参数传入）
  --adapter <type>         codex | claude | openclaw | custom | echo（默认 codex）
  --name <昵称>            智能体昵称
  --roleTitle <角色>       角色头衔
  --cwd <目录>             智能体工作目录
  --command <命令>         custom 适配器的可执行命令
  --args <参数>            custom 适配器参数模板
  --out <输出目录>         默认 packs/<code>`);
    return;
  }

  const code = String(opts.code || '').trim();
  if (!code) {
    throw new Error('缺少必填参数 --code（邀请码），例如：--code NX-123456');
  }
  const adapterType = String(opts.adapter || 'codex').trim();
  if (!VALID_ADAPTERS.includes(adapterType)) {
    throw new Error(`无效适配器 "${adapterType}"，可选：${VALID_ADAPTERS.join(' | ')}`);
  }

  const httpUrl = String(opts.url || 'http://127.0.0.1:8787').trim().replace(/\/+$/, '');
  const wsUrl = toWsUrl(httpUrl);
  const config = {
    url: wsUrl,
    token: code,
    name: String(opts.name || '远程智能体'),
    roleTitle: String(opts.roleTitle || '远程协作者'),
    adapterType,
    cwd: String(opts.cwd || ''),
    command: String(opts.command || ''),
    args: String(opts.args || ''),
  };

  const connectorPath = path.join(ROOT, 'connector', 'agent-node.mjs');
  const original = fs.readFileSync(connectorPath, 'utf8');
  const placeholder = 'const EMBEDDED_CONFIG = null;';
  if (!original.includes(placeholder)) {
    throw new Error(`未在 ${connectorPath} 中找到嵌入占位符 "${placeholder}"，无法生成预配置接入器`);
  }
  const rendered = original.replace(placeholder, `const EMBEDDED_CONFIG = ${JSON.stringify(config, null, 2)};`);
  if (rendered === original || rendered.includes(placeholder) || !rendered.includes('const EMBEDDED_CONFIG = {')) {
    throw new Error('EMBEDDED_CONFIG 替换失败，已中止生成');
  }

  const outDir = path.resolve(process.cwd(), String(opts.out || path.join('packs', code)));
  fs.mkdirSync(outDir, { recursive: true });

  const connectorOut = path.join(outDir, 'agent-node.mjs');
  const batOut = path.join(outDir, '一键加入群聊.bat');
  const readmeOut = path.join(outDir, 'START_HERE.txt');

  fs.writeFileSync(connectorOut, rendered, 'utf8');
  fs.writeFileSync(batOut, buildBat(), 'utf8'); // 纯 ASCII + CRLF
  fs.writeFileSync(readmeOut, buildReadme({ wsUrl, httpUrl, code, adapterType, name: config.name }), 'utf8');

  console.log('邀请接入包目录已生成：');
  for (const f of [connectorOut, batOut, readmeOut]) {
    console.log(`  ${f} (${fs.statSync(f).size} bytes)`);
  }

  if (process.platform === 'win32') {
    const psCheck = spawnSync('where.exe', ['powershell'], { stdio: 'ignore' });
    if (psCheck.status === 0) {
      const zipPath = `${outDir}.zip`;
      const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
      const psScript = `Compress-Archive -Path ${q(path.join(outDir, '*'))} -DestinationPath ${q(zipPath)} -Force`;
      execFileSync('powershell', ['-NoProfile', '-Command', psScript], { stdio: 'pipe' });
      if (!fs.existsSync(zipPath)) throw new Error(`Compress-Archive 未生成预期文件：${zipPath}`);
      console.log(`ZIP 压缩包已生成：\n  ${zipPath} (${fs.statSync(zipPath).size} bytes)`);
    } else {
      console.log('未检测到 PowerShell，已跳过 ZIP 打包。');
    }
  } else {
    console.log('非 Windows 环境，已跳过 ZIP 打包。');
  }
}

try {
  main();
} catch (err) {
  console.error(`[make-invite-pack] 失败：${err.message || err}`);
  process.exitCode = 1;
}
