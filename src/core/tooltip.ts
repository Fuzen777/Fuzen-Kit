import { ICONS, getChangelogIconSvg } from "./icons.js";
import { isReducedMotionActive } from "./primitives.js";

const SHOW_DELAY_MS = 500;
const WARM_WINDOW_MS = 300;
const TOUCH_EVENTS = ["pointerdown", "pointerup", "pointercancel"] as const;
/** After a finger leaves the screen, browsers still report a mouse where it was. */
const AFTER_TOUCH_MS = 1000;
const GAP_PX = 8;
const EDGE_PX = 8;
/** Keeps the arrow off the tooltip's rounded corners. */
const ARROW_INSET_PX = 12;
const GLIDE_MAX_DISTANCE_PX = 280;
const SIBLING_CONTAINER_SELECTOR =
  '[role="toolbar"], [role="tablist"], nav, .fui-title-bar, .fui-notif-drawer-actions, .fui-filter-row';

function sharesSiblingContainer(a: HTMLElement | null, b: HTMLElement | null): boolean {
  if (!a || !b) return false;
  const containerA = a.closest(SIBLING_CONTAINER_SELECTOR);
  if (!containerA) return false;
  return containerA === b.closest(SIBLING_CONTAINER_SELECTOR);
}

function centerDistance(a: DOMRect, b: DOMRect): number {
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  const bx = b.left + b.width / 2;
  const by = b.top + b.height / 2;
  return Math.hypot(ax - bx, ay - by);
}

export type TooltipTone = "neutral" | "warning" | "error" | "success";

const TOOLTIP_OBSERVED_ATTRIBUTES = [
  "data-tooltip",
  "data-tooltip-shortcut",
  "data-tooltip-icon",
  "data-tooltip-tone",
  "data-tooltip-imagery",
];

const SEMANTIC_ICON_FALLBACKS: Readonly<Record<string, string>> = {
  error: ICONS.xCircle,
  success: ICONS.checkCircle,
  warning: ICONS.warning,
  info: ICONS.info,
};

/**
 * Splits a `data-tooltip-shortcut` string (e.g. `"Ctrl+1"`, `"Ctrl+Shift+K"`, `"Ctrl++"`)
 * into individual key cap labels while preserving a trailing or standalone literal `"+"`.
 */
export function parseTooltipShortcut(raw: string | null | undefined): string[] {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return [];
  if (trimmed === "+") return ["+"];

  const keys: string[] = [];
  let current = "";
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === "+") {
      const token = current.trim();
      if (token.length > 0) {
        keys.push(token);
        current = "";
      } else {
        const rest = trimmed.slice(i + 1).trim();
        if (rest.length === 0) {
          keys.push("+");
          current = "";
          break;
        }
        current += ch;
      }
    } else {
      current += ch;
    }
  }
  const tail = current.trim();
  if (tail.length > 0) keys.push(tail);
  return keys;
}

/**
 * Resolves `data-tooltip-icon` strictly against `@fuzen/ui`'s trusted icon registries
 * (`ICONS`, `ITEM_ICONS`, and registered Lucide icons). Never accepts arbitrary HTML.
 */
export function resolveTooltipIconSvg(name: string | null | undefined): string | null {
  const key = name?.trim();
  if (!key) return null;
  if (Object.prototype.hasOwnProperty.call(ICONS, key)) {
    return ICONS[key as keyof typeof ICONS];
  }
  if (Object.prototype.hasOwnProperty.call(SEMANTIC_ICON_FALLBACKS, key)) {
    return SEMANTIC_ICON_FALLBACKS[key];
  }
  return getChangelogIconSvg(key);
}

function normalizeTooltipTone(raw: string | null): TooltipTone {
  if (raw === "warning" || raw === "error" || raw === "success") return raw;
  return "neutral";
}

/** Text that may be cut: `.fui-truncate` on one line, `.fui-truncate-lines` on two. */
const TRUNCATED_SELECTOR = ".fui-truncate, .fui-truncate-lines";
const CONTROL_SELECTOR = "button, label, [role='option'], .fui-slider, .fui-badge";

function findCutText(el: Element): HTMLElement | null {
  const texts = el.matches(TRUNCATED_SELECTOR) ? [el as HTMLElement] : [...el.querySelectorAll<HTMLElement>(TRUNCATED_SELECTOR)];
  return texts.find((text) => text.scrollWidth > text.clientWidth || text.scrollHeight > text.clientHeight + 1) ?? null;
}

/** The element whose tooltip shows for `start`: one that names it, or text cut short. */
function findTooltipTarget(start: EventTarget | null): HTMLElement | null {
  if (!(start instanceof Element)) return null;
  const named = start.closest<HTMLElement>("[data-tooltip]");
  if (named?.getAttribute("data-tooltip")) return named;
  const text = start.closest<HTMLElement>(TRUNCATED_SELECTOR);
  if (text) return findCutText(text);
  const control = start.closest<HTMLElement>(CONTROL_SELECTOR);
  return control ? findCutText(control) : null;
}

/** The element's own tooltip, after its full text when that is cut and the tooltip doesn't say it. */
function readTooltipText(target: HTMLElement): string {
  const named = target.getAttribute("data-tooltip") ?? "";
  const full = findCutText(target)?.textContent?.replace(/\s+/g, " ").trim() ?? "";
  if (!full || named.includes(full)) return named;
  return named ? `${full}\n${named}` : full;
}

/** Several lines are a title, then its details in a softer shade; supports shortcut caps & 3B inline icons. */
function fillTooltip(tip: HTMLElement, target: HTMLElement, text: string) {
  const doc = tip.ownerDocument;
  const [title, ...details] = text.split("\n");
  const keys = parseTooltipShortcut(target.getAttribute("data-tooltip-shortcut"));
  const iconSvg = resolveTooltipIconSvg(target.getAttribute("data-tooltip-icon"));
  const tone = normalizeTooltipTone(target.getAttribute("data-tooltip-tone"));

  if (details.length === 0 && keys.length === 0 && !iconSvg) {
    tip.textContent = title;
    return;
  }

  const nodes: Node[] = [];

  if (iconSvg || keys.length > 0) {
    const head = doc.createElement("div");
    head.className = "fui-tooltip-head";

    if (iconSvg) {
      const iconWrap = doc.createElement("span");
      iconWrap.className = "fui-tooltip-icon";
      iconWrap.dataset.tone = tone;
      iconWrap.setAttribute("aria-hidden", "true");
      iconWrap.innerHTML = iconSvg;
      head.appendChild(iconWrap);
    }

    const titleEl = doc.createElement("span");
    titleEl.className = "fui-tooltip-title";
    titleEl.textContent = title;
    head.appendChild(titleEl);

    if (keys.length > 0) {
      const keysWrap = doc.createElement("span");
      keysWrap.className = "fui-tooltip-keys";
      for (const key of keys) {
        const kbd = doc.createElement("kbd");
        kbd.className = "fui-tooltip-key";
        kbd.textContent = key;
        keysWrap.appendChild(kbd);
      }
      head.appendChild(keysWrap);
    }

    nodes.push(head);
  } else {
    const titleEl = doc.createElement("div");
    titleEl.className = "fui-tooltip-title";
    titleEl.textContent = title;
    nodes.push(titleEl);
  }

  if (details.length > 0) {
    const detailsEl = doc.createElement("div");
    detailsEl.className = "fui-tooltip-details";
    detailsEl.textContent = details.join("\n");
    nodes.push(detailsEl);
  }

  tip.replaceChildren(...nodes);
}

/**
 * Attaches a custom `DESIGN.md` tooltip host to `root` (defaults to `document`) for any element
 * with a non-empty `data-tooltip` attribute, and for text cut short in `.fui-truncate`. Supports optional `data-tooltip-shortcut`,
 * `data-tooltip-icon`, `data-tooltip-tone`, and `data-tooltip-imagery`. Returns a cleanup
 * function that detaches listeners and removes the floating tooltip node.
 */
export function attachTooltipHost(root: Document | HTMLElement = document): () => void {
  const ownerDoc = root instanceof Document ? root : root.ownerDocument;
  const isScoped = root !== ownerDoc;
  if (isScoped && root instanceof HTMLElement) {
    root.setAttribute("data-fui-tooltip-root", "");
  }
  const tip = ownerDoc.createElement("div");
  tip.className = "fui-tooltip";
  tip.setAttribute("role", "tooltip");
  tip.dataset.visible = "false";
  ownerDoc.body.appendChild(tip);

  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastClosedAt = 0;
  let lastTouchAt = -Infinity;
  let currentTarget: HTMLElement | null = null;
  let lastTarget: HTMLElement | null = null;
  let lastTargetRect: DOMRect | null = null;
  let lastPos: { left: number; top: number } | null = null;
  let targetObserver: MutationObserver | null = null;

  const disconnectObserver = () => {
    if (targetObserver) {
      targetObserver.disconnect();
      targetObserver = null;
    }
  };

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const hide = () => {
    clearTimer();
    disconnectObserver();
    if (tip.dataset.visible === "true") {
      lastClosedAt = Date.now();
    }
    tip.dataset.visible = "false";
    delete tip.dataset.imagery;
    delete tip.dataset.glide;
    delete tip.dataset.pop;
    tip.style.removeProperty("transform");
    currentTarget = null;
  };

  const positionTooltip = (target: HTMLElement): { left: number; top: number; rect: DOMRect } => {
    // Measured from the left edge: where the last tooltip was, the window's right edge could squeeze this one.
    tip.style.left = "0px";

    const rect = target.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const viewW = ownerDoc.documentElement.clientWidth || window.innerWidth;
    const viewH = ownerDoc.documentElement.clientHeight || window.innerHeight;

    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    left = Math.max(EDGE_PX, Math.min(viewW - tipRect.width - EDGE_PX, left));

    let top = rect.bottom + GAP_PX;
    let side: "below" | "above" = "below";
    if (top + tipRect.height + EDGE_PX > viewH) {
      top = Math.max(EDGE_PX, rect.top - tipRect.height - GAP_PX);
      side = "above";
    }

    tip.dataset.side = side;
    const pointsAt = rect.left + rect.width / 2 - left;
    const arrowX = Math.max(ARROW_INSET_PX, Math.min(tipRect.width - ARROW_INSET_PX, pointsAt));
    tip.style.setProperty("--fui-tooltip-arrow-x", `${arrowX}px`);
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
    return { left, top, rect };
  };

  const syncTargetAttributes = (target: HTMLElement, text: string) => {
    if (target.hasAttribute("data-tooltip-imagery")) {
      tip.dataset.imagery = "true";
    } else {
      delete tip.dataset.imagery;
    }
    fillTooltip(tip, target, text);
  };

  const show = (target: HTMLElement, isWarm = false) => {
    const text = readTooltipText(target);
    if (!text) return;
    const prevTarget = lastTarget;
    const prevRect = lastTargetRect;
    const prevPos = lastPos;
    const wasVisible = tip.dataset.visible === "true";

    currentTarget = target;
    syncTargetAttributes(target, text);
    tip.dataset.visible = "true";
    const { left, top, rect } = positionTooltip(target);

    const reduced = isReducedMotionActive(target);
    const canGlide =
      !reduced &&
      (wasVisible || isWarm) &&
      prevTarget !== null &&
      prevTarget !== target &&
      prevPos !== null &&
      prevRect !== null &&
      (sharesSiblingContainer(prevTarget, target) ||
        centerDistance(prevRect, rect) <= GLIDE_MAX_DISTANCE_PX);

    if (canGlide && prevPos) {
      const dx = prevPos.left - left;
      const dy = prevPos.top - top;
      delete tip.dataset.pop;
      tip.dataset.glide = "false";
      tip.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      void tip.offsetWidth;
      tip.dataset.glide = "true";
      tip.style.transform = "translate3d(0, 0, 0)";
    } else {
      delete tip.dataset.glide;
      tip.style.removeProperty("transform");
      if (!reduced) {
        delete tip.dataset.pop;
        void tip.offsetWidth;
        tip.dataset.pop = "true";
      } else {
        delete tip.dataset.pop;
      }
    }

    lastTarget = target;
    lastTargetRect = rect;
    lastPos = { left, top };

    disconnectObserver();
    if (typeof MutationObserver !== "undefined") {
      targetObserver = new MutationObserver(() => {
        if (!currentTarget || tip.dataset.visible !== "true") return;
        const nextText = readTooltipText(currentTarget);
        if (!nextText) {
          hide();
          return;
        }
        syncTargetAttributes(currentTarget, nextText);
        const updated = positionTooltip(currentTarget);
        lastTargetRect = updated.rect;
        lastPos = { left: updated.left, top: updated.top };
      });
      targetObserver.observe(target, {
        attributes: true,
        attributeFilter: TOOLTIP_OBSERVED_ATTRIBUTES,
      });
    }
  };

  const scheduleShow = (target: HTMLElement, immediate: boolean) => {
    clearTimer();
    const warm = Date.now() - lastClosedAt < WARM_WINDOW_MS;
    // A learned button unfolds its label first: until then the label only looks cut.
    const isUnfolding = target.closest(".fui-learned-btn") !== null;
    if ((immediate || warm) && !isUnfolding) {
      show(target, warm);
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      show(target, false);
    }, SHOW_DELAY_MS);
  };

  const onMouseOver = (event: Event) => {
    // A tap already did what the button is for, and a finger can't rest on it to read.
    if (Date.now() - lastTouchAt < AFTER_TOUCH_MS) return;
    const el = findTooltipTarget(event.target);
    if (!el) {
      hide();
      return;
    }
    if (!isScoped && el.closest("[data-fui-tooltip-root]")) {
      hide();
      return;
    }
    if (ownerDoc.body?.dataset.fuiDragging === "true" || el.closest("[data-fui-dragging='true']")) {
      hide();
      return;
    }
    if (el === currentTarget && tip.dataset.visible === "true") return;
    scheduleShow(el, false);
  };

  const onFocusIn = (event: Event) => {
    const el = findTooltipTarget(event.target);
    if (!el) return;
    if (!isScoped && el.closest("[data-fui-tooltip-root]")) return;
    if (ownerDoc.body?.dataset.fuiDragging === "true" || el.closest("[data-fui-dragging='true']")) return;
    let keyboardFocused = true;
    try {
      keyboardFocused = (event.target as Element).matches(":focus-visible");
    } catch {
      keyboardFocused = true;
    }
    if (keyboardFocused) scheduleShow(el, true);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") hide();
  };

  // Watched on the window, so a tap that opens something with a tooltip under the finger counts too.
  const onTouch = (event: PointerEvent) => {
    if (event.pointerType === "touch") lastTouchAt = Date.now();
  };

  root.addEventListener("mouseover", onMouseOver);
  root.addEventListener("mouseout", hide);
  root.addEventListener("focusin", onFocusIn);
  root.addEventListener("focusout", hide);
  root.addEventListener("pointerdown", hide);
  ownerDoc.addEventListener("keydown", onKeyDown);
  for (const type of TOUCH_EVENTS) window.addEventListener(type, onTouch, true);
  window.addEventListener("scroll", hide, { passive: true, capture: true });

  return () => {
    hide();
    if (isScoped && root instanceof HTMLElement) {
      root.removeAttribute("data-fui-tooltip-root");
    }
    root.removeEventListener("mouseover", onMouseOver);
    root.removeEventListener("mouseout", hide);
    root.removeEventListener("focusin", onFocusIn);
    root.removeEventListener("focusout", hide);
    root.removeEventListener("pointerdown", hide);
    ownerDoc.removeEventListener("keydown", onKeyDown);
    for (const type of TOUCH_EVENTS) window.removeEventListener(type, onTouch, true);
    window.removeEventListener("scroll", hide, true);
    tip.remove();
  };
}
