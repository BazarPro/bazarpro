import { useRef, useState, type TouchEvent } from 'react';

export function useDemoGallery(count: number) {
  const [active, select] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  function move(by: number) {
    select((current) => (current + by + count) % count);
  }
  const swipe = {
    onTouchStart(event: TouchEvent) {
      const touch = event.touches[0];
      start.current =
        event.touches.length === 1 && !(event.target as Element).closest('input,select,textarea')
          ? { x: touch.clientX, y: touch.clientY }
          : null;
    },
    onTouchCancel() {
      start.current = null;
    },
    onTouchEnd(event: TouchEvent) {
      const origin = start.current;
      start.current = null;
      if (!origin) return;
      const touch = event.changedTouches[0];
      const dx = touch.clientX - origin.x;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(touch.clientY - origin.y) * 1.5)
        move(dx < 0 ? 1 : -1);
    },
  };
  return { active, select, move, swipe };
}
