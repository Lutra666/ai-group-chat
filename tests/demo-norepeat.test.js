import { describe, it, expect } from 'vitest';
import { runDemo } from '../server/adapters/demo.js';

describe('demo multi-round quality without parroting', () => {
  it('extracts clean action terms from 先做X还是先做Y and does not repeat previous round verbatim', async () => {
    const member = { name: 'Nora', roleTitle: '产品经理' };
    const prompt = '议题：大学生自习室小程序先做打卡还是先做拼座？';
    const r1 = await runDemo(member, prompt, { history: [] });
    expect(r1.text).toContain('打卡');
    expect(r1.text).toContain('押在打卡上');
    expect(r1.text).not.toContain('押在室小程序');

    const r2 = await runDemo(member, prompt, {
      history: [
        { name: 'Nora', content: r1.text },
        { name: 'Atlas', content: '从工程成本看，先做拼座需要拼座关系和实时位置状态同步，复杂度高；打卡单机闭环更快验证需求。' },
      ],
    });
    expect(r2.text).not.toBe(r1.text);
    expect(r2.text).not.toBe((await runDemo({ name: 'Atlas', roleTitle: '架构师' }, prompt, { history: [{ name: 'Atlas', content: 'old' }, { name: 'Nora', content: r1.text }] })).text);
  });
});
