import { useLayoutEffect, useState, type RefObject } from "react";
import type { FloatingAnchorRect, FloatingPosition, FloatingSize } from "../core/floating.js";
import { resolveFixedPortalOffset } from "../core/primitives.js";

type Place = (anchor: FloatingAnchorRect, panel: FloatingSize, viewport: FloatingSize) => FloatingPosition;

/** Keeps a fixed panel placed by `place` while its content, its anchor or the window changes. */
export function useFloatingPosition(
  active: boolean,
  panelRef: RefObject<HTMLElement | null>,
  getAnchorRect: () => FloatingAnchorRect | null,
  place: Place,
): FloatingPosition | null {
  const [position, setPosition] = useState<FloatingPosition | null>(null);

  useLayoutEffect(() => {
    if (!active) return;
    const panel = panelRef.current;
    if (!panel) return;
    const update = () => {
      const anchor = getAnchorRect();
      if (!anchor) return;
      // The offset size ignores the opening animation's scale. The scroll height is what the content really needs.
      const size = { width: panel.offsetWidth, height: Math.max(panel.offsetHeight, panel.scrollHeight) };
      const next = place(anchor, size, { width: window.innerWidth, height: window.innerHeight });
      const offset = resolveFixedPortalOffset(panel.parentElement);
      const placed = { ...next, left: next.left - offset.x, top: next.top - offset.y };
      setPosition((previous) =>
        previous &&
        previous.left === placed.left &&
        previous.top === placed.top &&
        previous.maxHeight === placed.maxHeight &&
        previous.side === placed.side
          ? previous
          : placed,
      );
    };
    update();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(panel);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  });

  return position;
}
