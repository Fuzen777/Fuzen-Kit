import { useLayoutEffect, useRef, type RefObject } from "react";
import { MOTION_MS } from "../core/motionMs.js";
import { getToastCardWrap, measureWaitingToasts } from "../core/notifications.js";

/** Notifications that come together enter one after the other, each pushing up the one before it. */
const ENTRY_GAP_MS = MOTION_MS.toast / 2;

/**
 * Tells `onChange` which notifications have to wait for room, each time one arrives, leaves or
 * changes height, or the window is resized. `activeIds` go from the oldest to the newest.
 * `position` is anything that moves the stack, so the room is read again.
 *
 * It also times the entrance of each one that shows, so several don't unfold as one block.
 */
export function useWaitingToasts(
  activeIds: readonly number[],
  slots: RefObject<Map<number, HTMLElement>>,
  readRoom: () => number,
  onChange: (waitingIds: readonly number[]) => void,
  position?: string | number,
  maxVisible?: number,
): void {
  const idsKey = activeIds.join(",");
  const shownIds = useRef<ReadonlySet<number>>(new Set());
  const nextEntryAt = useRef(0);
  useLayoutEffect(() => {
    if (!idsKey) {
      shownIds.current = new Set();
      return;
    }
    const ids = idsKey.split(",").map(Number);
    const getSlot = (id: number) => slots.current.get(id) ?? null;
    const update = () => {
      const waitingIds = measureWaitingToasts(ids, getSlot, readRoom(), maxVisible);
      const now = performance.now();
      const shown = ids.filter((id) => !waitingIds.includes(id));
      for (const id of shown) {
        if (shownIds.current.has(id)) continue;
        const entryAt = Math.max(now, nextEntryAt.current);
        getSlot(id)?.style.setProperty("--fui-toast-entry-delay", `${Math.round(entryAt - now)}ms`);
        nextEntryAt.current = entryAt + ENTRY_GAP_MS;
      }
      shownIds.current = new Set(shown);
      onChange(waitingIds);
    };
    update();
    window.addEventListener("resize", update);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    for (const id of ids) {
      const card = getToastCardWrap(getSlot(id));
      if (card) observer?.observe(card);
    }
    return () => {
      window.removeEventListener("resize", update);
      observer?.disconnect();
    };
  }, [idsKey, slots, readRoom, onChange, position, maxVisible]);
}
