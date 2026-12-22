import { describe, it, expect } from 'vitest';
import { createDatabase } from '../server/db.js';
import { parseMentions, shouldTriggerFocus } from '../server/orchestrator.js';

describe('orchestrator focus rules', () => {
  const members = [
    { id: 'u1', name: '主持人', source: 'human' },
    { id: 'm1', name: 'Atlas', roleTitle: '架构师', source: 'demo' },
    { id: 'm2', name: '小林的Codex', roleTitle: '研发', source: 'remote' },
  ];

  it('parses Chinese and English @mentions plus @all without duplicates', () => {
    expect(parseMentions('@Atlas 看一下 @小林的Codex @Atlas', members).map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(parseMentions('@all 周知 @Atlas', members).map((m) => m.id).sort()).toEqual(['m1', 'm2']);
    expect(parseMentions('@所有人 集合', members).map((m) => m.id)).toEqual(['m1', 'm2']);
  });

  it('gates focus triggers to prevent agent-to-agent loops', () => {
    const humanMsg = { authorMemberId: 'u1', content: '@Atlas 帮忙', metadata: {} };
    expect(shouldTriggerFocus(members[1], humanMsg, { chainDepth: 0 })).toBe(true);
    expect(shouldTriggerFocus(members[2], humanMsg, { chainDepth: 0 })).toBe(false);

    const agentBroadcast = { authorMemberId: 'm1', content: '大家好', metadata: { chainDepth: 1 } };
    expect(shouldTriggerFocus(members[2], agentBroadcast, { chainDepth: 1 })).toBe(false);

    const agentMention = { authorMemberId: 'm1', content: '@小林的Codex 请接手', metadata: { chainDepth: 1 } };
    expect(shouldTriggerFocus(members[2], agentMention, { chainDepth: 1 })).toBe(true);
    expect(shouldTriggerFocus(members[2], agentMention, { chainDepth: 2 })).toBe(false);

    const targeted = { authorMemberId: 'u1', content: '请看一下', metadata: { targetMemberIds: ['m2'] } };
    expect(shouldTriggerFocus(members[2], targeted, { chainDepth: 0 })).toBe(true);
  });
});
