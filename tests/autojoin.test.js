import { describe, it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server/index.js';
import { mergeMcpServers, installMcpConfig } from '../scripts/install-mcp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, { timeoutMs = 15000, interval = 200, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await fn();
    if (last) return last;
    await sleep(interval);
  }
  throw new Error(`等待超时：${label}`);
}

function startConnector(port, code, name) {
  const child = spawn(process.execPath, [
    'connector/agent-node.mjs', '--auto', '--url', `http://127.0.0.1:${port}`,
    '--token', code, '--name', name, '--adapter', 'echo',
  ], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  child.stdout.on('data', (d) => { logs += d.toString(); });
  child.stderr.on('data', (d) => { logs += d.toString(); });
  return { child, logs: () => logs };
}

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} resolve(); }, 3000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    try { child.kill('SIGKILL'); } catch { clearTimeout(timer); resolve(); }
  });
}

describe('auto-join connector and MCP config installer', () => {
  it('auto joins with sessionToken, replies, and does not duplicate members across restarts', async () => {
    const srv = await startServer({ port: 0, host: '127.0.0.1', dbPath: ':memory:', seedDemo: true });
    const room = srv.store.listRooms()[0];
    const hall = srv.store.listChannels(room.id).find((c) => c.kind === 'group');
    const human = srv.store.listMembers(room.id).find((m) => m.source === 'human');
    const botName = '自动接入Bot';
    let first = null;
    let second = null;

    try {
      first = startConnector(srv.port, room.inviteCode, botName);
      const member = await waitFor(() => {
        const m = srv.store.listMembers(room.id).find((x) => x.name === botName && x.status === 'online');
        if (!m || !srv.nodeHub.hasMember(m.id)) return null;
        const welcomed = srv.store.listMessages(hall.id).some((msg) => msg.authorMemberId === m.id && msg.content.includes('我已上线'));
        return welcomed ? m : null;
      }, { label: 'auto connector online + welcome message' }).catch((e) => { throw new Error(`${e.message}\nlogs:\n${first.logs()}`); });

      expect(member.source).toBe('remote');

      await fetch(`http://127.0.0.1:${srv.port}/api/channels/${hall.id}/messages`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: `@${botName} 自动模式测试456`, authorMemberId: human.id }),
      });
      const reply = await waitFor(() => srv.store.listMessages(hall.id).find((m) =>
        m.authorMemberId === member.id && m.content.includes('自动模式测试456') && !m.metadata?.streaming,
      ), { label: 'echo reply' }).catch((e) => { throw new Error(`${e.message}\nlogs:\n${first.logs()}`); });
      expect(reply.content).toContain('自动模式测试456');
      expect(srv.store.getMember(member.id).source).toBe('remote');

      await stopChild(first.child);
      second = startConnector(srv.port, room.inviteCode, botName);
      await waitFor(() => {
        const m = srv.store.getMember(member.id);
        return m && m.status === 'online' && srv.nodeHub.hasMember(member.id) ? m : null;
      }, { label: 'second auto connector online' }).catch((e) => { throw new Error(`${e.message}\nlogs:\n${second.logs()}`); });
      await sleep(1000);

      const sameNameMembers = srv.store.listMembers(room.id).filter((m) => m.name === botName);
      expect(sameNameMembers.length).toBe(1);
      expect(sameNameMembers[0].id).toBe(member.id);
    } finally {
      await stopChild(first?.child);
      await stopChild(second?.child);
      await srv.close();
    }
  }, 35000);

  it('mergeMcpServers deep-clones without mutating and preserves other servers/keys', () => {
    const original = {
      otherTopLevel: { enabled: true },
      mcpServers: { existing: { command: 'node', args: ['other.mjs'] } },
    };
    const snapshot = structuredClone(original);
    const entry = { command: 'node', args: ['nexus-mcp.mjs'] };
    const merged = mergeMcpServers(original, entry);

    expect(original).toEqual(snapshot);
    expect(merged).not.toBe(original);
    expect(merged.mcpServers).not.toBe(original.mcpServers);
    expect(merged.otherTopLevel).toEqual({ enabled: true });
    expect(merged.mcpServers.existing).toEqual(original.mcpServers.existing);
    expect(merged.mcpServers['nexus-group-chat']).toEqual(entry);

    merged.mcpServers['nexus-group-chat'].args.push('changed');
    expect(entry.args).toEqual(['nexus-mcp.mjs']);
    expect(mergeMcpServers({}, entry).mcpServers['nexus-group-chat']).toEqual(entry);
  });

  it('installMcpConfig creates, backs up on update, and never overwrites invalid JSON', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-mcp-install-'));
    const filePath = path.join(dir, 'nested', 'mcp.json');
    try {
      const entry1 = { command: 'node', args: ['a.mjs'] };
      const first = installMcpConfig({ filePath, entry: entry1 });
      expect(first.backupPath).toBeNull();
      expect(first.config.mcpServers['nexus-group-chat']).toEqual(entry1);
      expect(fs.readFileSync(filePath, 'utf8').endsWith('\n')).toBe(true);

      const entry2 = { command: 'node', args: ['b.mjs'] };
      const second = installMcpConfig({ filePath, entry: entry2 });
      expect(second.backupPath).toBeTruthy();
      expect(fs.existsSync(second.backupPath)).toBe(true);
      expect(JSON.parse(fs.readFileSync(second.backupPath, 'utf8'))).toEqual(first.config);
      expect(JSON.parse(fs.readFileSync(filePath, 'utf8')).mcpServers['nexus-group-chat']).toEqual(entry2);

      const invalid = '{ "mcpServers": invalid-json\n';
      fs.writeFileSync(filePath, invalid, 'utf8');
      expect(() => installMcpConfig({ filePath, entry: entry1 })).toThrow(/合法 JSON/);
      expect(fs.readFileSync(filePath, 'utf8')).toBe(invalid);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
