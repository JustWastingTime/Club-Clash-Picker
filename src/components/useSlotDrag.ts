import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

export interface SlotDrag {
  /** The slot being dragged, if any. */
  draggingId: string | null;
  /** The slot currently under the pointer, which will swap with the dragged one on drop. */
  overId: string | null;
  /** Attach to a drag handle's onPointerDown. */
  startDrag: (slotId: string, event: ReactPointerEvent<HTMLElement>) => void;
}

const EDGE = 70;
const MAX_SCROLL_STEP = 18;

/**
 * Pointer-based dragging of slot cards, so it works with a mouse and on phones alike
 * (native HTML5 drag-and-drop does nothing on touch screens). The card itself follows the
 * pointer; the drop target is whatever `[data-slot-id]` element sits underneath. Dragging
 * near the top or bottom of the window scrolls, so a card can travel from Team 1 to Team 2.
 */
export function useSlotDrag(onDrop: (fromSlotId: string, toSlotId: string) => void): SlotDrag {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const state = useRef<{
    id: string;
    element: HTMLElement;
    startX: number;
    startY: number;
    startScrollX: number;
    startScrollY: number;
    lastX: number;
    lastY: number;
    overId: string | null;
    frame: number;
  } | null>(null);

  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;

  const update = useCallback(() => {
    const drag = state.current;
    if (!drag) return;
    const dx = drag.lastX - drag.startX + (window.scrollX - drag.startScrollX);
    const dy = drag.lastY - drag.startY + (window.scrollY - drag.startScrollY);
    drag.element.style.transform = `translate(${dx}px, ${dy}px)`;

    const under = document.elementFromPoint(drag.lastX, drag.lastY);
    const target = under?.closest<HTMLElement>('[data-slot-id]');
    const id = target?.dataset.slotId ?? null;
    const next = id && id !== drag.id ? id : null;
    if (next !== drag.overId) {
      drag.overId = next;
      setOverId(next);
    }
  }, []);

  const tick = useCallback(() => {
    const drag = state.current;
    if (!drag) return;
    let step = 0;
    if (drag.lastY < EDGE) step = -Math.ceil(((EDGE - drag.lastY) / EDGE) * MAX_SCROLL_STEP);
    else if (drag.lastY > window.innerHeight - EDGE)
      step = Math.ceil(((drag.lastY - (window.innerHeight - EDGE)) / EDGE) * MAX_SCROLL_STEP);
    if (step !== 0) {
      window.scrollBy(0, step);
      update();
    }
    drag.frame = requestAnimationFrame(tick);
  }, [update]);

  const finish = useCallback((commit: boolean) => {
    const drag = state.current;
    if (!drag) return;
    cancelAnimationFrame(drag.frame);
    drag.element.style.transform = '';
    state.current = null;
    setDraggingId(null);
    setOverId(null);
    document.body.classList.remove('is-dragging');
    if (commit && drag.overId) onDropRef.current(drag.id, drag.overId);
  }, []);

  useEffect(() => {
    if (!draggingId) return;
    const onMove = (event: PointerEvent) => {
      const drag = state.current;
      if (!drag) return;
      event.preventDefault();
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      update();
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') finish(false);
    };
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
    };
  }, [draggingId, update, finish]);

  // Never leave a card stranded mid-air if the component goes away during a drag.
  useEffect(() => () => finish(false), [finish]);

  const startDrag = useCallback(
    (slotId: string, event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || state.current) return;
      const element = event.currentTarget.closest<HTMLElement>('[data-slot-id]');
      if (!element) return;
      event.preventDefault();
      state.current = {
        id: slotId,
        element,
        startX: event.clientX,
        startY: event.clientY,
        startScrollX: window.scrollX,
        startScrollY: window.scrollY,
        lastX: event.clientX,
        lastY: event.clientY,
        overId: null,
        frame: 0,
      };
      state.current.frame = requestAnimationFrame(tick);
      document.body.classList.add('is-dragging');
      setDraggingId(slotId);
    },
    [tick],
  );

  return { draggingId, overId, startDrag };
}
