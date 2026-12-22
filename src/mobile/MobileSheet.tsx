import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { CSSProperties } from 'react';

interface MobileSheetProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  themeVars: CSSProperties;
}

export function MobileSheet({ open, title, subtitle, onClose, children, themeVars }: MobileSheetProps) {
  const touchStartY = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="mapp m-sheet-portal" style={themeVars}>
      <div className="m-sheet-backdrop" onClick={onClose} />
      <div
        className="m-sheet"
        role="dialog"
        aria-modal="true"
        onTouchStart={(e) => {
          touchStartY.current = e.touches[0]?.clientY ?? null;
        }}
        onTouchEnd={(e) => {
          const start = touchStartY.current;
          touchStartY.current = null;
          if (start == null) return;
          const end = e.changedTouches[0]?.clientY ?? start;
          if (end - start > 56) onClose();
        }}
      >
        <div className="m-sheet-grabzone">
          <div className="m-sheet-grabber" />
        </div>
        {(title || subtitle) && (
          <div className="m-sheet-head">
            <div className="m-sheet-head-text">
              {title && <div className="m-sheet-title">{title}</div>}
              {subtitle && <div className="m-sheet-subtitle">{subtitle}</div>}
            </div>
            <button type="button" className="m-icon-btn m-sheet-close" onClick={onClose} aria-label="关闭">
              <X size={18} />
            </button>
          </div>
        )}
        <div className="m-sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
