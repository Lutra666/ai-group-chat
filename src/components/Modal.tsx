import React, { useEffect, useId } from 'react';
import { X } from 'lucide-react';

const openStack: string[] = [];

export function Modal({
  title, subtitle, icon, onClose, children, footer, maxWidth = 640,
}: {
  title?: React.ReactNode; subtitle?: React.ReactNode; icon?: React.ReactNode;
  onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; maxWidth?: number;
}) {
  const id = useId();

  useEffect(() => {
    openStack.push(id);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openStack[openStack.length - 1] === id) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      const idx = openStack.indexOf(id);
      if (idx !== -1) openStack.splice(idx, 1);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [id, onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-panel" style={{ maxWidth }} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        {(title || icon) && (
          <div className="px-5 pt-4 pb-3.5 border-b flex items-start justify-between gap-3" style={{ borderColor: 'var(--line)' }}>
            <div className="min-w-0">
              <div className="font-semibold text-[15px] flex items-center gap-2" style={{ color: 'var(--text)' }}>
                {icon && <span style={{ color: 'var(--accent)', display: 'inline-flex' }}>{icon}</span>}
                {title}
              </div>
              {subtitle && <div className="text-xs mt-1" style={{ color: 'var(--muted)' }}>{subtitle}</div>}
            </div>
            <button onClick={onClose} className="btn btn-ghost btn-sm" style={{ padding: 0, width: 26, height: 26, flexShrink: 0 }} aria-label="关闭">
              <X size={15} />
            </button>
          </div>
        )}
        <div className="flex-1 overflow-y-auto">{children}</div>
        {footer && (
          <div className="px-5 py-3.5 border-t flex items-center justify-end gap-2" style={{ borderColor: 'var(--line)', background: 'var(--card)' }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  title = '确认操作', message, confirmText = '确认', cancelText = '取消',
  danger = false, loading = false, onCancel, onConfirm,
}: {
  title?: string; message: React.ReactNode; confirmText?: string; cancelText?: string;
  danger?: boolean; loading?: boolean; onCancel: () => void; onConfirm: () => void | Promise<void>;
}) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      maxWidth={400}
      footer={
        <>
          <button onClick={onCancel} disabled={loading} className="btn">{cancelText}</button>
          <button onClick={() => onConfirm()} disabled={loading} className="btn btn-primary" style={danger ? { background: 'var(--danger)', borderColor: 'var(--danger)', color: '#fff' } : undefined}>
            {loading ? '处理中…' : confirmText}
          </button>
        </>
      }
    >
      <div className="p-5 text-sm leading-relaxed" style={{ color: 'var(--muted)' }}>{message}</div>
    </Modal>
  );
}
