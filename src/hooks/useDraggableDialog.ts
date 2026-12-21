import { useEffect, useRef } from 'react';
import type React from 'react';

export function useDraggableDialog() {
  const offset = useRef({ x: 0, y: 0 });
  const stopDrag = useRef<(() => void) | null>(null);

  useEffect(() => () => stopDrag.current?.(), []);

  const onTitleMouseDown = (event: React.MouseEvent) => {
    const target = event.target as HTMLElement;
    if (event.button !== 0 || target.closest('button')) return;
    const dialog = event.currentTarget.closest<HTMLElement>('.win-dialog');
    if (!dialog) return;

    event.preventDefault();
    stopDrag.current?.();
    const bounds = dialog.getBoundingClientRect();
    const origin = offset.current;
    const startX = event.clientX;
    const startY = event.clientY;
    let pointerX = startX;
    let pointerY = startY;
    let frame = 0;
    dialog.style.willChange = 'transform';

    const paint = () => {
      frame = 0;
      const x = Math.max(4 - bounds.left, Math.min(pointerX - startX, window.innerWidth - bounds.right - 4));
      const y = Math.max(4 - bounds.top, Math.min(pointerY - startY, window.innerHeight - bounds.bottom - 4));
      offset.current = { x: origin.x + x, y: origin.y + y };
      dialog.style.transform = `translate3d(${offset.current.x}px, ${offset.current.y}px, 0)`;
    };

    const onMove = (move: MouseEvent) => {
      pointerX = move.clientX;
      pointerY = move.clientY;
      if (!frame) frame = requestAnimationFrame(paint);
    };

    const finish = () => {
      if (frame) cancelAnimationFrame(frame);
      dialog.style.removeProperty('will-change');
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('blur', finish);
      stopDrag.current = null;
    };

    const onUp = (up: MouseEvent) => {
      if (up.button !== 0) return;
      pointerX = up.clientX;
      pointerY = up.clientY;
      finish();
      paint();
    };

    stopDrag.current = finish;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('blur', finish);
  };

  return onTitleMouseDown;
}
