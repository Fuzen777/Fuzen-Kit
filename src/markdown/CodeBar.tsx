import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { resolveFixedPortalOffset } from "../core/primitives.js";
import { Button } from "../react/Button.js";
import { CopyButton } from "../react/CopyButton.js";

/** Kept here instead of in `ICONS`, so a change to one doesn't touch the components that use those. */
const draw = (path: string) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={path} />
  </svg>
);
const NUMBERS = draw("M4 9h16M4 15h16M10 3 8 21M16 3l-2 18");
const SCROLL = draw("M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4");

const GAP = 6;
/** Kept clear above, since the title bar's own window takes the clicks over Maximize. */
const TITLE_BAR = 44;

interface Point {
  x: number;
  y: number;
}

function isInTriangle(point: Point, a: Point, b: Point, c: Point): boolean {
  const side = (from: Point, to: Point) => (to.x - from.x) * (point.y - from.y) - (to.y - from.y) * (point.x - from.x);
  const sides = [side(a, b), side(b, c), side(c, a)];
  return sides.every((value) => value >= 0) || sides.every((value) => value <= 0);
}

/** Whether `point` lies between where the pointer left the block and the bar. */
export function isOnWayToBar(point: Point, from: Point, box: { left: number; top: number; right: number; bottom: number }): boolean {
  const corners = [{ x: box.left, y: box.top }, { x: box.right, y: box.top }, { x: box.right, y: box.bottom }, { x: box.left, y: box.bottom }];
  return corners.some((corner, index) => corners.slice(index + 1).some((other) => isInTriangle(point, from, corner, other)));
}

/**
 * The code block that is pointed at. It stays while the pointer goes toward its bar, however slowly, as an open
 * submenu does, and while a list of the bar is open. A block of another `version` is no longer on the page.
 */
export function useHoveredBlock(root: RefObject<HTMLElement | null>, bar: RefObject<HTMLElement | null>, selector: string, version = ""): [HTMLElement | null, (block: HTMLElement | null) => void] {
  const [found, setFound] = useState<{ block: HTMLElement; version: string } | null>(null);
  const block = found?.version === version ? found.block : null;
  const setBlock = useCallback((next: HTMLElement | null) => setFound((before) => (next === null ? null : before?.block === next && before.version === version ? before : { block: next, version })), [version]);

  useEffect(() => {
    const element = root.current;
    if (!element || block) return;
    const onOver = (event: PointerEvent) => {
      const over = event.target instanceof Element ? event.target.closest<HTMLElement>(selector) : null;
      if (over && element.contains(over)) setBlock(over);
    };
    element.addEventListener("pointerover", onOver);
    return () => element.removeEventListener("pointerover", onOver);
  }, [root, selector, block, setBlock]);

  useEffect(() => {
    if (!block) return;
    let last: Point | null = null;
    const onMove = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const point = { x: event.clientX, y: event.clientY };
      if (target && block.contains(target)) {
        last = point;
        return;
      }
      const box = bar.current?.getBoundingClientRect();
      if (bar.current && ((target && bar.current.contains(target)) || bar.current.querySelector('[aria-expanded="true"]'))) return;
      if (last && box && isOnWayToBar(point, last, box)) return;
      const other = target?.closest<HTMLElement>(selector) ?? null;
      setBlock(other && root.current?.contains(other) ? other : null);
    };
    document.addEventListener("pointermove", onMove);
    return () => document.removeEventListener("pointermove", onMove);
  }, [block, bar, root, selector, setBlock]);

  return [block, setBlock];
}

/** What can be seen of an element, between the parts around it that scroll. */
function visiblePart(element: HTMLElement): { left: number; right: number; top: number; bottom: number } | null {
  const box = element.getBoundingClientRect();
  let { left, right, top, bottom } = box;
  top = Math.max(top, 0);
  bottom = Math.min(bottom, window.innerHeight);
  for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(parent);
    if (overflowX === "visible" && overflowY === "visible") continue;
    const frame = parent.getBoundingClientRect();
    left = Math.max(left, frame.left);
    right = Math.min(right, frame.right);
    top = Math.max(top, frame.top);
    bottom = Math.min(bottom, frame.bottom);
  }
  return bottom - top > 4 && right > left ? { left, right, top, bottom } : null;
}

export interface CodeBarProps {
  ref: RefObject<HTMLDivElement | null>;
  block: HTMLElement;
  /** The name of the language, or a list to choose it from. */
  language: ReactNode;
  code: () => string;
  /** Left out for a single line, which needs no number. */
  numbers?: { isOn: boolean; toggle: () => void };
  scrolling: { isOn: boolean; toggle: () => void };
  /** Gives the keyboard back to the code. */
  onLeave: () => void;
  onBlur?: (event: FocusEvent<HTMLDivElement>) => void;
}

/** A bar over a code block, in the look of the toolbar over selected text. */
export function CodeBar({ ref, block, language, code, numbers, scrolling, onLeave, onBlur }: CodeBarProps) {
  const latest = useRef(onLeave);
  useEffect(() => {
    latest.current = onLeave;
  });

  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    const place = () => {
      const seen = visiblePart(block);
      bar.style.visibility = seen ? "" : "hidden";
      if (!seen) return;
      const offset = resolveFixedPortalOffset(bar.parentElement);
      const above = block.getBoundingClientRect().top - bar.offsetHeight - GAP;
      const isAbove = above >= Math.max(TITLE_BAR, seen.top - bar.offsetHeight - GAP - 1);
      const centered = (seen.left + seen.right - bar.offsetWidth) / 2;
      bar.style.left = `${Math.max(GAP, Math.min(centered, window.innerWidth - bar.offsetWidth - GAP)) - offset.x}px`;
      // While the block's start is out of sight, the bar stays at the top of what can be seen of it.
      bar.style.top = `${(isAbove ? above : Math.max(seen.top, TITLE_BAR) + GAP) - offset.y}px`;
    };
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(bar);
    observer?.observe(block);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      observer?.disconnect();
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [ref, block]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    latest.current();
  };

  return createPortal(
    <div
      ref={ref}
      className="fui-code-bar"
      role="toolbar"
      aria-label="Code Block"
      onKeyDown={onKeyDown}
      onBlur={onBlur}
      // What is selected, and the cursor, stay where they are.
      onMouseDown={(event) => event.target instanceof Element && !event.target.closest("input, .fui-code-bar-language") && event.preventDefault()}
    >
      {typeof language === "string" ? <span className="fui-code-bar-name fui-truncate">{language}</span> : language}
      {numbers ? <Button variant="ghost" size="icon-sm" tooltip="Line Numbers" active={numbers.isOn} onClick={numbers.toggle}>{NUMBERS}</Button> : null}
      <Button variant="ghost" size="icon-sm" tooltip="Scroll Long Lines" active={scrolling.isOn} onClick={scrolling.toggle}>{SCROLL}</Button>
      <CopyButton variant="ghost" size="sm" aria-label="Copy Code" onCopy={() => navigator.clipboard.writeText(code())} />
    </div>,
    document.body,
  );
}
