import { useLayoutEffect, type RefObject } from "react";
import { getToastCardWrap, measureWaitingToasts } from "../core/notifications.js";

/**
 * Tells `onChange` which notifications have to wait for room, each time one arrives, leaves or
 * changes height, or the window is resized. `activeIds` go from the oldest to the newest.
 * `position` is anything that moves the stack, so the room is read again.
 */
export function useWaitingToasts(
  activeIds: readonly number[],
  slots: RefObject<Map<number, HTMLElement>>,
  readRoom: () => number,
  onChange: (waitingIds: readonly number[]) => void,
  position?: string | number,
): void {
  const idsKey = activeIds.join(",");
  useLayoutEffect(() => {
    if (!idsKey) return;
    const ids = idsKey.split(",").map(Number);
    const getSlot = (id: number) => slots.current.get(id) ?? null;
    const update = () => onChange(measureWaitingToasts(ids, getSlot, readRoom()));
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
  }, [idsKey, slots, readRoom, onChange, position]);
}
