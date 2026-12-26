import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';

export function useLongPress(
  onLongPress: () => void,
  opts: { delayMs?: number; moveTolerance?: number } = {},
) {
  const { delayMs = 520, moveTolerance = 10 } = opts;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const triggeredRef = useRef(false);
  const [pressing, setPressing] = useState(false);

  const clear = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startRef.current = null;
    setPressing(false);
  }, []);

  useEffect(() => clear, [clear]);

  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    triggeredRef.current = false;
    startRef.current = { x: e.clientX, y: e.clientY };
    setPressing(true);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      startRef.current = null;
      triggeredRef.current = true;
      setPressing(false);
      onLongPress();
    }, delayMs);
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    const start = startRef.current;
    if (!start) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > moveTolerance) clear();
  };

  const end = () => clear();
  const onContextMenu = (e: ReactMouseEvent) => {
    e.preventDefault();
  };
  const consumeLongPress = () => {
    const was = triggeredRef.current;
    triggeredRef.current = false;
    return was;
  };

  return {
    pressing,
    consumeLongPress,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: end,
      onPointerCancel: end,
      onPointerLeave: end,
      onContextMenu,
    },
  };
}
