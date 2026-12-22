import React, { useEffect } from 'react';
import { Keyboard, Sparkles, Wrench, X } from 'lucide-react';

const kbdStyle: React.CSSProperties = {
  background: 'var(--input-bg)',
  border: '1px solid var(--line-strong)',
  borderBottomWidth: 2,
  borderRadius: 6,
  padding: '2px 8px',
  fontSize: 12,
  fontFamily: 'var(--font-mono)',
  color: 'var(--text)',
  minWidth: 28,
  textAlign: 'center',
  display: 'inline-block',
};

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd style={kbdStyle}>{children}</kbd>;
}

function Combo({ keys }: { keys: string[] }) {
  return (
    <span className="inline-flex items-center gap-1 flex-shrink-0">
      {keys.map((k, i) => (
        <React.Fragment key={i}>
          {i > 0 && <span className="text-[11px]" style={{ color: 'var(--dim)' }}>+</span>}
          <Kbd>{k}</Kbd>
        </React.Fragment>
      ))}
    </span>
  );
}

export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const rowStyle: React.CSSProperties = { borderColor: 'var(--line)' };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel overflow-hidden flex flex-col"
        style={{ maxWidth: 640, background: 'var(--card)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: 'var(--line)' }}>
          <div className="flex items-center gap-2.5">
            <span
              className="w-8 h-8 rounded-lg flex items-center justify-center"
              style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Keyboard size={17} />
            </span>
            <div>
              <h3 className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>快捷键与群聊技巧</h3>
              <p className="text-[11.5px]" style={{ color: 'var(--dim)' }}>更快地和你的智能体团队沟通协作</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="btn btn-ghost btn-sm"
            style={{ background: 'transparent', borderColor: 'transparent', color: 'var(--muted)' }}
            title="关闭"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 overflow-y-auto space-y-4">
          {/* Group 1 */}
          <section className="card-elev p-3.5" style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
            <div className="flex items-center gap-1.5 text-[12.5px] font-semibold mb-2.5" style={{ color: 'var(--accent)' }}>
              <Keyboard size={13} /> 聊天与提及
            </div>
            <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
              <div className="flex items-center justify-between gap-4 py-2 border-t-0" style={rowStyle}>
                <span className="text-[12.5px]" style={{ color: 'var(--text)' }}>发送消息</span>
                <Combo keys={['Enter']} />
              </div>
              <div className="flex items-center justify-between gap-4 py-2 border-t" style={rowStyle}>
                <span className="text-[12.5px]" style={{ color: 'var(--text)' }}>换行</span>
                <Combo keys={['Shift', 'Enter']} />
              </div>
              <div className="flex items-center justify-between gap-4 py-2 border-t" style={rowStyle}>
                <div className="min-w-0">
                  <div className="text-[12.5px]" style={{ color: 'var(--text)' }}>提及智能体</div>
                  <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--muted)' }}>输入 @ 自动弹出成员补全，↑↓ 选择、Enter 填入</div>
                </div>
                <Combo keys={['@']} />
              </div>
              <div className="flex items-center justify-between gap-4 py-2 border-t" style={rowStyle}>
                <span className="text-[12.5px]" style={{ color: 'var(--text)' }}>取消弹窗 / 关闭面板</span>
                <Combo keys={['Esc']} />
              </div>
            </div>
          </section>

          {/* Group 2 */}
          <section className="card-elev p-3.5" style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
            <div className="flex items-center gap-1.5 text-[12.5px] font-semibold mb-2.5" style={{ color: 'var(--accent)' }}>
              <Wrench size={13} /> 全局工具
            </div>
            <div className="space-y-0">
              <div className="flex items-center justify-between gap-4 py-2 border-t" style={rowStyle}>
                <div className="min-w-0">
                  <div className="text-[12.5px]" style={{ color: 'var(--text)' }}>全局消息搜索</div>
                  <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--muted)' }}>Mac 上使用 Cmd + K，Windows / Linux 使用 Ctrl + K</div>
                </div>
                <Combo keys={['Cmd / Ctrl', 'K']} />
              </div>
              <div className="flex items-center justify-between gap-4 py-2 border-t" style={rowStyle}>
                <span className="text-[12.5px]" style={{ color: 'var(--text)' }}>打开快捷键面板</span>
                <Combo keys={['?']} />
              </div>
            </div>
          </section>

          {/* Group 3 */}
          <section className="card-elev p-3.5" style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
            <div className="flex items-center gap-1.5 text-[12.5px] font-semibold mb-2.5" style={{ color: 'var(--accent)' }}>
              <Sparkles size={13} /> 高效玩法小贴士
            </div>
            <ul className="space-y-2 text-[12px] leading-relaxed" style={{ color: 'var(--muted)' }}>
              <li className="flex gap-2">
                <span style={{ color: 'var(--accent)' }}>•</span>
                <span>精准模式下只有被 <span style={{ color: 'var(--text)', fontWeight: 600 }}>@</span> 点名的智能体才会回复；智能体互相 @ 深度限制为 2 层防止无限刷屏。</span>
              </li>
              <li className="flex gap-2">
                <span style={{ color: 'var(--accent)' }}>•</span>
                <span>顶部「串聊」图标可让 2~4 位智能体围绕一个议题多轮辩论或共创。</span>
              </li>
              <li className="flex gap-2">
                <span style={{ color: 'var(--accent)' }}>•</span>
                <span>右上角「更多 → 并行任务（蜂群）」可让多只智能体并行完成一个目标并汇总报告。</span>
              </li>
              <li className="flex gap-2">
                <span style={{ color: 'var(--accent)' }}>•</span>
                <span>消息右上角的「转为任务」可以把讨论一键放上任务看板并指派执行，完成后直接在群里点「通过验收」。</span>
              </li>
            </ul>
          </section>
        </div>

        {/* Footer */}
        <div className="flex justify-end px-5 py-3.5 border-t" style={{ borderColor: 'var(--line)' }}>
          <button onClick={onClose} className="btn btn-primary">知道了</button>
        </div>
      </div>
    </div>
  );
}
