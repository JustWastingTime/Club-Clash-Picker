import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';

/** What is being dragged: a card on the board, or a club member from the roster sidebar. */
export type DragSource = { kind: 'slot'; slotId: string } | { kind: 'member'; name: string };

/** Where it was dropped: onto a card, or back onto the roster sidebar. */
export type DropTarget = { kind: 'slot'; slotId: string } | { kind: 'roster' };

export interface SlotDrag {
  /** The slot being dragged, if any. */
  draggingId: string | null;
  /** The member being dragged from the sidebar, if any. */
  draggingMember: string | null;
  /** The slot currently under the pointer, which will receive the drop. */
  overId: string | null;
  /** True while a board card is held over the roster sidebar. */
  overRoster: boolean;
  /** Attach to a card's drag handle's onPointerDown. */
  startDrag: (slotId: string, event: ReactPointerEvent<HTMLElement>) => void;
  /** Attach to a sidebar member's onPointerDown. */
  startMemberDrag: (name: string, event: ReactPointerEvent<HTMLElement>) => void;
}

const EDGE = 70;
const MAX_SCROLL_STEP = 18;
/** A member row only starts dragging after the pointer moves this far, so taps still work. */
const MEMBER_THRESHOLD = 5;

interface DragState {
  source: DragSource;
  /** The element that follows the pointer: the card itself, or a floating copy of a member row. */
  element: HTMLElement;
  ghost: boolean;
  started: boolean;
  startX: number;
  startY: number;
  startScrollX: number;
  startScrollY: number;
  lastX: number;
  lastY: number;
  over: DropTarget | null;
  frame: number;
}

function sameTarget(a: DropTarget | null, b: DropTarget | null): boolean {
  if (!a || !b) return a === b;
  if (a.kind !== b.kind) return false;
  return a.kind === 'roster' || a.slotId === (b as { slotId: string }).slotId;
}

/**
 * Pointer-based dragging, so it works with a mouse and on phones alike (native HTML5
 * drag-and-drop does nothing on touch screens). Cards follow the pointer themselves; a member
 * dragged out of the sidebar gets a floating copy, since the sidebar clips its contents. The
 * drop target is whatever `[data-slot-id]` or `[data-drop-roster]` element sits underneath.
 * Dragging near the top or bottom of the window scrolls, so a card can travel between teams.
 */
export function useSlotDrag(onDrop: (source: DragSource, target: DropTarget) => void): SlotDrag {
  const [active, setActive] = useState<DragSource | null>(null);
  const [over, setOver] = useState<DropTarget | null>(null);

  const state = useRef<DragState | null>(null);
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;

  const update = useCallback(() => {
    const drag = state.current;
    if (!drag || !drag.started) return;
    if (drag.ghost) {
      drag.element.style.transform = `translate(${drag.lastX}px, ${drag.lastY}px)`;
    } else {
      const dx = drag.lastX - drag.startX + (window.scrollX - drag.startScrollX);
      const dy = drag.lastY - drag.startY + (window.scrollY - drag.startScrollY);
      drag.element.style.transform = `translate(${dx}px, ${dy}px)`;
    }

    const under = document.elementFromPoint(drag.lastX, drag.lastY);
    let next: DropTarget | null = null;
    const slotId = under?.closest<HTMLElement>('[data-slot-id]')?.dataset.slotId;
    if (slotId && !(drag.source.kind === 'slot' && drag.source.slotId === slotId)) {
      next = { kind: 'slot', slotId };
    } else if (drag.source.kind === 'slot' && under?.closest('[data-drop-roster]')) {
      next = { kind: 'roster' };
    }
    if (!sameTarget(next, drag.over)) {
      drag.over = next;
      setOver(next);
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

  const begin = useCallback(() => {
    const drag = state.current;
    if (!drag || drag.started) return;
    drag.started = true;
    if (drag.ghost) document.body.appendChild(drag.element);
    drag.frame = requestAnimationFrame(tick);
    document.body.classList.add('is-dragging');
    if (drag.source.kind === 'member') document.body.classList.add('is-dragging-member');
    setActive(drag.source);
    update();
  }, [tick, update]);

  const finish = useCallback((commit: boolean) => {
    const drag = state.current;
    if (!drag) return;
    cancelAnimationFrame(drag.frame);
    if (drag.ghost) drag.element.remove();
    else drag.element.style.transform = '';
    state.current = null;
    setActive(null);
    setOver(null);
    document.body.classList.remove('is-dragging', 'is-dragging-member');
    if (commit && drag.started && drag.over) onDropRef.current(drag.source, drag.over);
  }, []);

  const [listening, setListening] = useState(false);
  useEffect(() => {
    if (!listening) return;
    const onMove = (event: PointerEvent) => {
      const drag = state.current;
      if (!drag) return;
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      if (!drag.started) {
        const moved = Math.hypot(drag.lastX - drag.startX, drag.lastY - drag.startY);
        if (moved < MEMBER_THRESHOLD) return;
        begin();
      }
      event.preventDefault();
      update();
    };
    const onUp = () => {
      finish(true);
      setListening(false);
    };
    const onCancel = () => {
      finish(false);
      setListening(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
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
  }, [listening, begin, update, finish]);

  // Never leave a card stranded mid-air if the component goes away during a drag.
  useEffect(() => () => finish(false), [finish]);

  const prepare = (
    source: DragSource,
    element: HTMLElement,
    ghost: boolean,
    event: ReactPointerEvent<HTMLElement>,
  ) => {
    state.current = {
      source,
      element,
      ghost,
      started: false,
      startX: event.clientX,
      startY: event.clientY,
      startScrollX: window.scrollX,
      startScrollY: window.scrollY,
      lastX: event.clientX,
      lastY: event.clientY,
      over: null,
      frame: 0,
    };
    setListening(true);
  };

  const startDrag = useCallback(
    (slotId: string, event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || state.current) return;
      const element = event.currentTarget.closest<HTMLElement>('[data-slot-id]');
      if (!element) return;
      event.preventDefault();
      prepare({ kind: 'slot', slotId }, element, false, event);
      begin();
    },
    [begin],
  );

  const startMemberDrag = useCallback((name: string, event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || state.current || !name.trim()) return;
    const row = event.currentTarget;
    const rect = row.getBoundingClientRect();
    const ghost = row.cloneNode(true) as HTMLElement;
    ghost.classList.add('drag-ghost');
    ghost.style.width = `${rect.width}px`;
    ghost.style.marginLeft = `${rect.left - event.clientX}px`;
    ghost.style.marginTop = `${rect.top - event.clientY}px`;
    // Touch screens would otherwise scroll the sidebar instead of dragging.
    if (event.pointerType !== 'mouse') event.preventDefault();
    prepare({ kind: 'member', name }, ghost, true, event);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    draggingId: active?.kind === 'slot' ? active.slotId : null,
    draggingMember: active?.kind === 'member' ? active.name : null,
    overId: over?.kind === 'slot' ? over.slotId : null,
    overRoster: over?.kind === 'roster',
    startDrag,
    startMemberDrag,
  };
}
