/**
 * The DOM side of the time components' input: keyboard capture and wheel steps.
 * (The logic files take plain `{ key, shift, repeat }` and step counts, so Android
 * and Wear OS feed them from their own events.)
 *
 * API
 * - `keyInput(event)`: KeyboardEvent → `{ key, shift, repeat }`, with the page's vim
 *   keys folded into arrows (h j k l), as in sections.ts.
 * - `useKeyCapture(active, handle, exclusive = true)`: while `active`, every keydown goes
 *   to `handle` first (window, capture phase), before the page's own shortcuts. Handled
 *   keys are swallowed; with `exclusive`, so is any other plain key (the picker is modal).
 *   Ctrl/Alt/Meta combinations always pass through.
 * - `useWheelSteps(ref, onSteps)`: native non-passive wheel listener on `ref` that turns
 *   mouse notches and touchpad scrolls into whole steps (`event` given for its position).
 */

import { useEffect, useRef, type RefObject } from 'react';

export interface KeyInput {
  key: string;
  shift: boolean;
  repeat: boolean;
}

const VIM: Record<string, string> = { h: 'ArrowLeft', j: 'ArrowDown', k: 'ArrowUp', l: 'ArrowRight' };

export function keyInput(event: KeyboardEvent): KeyInput {
  const key = VIM[event.key.toLowerCase()] ?? event.key;
  return { key, shift: event.shiftKey, repeat: event.repeat };
}

export function useKeyCapture(active: boolean, handle: (input: KeyInput) => boolean, exclusive = true): void {
  const latest = useRef(handle);
  latest.current = handle;
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
      const handled = latest.current(keyInput(event));
      if (handled || (exclusive && !/^F\d+$/.test(event.key))) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active, exclusive]);
}

/** Pixels of touchpad scroll per step; a mouse notch (≥ this) is always one step. */
const PIXELS_PER_STEP = 40;

export function useWheelSteps<T extends HTMLElement | SVGElement>(
  ref: RefObject<T | null>,
  onSteps: (steps: number, event: WheelEvent) => void,
): void {
  const latest = useRef(onSteps);
  latest.current = onSteps;
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let pending = 0;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
      if (delta === 0) return;
      let steps: number;
      if (event.deltaMode !== 0 || Math.abs(delta) >= PIXELS_PER_STEP) {
        pending = 0;
        steps = Math.sign(delta);
      } else {
        pending += delta;
        steps = Math.trunc(pending / PIXELS_PER_STEP);
        pending -= steps * PIXELS_PER_STEP;
      }
      if (steps !== 0) latest.current(steps, event);
    };
    element.addEventListener('wheel', onWheel as EventListener, { passive: false });
    return () => element.removeEventListener('wheel', onWheel as EventListener);
  }, [ref]);
}
