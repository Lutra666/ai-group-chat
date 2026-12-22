import { describe, it, expect } from 'vitest';
import { runDemo } from '../server/adapters/demo.js';

describe('clean demo phrasing and context carry-over', () => {
  it('extracts natural comparison terms without slicing broken fragments', async () => {
    const r = await runDemo(
      { name: 'Atlas', roleTitle: '架构师' },
      '议题：远程办公好还是坐班好？\n请发表观点',
      { history: [{ name: 'Nora', content: '我认为远程办公更灵活，适合结果导向的团队。' }] },
    );
    expect(r.text).toContain('远程办公');
    expect(r.text).toContain('坐班');
    expect(r.text).not.toMatch(/办公好还的|班好异常|好还是坐班好的边界/);
  });

  it('never quotes system banners or nested 刚才...提到 chains as peer speech', async () => {
    const r = await runDemo(
      { name: 'Atlas', roleTitle: '架构师' },
      '议题：先做网页端还是桌面端？\n请接着讨论',
      {
        history: [
          { name: 'Nora', content: '先做网页端更容易让朋友点开就用。' },
          { name: '成员', content: '串聊开始｜议题：先做网页端还是桌面端' },
          { name: 'Atlas', content: '桌面端安装成本高。' },
        ],
      },
    );
    expect(r.text).not.toContain('串聊开始');
    expect(r.text).not.toMatch(/刚才 .* 刚才/);
  });
});
