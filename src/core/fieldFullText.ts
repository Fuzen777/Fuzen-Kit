import { isReducedMotionActive } from "./primitives.js";
import { MOTION_MS } from "./motionMs.js";

const HOVER_WAIT_MS = 500;
const EXIT_MS = MOTION_MS.exit;
const EDGE_PX = 8;
/** Fields that hold one line of plain text. A password never shows, and dates and numbers are never cut. */
const TEXT_TYPES = new Set(["text", "search", "url", "email", "tel"]);

export interface FieldFullTextHandle {
  /** Call after the text changed without the user typing. */
  refresh: () => void;
  destroy: () => void;
}

function measurePlaceholder(input: HTMLInputElement): number {
  const probe = input.ownerDocument.createElement("span");
  const { font, letterSpacing } = getComputedStyle(input);
  Object.assign(probe.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre", font, letterSpacing });
  probe.textContent = input.placeholder;
  input.ownerDocument.body.appendChild(probe);
  const { width } = probe.getBoundingClientRect();
  probe.remove();
  return width;
}

/** The text a field shows, when some of it doesn't fit. */
function readCutText(input: HTMLInputElement): string {
  if (!TEXT_TYPES.has(input.type) || input.clientWidth === 0) return "";
  if (input.value) return input.scrollWidth > input.clientWidth ? input.value : "";
  return input.placeholder && measurePlaceholder(input) > input.clientWidth + 0.5 ? input.placeholder : "";
}

/**
 * Lets a one-line field show all its text on hover: a copy of the field unfolds over what is around it, so nothing
 * moves. Marks the field `data-cut` while its text doesn't fit, which fades its end. `getHint` is the field's own
 * hover text, shown under the full one because the two would overlap.
 */
export function attachFieldFullText(
  wrap: HTMLElement,
  input: HTMLInputElement,
  { getHint, onCutChange }: { getHint?: () => string | undefined; onCutChange?: (cut: boolean) => void } = {},
): FieldFullTextHandle {
  const doc = wrap.ownerDocument;
  let panel: HTMLDivElement | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let wasCut = false;

  const refresh = () => {
    const cut = readCutText(input) !== "";
    if (cut) wrap.dataset.cut = "true";
    else delete wrap.dataset.cut;
    if (cut === wasCut) return;
    wasCut = cut;
    onCutChange?.(cut);
  };

  const hide = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (!panel) return;
    const leaving = panel;
    panel = null;
    window.removeEventListener("scroll", hide, true);
    window.removeEventListener("resize", hide);
    doc.removeEventListener("keydown", hide, true);
    if (isReducedMotionActive(wrap)) {
      leaving.remove();
      return;
    }
    leaving.dataset.closing = "true";
    setTimeout(() => leaving.remove(), EXIT_MS);
  };

  const show = () => {
    timer = null;
    const text = readCutText(input);
    if (!text || !wrap.isConnected || doc.activeElement === input) return;
    const field = wrap.getBoundingClientRect();
    panel = doc.createElement("div");
    panel.className = "fui-input-full";
    panel.setAttribute("aria-hidden", "true");
    for (const name of ["size", "invalid"] as const) {
      if (wrap.dataset[name]) panel.dataset[name] = wrap.dataset[name];
    }
    if (!input.value) panel.dataset.empty = "true";
    if (isReducedMotionActive(wrap)) panel.dataset.fuiReducedMotion = "true";
    const leading = wrap.querySelector(":scope > .fui-input-slot--leading");
    if (leading) panel.appendChild(leading.cloneNode(true));
    const textEl = doc.createElement("div");
    textEl.className = "fui-input-full-text";
    textEl.textContent = text;
    const hint = getHint?.();
    if (hint && hint !== text) {
      const hintEl = doc.createElement("div");
      hintEl.className = "fui-input-full-hint";
      hintEl.textContent = hint;
      textEl.appendChild(hintEl);
    }
    panel.appendChild(textEl);
    Object.assign(panel.style, { left: `${field.left}px`, width: `${field.width}px`, minHeight: `${field.height}px` });
    doc.body.appendChild(panel);

    const { offsetHeight: height } = panel;
    const goesUp = field.top + height + EDGE_PX > window.innerHeight && field.bottom - height >= EDGE_PX;
    panel.dataset.side = goesUp ? "above" : "below";
    panel.style.top = `${goesUp ? field.bottom - height : field.top}px`;
    // Read once so the closed look is drawn first, and the opening one animates from it.
    void panel.offsetWidth;
    panel.dataset.open = "true";
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    doc.addEventListener("keydown", hide, true);
  };

  const onPointerOver = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    // The clear button and what an app puts beside the text stay reachable.
    if (event.target !== input && event.target !== wrap) {
      hide();
      return;
    }
    if (panel || timer !== null) return;
    refresh();
    if (wasCut) timer = setTimeout(show, HOVER_WAIT_MS);
  };
  const onInput = () => {
    hide();
    refresh();
  };

  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(refresh);
  observer?.observe(input);
  wrap.addEventListener("pointerover", onPointerOver);
  wrap.addEventListener("pointerleave", hide);
  wrap.addEventListener("pointerdown", hide);
  input.addEventListener("focus", hide);
  input.addEventListener("input", onInput);
  refresh();

  return {
    refresh,
    destroy() {
      hide();
      observer?.disconnect();
      wrap.removeEventListener("pointerover", onPointerOver);
      wrap.removeEventListener("pointerleave", hide);
      wrap.removeEventListener("pointerdown", hide);
      input.removeEventListener("focus", hide);
      input.removeEventListener("input", onInput);
    },
  };
}
