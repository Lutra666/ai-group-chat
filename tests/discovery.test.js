import dgram from 'node:dgram';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { startDiscoveryResponder } from '../server/discovery.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function createClient() {
  const client = dgram.createSocket('udp4');
  client.on('error', () => {});
  return client;
}

function bindClient(client) {
  return new Promise((resolve) => client.bind(0, '0.0.0.0', resolve));
}

describe('discovery responder', () => {
  const cleanups = [];
  afterEach(() => {
    while (cleanups.length) {
      try { cleanups.pop()(); } catch { /* ignore */ }
    }
  });

  it('responds to NEXUS_DISCOVER_V1 with hub info and closes idempotently', async () => {
    const s = startDiscoveryResponder({
      port: 0,
      getUrl: () => 'http://10.69.211.228:8787',
      getRoomName: () => '测试群',
      getInviteCode: () => 'NX-888888',
    });
    cleanups.push(() => s.close());
    const boundPort = await s.ready;
    expect(typeof boundPort).toBe('number');
    expect(boundPort).toBeGreaterThan(0);
    expect(s.port).toBe(boundPort);

    const client = createClient();
    cleanups.push(() => { try { client.close(); } catch { /* ignore */ } });
    await bindClient(client);

    const reply = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('discovery reply timeout')), 5000);
      client.on('message', (msg) => {
        clearTimeout(timer);
        try { resolve(JSON.parse(msg.toString('utf8'))); } catch (e) { reject(e); }
      });
      client.send(Buffer.from('NEXUS_DISCOVER_V1'), boundPort, '127.0.0.1');
    });

    expect(reply.app).toBe('NEXUS');
    expect(reply.version).toBe(JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')).version);
    expect(reply.name).toBe('测试群');
    expect(reply.httpUrl).toBe('http://10.69.211.228:8787');
    expect(reply.wsUrl).toBe('ws://10.69.211.228:8787/ws/client');
    expect(reply.inviteCode).toBe('NX-888888');

    expect(() => { s.close(); s.close(); }).not.toThrow();
    client.close();
  });

  it('ignores non-discovery garbage messages', async () => {
    const s = startDiscoveryResponder({
      port: 0,
      getUrl: () => 'http://10.69.211.228:8787',
      getRoomName: () => '测试群',
      getInviteCode: () => 'NX-888888',
    });
    cleanups.push(() => s.close());
    const boundPort = await s.ready;

    const client = createClient();
    cleanups.push(() => { try { client.close(); } catch { /* ignore */ } });
    await bindClient(client);

    let received = false;
    client.on('message', () => { received = true; });

    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 300);
      client.send(Buffer.from('hello'), boundPort, '127.0.0.1');
      // keep timer reference for clarity; fires once after 300ms
      expect(timer).toBeTruthy();
    });
    expect(received).toBe(false);
    client.close();
    s.close();
  });
});
