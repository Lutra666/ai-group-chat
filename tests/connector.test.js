import { describe, it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { startServer } from '../server/index.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('standalone zero-dependency agent connector', () => {
  it('connects by invite code over WebSocket and answers @mentions remotely', async () => {
    const srv = await startServer({ port: 0, host: '127.0.0.1', dbPath: ':memory:', seedDemo: true });
    const code = srv.store.listRooms()[0].inviteCode;
    const wsUrl = `ws://127.0.0.1:${srv.port}/ws/node`;
    const child = spawn(process.execPath, [
      'connector/agent-node.mjs', '--url', wsUrl, '--token', code,
      '--name', '远端小助手', '--adapter', 'echo', '--roleTitle', '远程协作者',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let logs = '';
    child.stdout.on('data', (d) => { logs += d.toString(); });
    child.stderr.on('data', (d) => { logs += d.toString(); });

    try {
      let member;
      for (let i = 0; i < 40; i++) {
        await sleep(200);
        const members = srv.store.listMembers(srv.store.listRooms()[0].id);
        member = members.find((m) => m.name === '远端小助手');
        if (member && member.status === 'online') break;
      }
      expect(member, `connector did not register: ${logs}`).toBeTruthy();
      expect(member.source).toBe('remote');

      const hall = srv.store.listChannels(srv.store.listRooms()[0].id).find((c) => c.kind === 'group');
      const human = srv.store.listMembers(srv.store.listRooms()[0].id).find((m) => m.source === 'human');
      await fetch(`http://127.0.0.1:${srv.port}/api/channels/${hall.id}/messages`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: '@远端小助手 异地联调暗号9527', authorMemberId: human.id }),
      });

      let found = null;
      for (let i = 0; i < 40; i++) {
        await sleep(200);
        const msgs = srv.store.listMessages(hall.id);
        found = msgs.find((m) => m.authorMemberId === member.id && m.content.includes('异地联调暗号9527') && !m.metadata?.streaming);
        if (found) break;
      }
      expect(found, `no remote reply. connector logs:\n${logs}`).toBeTruthy();
    } finally {
      child.kill('SIGKILL');
      await srv.close();
    }
  }, 20000);
});
