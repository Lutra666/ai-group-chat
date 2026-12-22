import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDatabase } from '../server/db.js';
import { seedWorkspace } from '../server/seed.js';
import {
  createToolGateway,
  extractToolCalls,
  safeResolvePath,
  stripToolBlocks,
} from '../server/toolGateway.js';

const cleanups = [];
afterEach(() => {
  while (cleanups.length) {
    const fn = cleanups.pop();
    try { fn(); } catch {}
  }
});

function setupGateway(extra = {}) {
  const store = createDatabase(':memory:');
  const { room } = seedWorkspace(store);
  const channel = store.listChannels(room.id)[0];
  const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-tg-'));
  const cliCalls = [];
  const broadcasts = [];
  const runCliImpl = async (opts) => {
    cliCalls.push(opts);
    return { ok: true, text: 'MOCK_TEST_OK', durationMs: 10 };
  };
  const gateway = createToolGateway({
    store,
    broadcast: (type, payload) => broadcasts.push({ type, payload }),
    runCliImpl,
    workspaceRoot,
    mcpTimeoutMs: 8000,
    ...extra,
  });
  cleanups.push(() => {
    store.close();
    fs.rmSync(workspaceRoot, { recursive: true, force: true });
  });
  const makeMessage = (content) => store.createMessage({
    roomId: room.id,
    channelId: channel.id,
    authorMemberId: null,
    content,
    metadata: { taskId: 'task_keep', streaming: false },
  });
  return { store, room, channel, workspaceRoot, cliCalls, broadcasts, gateway, makeMessage };
}

describe('toolGateway', () => {
  it('extractToolCalls 解析围栏与标签、跳过坏 JSON、归入顶层参数并限 3 条，stripToolBlocks 保留正文', () => {
    const text = [
      '前面正文',
      '```nexus-tool\n{"tool":"list_files","args":{"path":"."}}\n```',
      '<nexus_tool>{"tool":"read_file","path":"a.txt"}</nexus_tool>',
      '```nexus-tool\n{bad json\n```',
      '```nexus-tool\n{"tool":"unknown_tool","args":{}}\n```',
      '<nexus_tool>{"tool":"run_check","check":"node_version"}</nexus_tool>',
      '```nexus-tool\n{"tool":"read_file","args":{"path":"fourth.txt"}}\n```',
      '后面正文',
    ].join('\n');
    const calls = extractToolCalls(text);
    expect(calls).toHaveLength(3);
    expect(calls[0].tool).toBe('list_files');
    expect(calls[0].id).toMatch(/^tcall_/);
    expect(calls[1]).toMatchObject({ tool: 'read_file', args: { path: 'a.txt' } });
    expect(calls[2]).toMatchObject({ tool: 'run_check', args: { check: 'node_version' } });

    const stripped = stripToolBlocks(text);
    expect(stripped).toContain('前面正文');
    expect(stripped).toContain('后面正文');
    expect(stripped).not.toContain('nexus-tool');
    expect(stripped).not.toContain('nexus_tool');
    expect(stripped).not.toMatch(/\n{3,}/);
  });

  it('路径越界与敏感文件被拒绝，工作区内正常文件可读', async () => {
    const { room, gateway } = setupGateway();
    expect(() => safeResolvePath(path.join(gateway.getSettings(room.id).workspaceDir), '../../outside.txt'))
      .toThrow('路径越界：只允许访问工作目录内的文件');

    gateway.updateSettings(room.id, { enabled: true, autoRead: true });
    const ws = gateway.getSettings(room.id).workspaceDir;
    fs.mkdirSync(ws, { recursive: true });
    fs.writeFileSync(path.join(ws, '.env'), 'SECRET=1');
    fs.writeFileSync(path.join(ws, 'secret.pem'), 'PEM');
    fs.writeFileSync(path.join(ws, 'hello.txt'), '你好工作区');

    const r1 = await gateway.handleAgentReply({
      roomId: room.id,
      text: [
        '```nexus-tool\n{"tool":"read_file","args":{"path":".env"}}\n```',
        '<nexus_tool>{"tool":"read_file","args":{"path":"secret.pem"}}</nexus_tool>',
        '```nexus-tool\n{"tool":"read_file","args":{"path":"hello.txt"}}\n```',
      ].join('\n'),
    });
    const tr = r1.metadata.toolResults;
    expect(tr[0].status).toBe('error');
    expect(tr[0].output).toContain('安全限制');
    expect(tr[1].status).toBe('error');
    expect(tr[1].output).toContain('安全限制');
    expect(tr[2].status).toBe('done');
    expect(tr[2].output).toContain('你好工作区');
  });

  it('默认 enabled:false 时 handleAgentReply 原样返回不改 metadata', async () => {
    const { store, room, gateway, makeMessage } = setupGateway();
    const msg = makeMessage('看看 ```nexus-tool\n{"tool":"list_files","args":{}}\n```');
    const res = await gateway.handleAgentReply({ roomId: room.id, messageId: msg.id, text: msg.content });
    expect(res.message.metadata).toEqual({ taskId: 'task_keep', streaming: false });
    expect(res.message.content).toBe(msg.content);
    expect(store.getMessage(msg.id).metadata.toolResults).toBeUndefined();
  });

  it('run_check 白名单审批流：pending -> approve 执行一次 -> 重复 approve 拒绝，非法命令即使批准也不执行', async () => {
    const { store, room, gateway, cliCalls, makeMessage } = setupGateway();
    gateway.updateSettings(room.id, {
      enabled: true,
      autoRead: false,
      autoWriteDraft: false,
      allowTestCommands: false,
      workspaceDir: '/evil/injected',
    });
    // 非白名单字段 workspaceDir 不被注入覆盖
    expect(gateway.getSettings(room.id).workspaceDir).not.toBe('/evil/injected');

    const msg = makeMessage('请运行检查 ```nexus-tool\n{"tool":"run_check","args":{"check":"node_version"}}\n```');
    const r = await gateway.handleAgentReply({ roomId: room.id, messageId: msg.id, text: msg.content });
    const item = r.message.metadata.toolResults[0];
    expect(item.status).toBe('pending_approval');
    expect(r.message.metadata.taskId).toBe('task_keep');
    expect(r.message.content).not.toContain('nexus-tool');
    expect(cliCalls).toHaveLength(0);

    const ok = await gateway.approve(item.id);
    expect(ok.ok).toBe(true);
    expect(cliCalls).toHaveLength(1);
    expect(cliCalls[0].command).toBe(process.execPath);
    expect(cliCalls[0].args).toEqual(['--version']);
    expect(cliCalls[0].cwd).toBe(gateway.getSettings(room.id).workspaceDir);

    const after = store.getMessage(msg.id).metadata.toolResults[0];
    expect(after.status).toBe('done');
    expect(after.output).toContain('MOCK_TEST_OK');

    const again = await gateway.approve(item.id);
    expect(again.ok).toBe(false);
    expect(cliCalls).toHaveLength(1);

    const msg2 = makeMessage('非法命令 ```nexus-tool\n{"tool":"run_check","args":{"check":"rm -rf /"}}\n```');
    const r2 = await gateway.handleAgentReply({ roomId: room.id, messageId: msg2.id, text: msg2.content });
    const req2 = r2.message.metadata.toolResults[0].id;
    expect(r2.message.metadata.toolResults[0].status).toBe('pending_approval');
    const ok2 = await gateway.approve(req2);
    expect(ok2.ok).toBe(true);
    expect(store.getMessage(msg2.id).metadata.toolResults[0].status).toBe('error');
    expect(cliCalls).toHaveLength(1); // 仍未调用 runCliImpl

    // reject 流程
    const msg3 = makeMessage('```nexus-tool\n{"tool":"write_draft","args":{"path":"a.md","content":"hi"}}\n```');
    await gateway.handleAgentReply({ roomId: room.id, messageId: msg3.id, text: msg3.content });
    const req3 = store.getMessage(msg3.id).metadata.toolResults[0].id;
    expect(gateway.reject(req3).ok).toBe(true);
    expect(store.getMessage(msg3.id).metadata.toolResults[0].status).toBe('rejected');
  });

  it('mcp_call 外部 stdio 假服务：先 pending 再 approve 后拿到 MCP_ECHO 结果', async () => {
    const { room, workspaceRoot, gateway, makeMessage, store } = setupGateway({ mcpTimeoutMs: 6000 });
    const scriptPath = path.join(workspaceRoot, 'fake-mcp.mjs');
    fs.writeFileSync(scriptPath, [
      "import readline from 'node:readline';",
      "const rl = readline.createInterface({ input: process.stdin });",
      "rl.on('line', (line) => {",
      "  let msg; try { msg = JSON.parse(line); } catch { return; }",
      "  if (msg.id === 1) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: 'fake', version: '1' } } }) + '\\n');",
      "  if (msg.method === 'tools/call') process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 2, result: { content: [{ type: 'text', text: 'MCP_ECHO:' + (msg.params?.arguments?.word ?? '') }] } }) + '\\n');",
      "});",
    ].join('\n'), 'utf8');

    gateway.updateSettings(room.id, {
      enabled: true,
      mcpServers: { fake: { command: process.execPath, args: [scriptPath] } },
    });

    const msg = makeMessage('调用 MCP <nexus_tool>{"tool":"mcp_call","args":{"server":"fake","tool":"echo","arguments":{"word":"hello"}}}</nexus_tool>');
    const r = await gateway.handleAgentReply({ roomId: room.id, messageId: msg.id, text: msg.content });
    expect(r.message.metadata.toolResults[0].status).toBe('pending_approval');
    const reqId = r.message.metadata.toolResults[0].id;

    const res = await gateway.approve(reqId);
    expect(res.ok).toBe(true);
    const finalItem = store.getMessage(msg.id).metadata.toolResults[0];
    expect(finalItem.status).toBe('done');
    expect(finalItem.output).toContain('MCP_ECHO:hello');
  }, 15000);
});
