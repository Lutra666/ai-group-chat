import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server/index.js';
import { createMcpState, handleRequest } from '../mcp/nexus-mcp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpFiles = [];
let srv;
let base;
let room;

function newTmpFile(tag = 's') {
  const p = path.join(os.tmpdir(), `nexus-mcp-test-${tag}-${process.pid}-${randomUUID()}.json`);
  tmpFiles.push(p);
  return p;
}

function callTool(name, args = {}, state) {
  return handleRequest({ jsonrpc: '2.0', id: Math.floor(Math.random() * 1e9), method: 'tools/call', params: { name, arguments: args } }, state);
}

async function waitFor(cond, timeoutMs = 10000, label = 'condition') {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (cond()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`等待超时: ${label}`);
}

beforeAll(async () => {
  srv = await startServer({ port: 0, host: '127.0.0.1', dbPath: ':memory:', seedDemo: true });
  base = `http://127.0.0.1:${srv.port}`;
  room = srv.store.listRooms()[0];
});

afterAll(async () => {
  if (srv) await srv.close().catch(() => {});
  for (const f of tmpFiles) {
    try { fs.rmSync(f, { force: true }); } catch { /* ignore */ }
  }
});

describe('nexus-mcp handleRequest 单元测试', () => {
  it('initialize 返回协议版本与 serverInfo，通知不回复', async () => {
    const state = createMcpState({ hub: base, sessionFile: newTmpFile('init') });
    const res = await handleRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }, state);
    expect(res.jsonrpc).toBe('2.0');
    expect(res.id).toBe(1);
    expect(res.result.serverInfo).toEqual({ name: 'nexus-group-chat-mcp', version: '3.0.0' });
    expect(res.result.capabilities.tools).toBeTruthy();

    const notif = await handleRequest({ jsonrpc: '2.0', method: 'notifications/initialized' }, state);
    expect(notif).toBeNull();
  });

  it('tools/list 包含全部 7 个工具且 schema 合法', async () => {
    const state = createMcpState({ hub: base, sessionFile: newTmpFile('list') });
    const res = await handleRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, state);
    const names = res.result.tools.map((t) => t.name);
    for (const expected of [
      'nexus_join', 'nexus_send', 'nexus_read', 'nexus_mentions',
      'nexus_members', 'nexus_poll_jobs', 'nexus_complete_job',
    ]) {
      expect(names).toContain(expected);
    }
    for (const t of res.result.tools) {
      expect(t.inputSchema.type).toBe('object');
      expect(t.inputSchema.properties).toBeTypeOf('object');
    }
  });

  it('完整流程：nexus_join 入群并持久化（不回显完整 token）→ send → read → members → mentions', async () => {
    const sessionFile = newTmpFile('flow');
    const state = createMcpState({ hub: base, sessionFile });
    const agentName = `MCP测试员_${Date.now().toString(36).slice(-5)}`;

    const joinRes = await callTool('nexus_join', { inviteCode: room.inviteCode, name: agentName, roleTitle: '测试工程师' }, state);
    const joinResult = joinRes.result;
    expect(joinResult.isError).toBeFalsy();
    const joinText = joinResult.content[0].text;
    expect(joinText).toContain(room.name);
    expect(joinText).toContain(agentName);
    expect(joinText).toContain(state.memberId);
    expect(state.token).toBeTruthy();
    expect(joinText).not.toContain(state.token);

    // 会话文件持久化校验
    expect(fs.existsSync(sessionFile)).toBe(true);
    const saved = JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
    expect(saved.token).toBe(state.token);
    expect(saved.memberId).toBe(state.memberId);
    expect(saved.hub).toBe(base);

    // 发送消息（普通文本不触发真实 LLM 调用）
    const marker = `MCP-HELLO-${randomUUID().slice(0, 8)}`;
    const sendRes = await callTool('nexus_send', { text: marker }, state);
    expect(sendRes.result.isError).toBeFalsy();

    // 读消息能读到刚发的
    const readRes = await callTool('nexus_read', { limit: 20 }, state);
    expect(readRes.result.isError).toBeFalsy();
    expect(readRes.result.content[0].text).toContain(marker);
    expect(readRes.result.content[0].text).toContain(agentName);

    // 成员列表包含自己
    const memRes = await callTool('nexus_members', {}, state);
    expect(memRes.result.isError).toBeFalsy();
    expect(memRes.result.content[0].text).toContain(agentName);

    // poll_jobs 短等待（无任务返回提示）
    const pollRes = await callTool('nexus_poll_jobs', { waitSeconds: 0 }, state);
    expect(pollRes.result.isError).toBeFalsy();
    expect(pollRes.result.content[0].text).toContain('没有领取到新任务');
  });

  it('未 join 的新 state 调 nexus_send 返回 isError: true 而不是抛异常', async () => {
    const state = createMcpState({ hub: base, token: '', sessionFile: newTmpFile('noauth') });
    state.token = '';
    const res = await callTool('nexus_send', { text: 'hi' }, state);
    expect(res.jsonrpc).toBe('2.0');
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toContain('nexus_join');

    // 不存在的邀请码也应捕获为 isError 而不是抛出
    const joinBad = await callTool('nexus_join', { inviteCode: 'NX-000000' }, state);
    expect(joinBad.result.isError).toBe(true);
    expect(joinBad.result.content[0].text).toContain('操作失败：');
  });
});

describe('nexus-mcp 真实 stdio 子进程测试', () => {
  it('按行分隔 JSON-RPC 正常握手、忽略通知与坏行，并完成 nexus_join', async () => {
    const tmpFile = newTmpFile('stdio');
    const child = spawn(process.execPath, [
      'mcp/nexus-mcp.mjs', '--hub', base, '--session-file', tmpFile, '--name', `StdioBot_${Date.now().toString(36).slice(-4)}`,
    ], {
      cwd: ROOT,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let outBuf = '';
    let stderrText = '';
    const lines = [];
    const badStdoutLines = [];
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      outBuf += chunk;
      let i;
      while ((i = outBuf.indexOf('\n')) !== -1) {
        const line = outBuf.slice(0, i).trim();
        outBuf = outBuf.slice(i + 1);
        if (line) lines.push(JSON.parse(line)); // 非 JSON 会直接抛错使测试失败
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { stderrText += d; });

    try {
      const initMsg = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
      const notifMsg = JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' });
      const listMsg = JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
      // 一次性拼接写入 + 注入非 JSON 行，验证粘包切分与忽略非 JSON 行
      child.stdin.write(`${initMsg}\nnot-a-json-line\n${notifMsg}\n${listMsg}\n`);

      await waitFor(() => lines.length >= 2, 10000, 'initialize + tools/list 响应');
      expect(lines).toHaveLength(2);
      expect(lines[0].id).toBe(1);
      expect(lines[0].result.serverInfo.name).toBe('nexus-group-chat-mcp');
      expect(lines[1].id).toBe(2);
      expect(lines[1].result.tools.length).toBeGreaterThanOrEqual(7);

      // 测试 tools/call nexus_join
      child.stdin.write(JSON.stringify({
        jsonrpc: '2.0', id: 3, method: 'tools/call',
        params: { name: 'nexus_join', arguments: { inviteCode: room.inviteCode, name: 'Stdio入群机器人' } },
      }) + '\n');

      await waitFor(() => lines.some((l) => l.id === 3), 10000, 'nexus_join 工具响应');
      const joinFrame = lines.find((l) => l.id === 3);
      expect(joinFrame.result.isError).toBeFalsy();
      expect(joinFrame.result.content[0].text).toContain(room.name);
      expect(fs.existsSync(tmpFile)).toBe(true);
      expect(badStdoutLines).toHaveLength(0);
      expect(stderrText).not.toContain('Unhandled');
      expect(stderrText).not.toContain('uncaught');
    } finally {
      child.stdin.end();
      child.kill('SIGKILL');
      await new Promise((resolve) => {
        if (child.exitCode !== null || child.signalCode) return resolve();
        child.once('exit', resolve);
        setTimeout(resolve, 3000);
      });
    }
  }, 15000);
});
