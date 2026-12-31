import { acquireModalLayer, acquireModalRecede, type ModalLayer } from "../core/modal.js";
import { getStreamWordDelay, isReducedMotion, SKELETON_EXIT_MS } from "../core/motion.js";

export interface VanillaActiveRunStatusOptions {
  label: string;
  variant?: "inline" | "pill";
  active?: boolean;
  className?: string;
}

export interface VanillaActiveRunStatusHandle {
  el: HTMLSpanElement;
  update(next: Partial<VanillaActiveRunStatusOptions>): void;
  destroy(): void;
}

export function createActiveRunStatus(
  initial: VanillaActiveRunStatusOptions,
): VanillaActiveRunStatusHandle {
  const opts: VanillaActiveRunStatusOptions = { variant: "inline", active: true, ...initial };
  const el = document.createElement("span");
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");

  const spinner = document.createElement("span");
  spinner.className = "fui-spin-sm";
  spinner.setAttribute("aria-hidden", "true");

  const text = document.createElement("span");

  function render(): void {
    const variant = opts.variant ?? "inline";
    const active = opts.active !== false;
    el.className = [
      "fui-active-run",
      variant === "pill" ? "fui-active-run--pill" : "",
      opts.className ?? "",
    ]
      .filter(Boolean)
      .join(" ");
    el.dataset.active = active ? "true" : "false";
    el.dataset.variant = variant;
    text.className = active ? "fui-shimmer-text fui-truncate" : "fui-active-run-label fui-truncate";
    text.textContent = opts.label;
    el.replaceChildren(...(active ? [spinner, text] : [text]));
  }

  render();

  return {
    el,
    update(next) {
      Object.assign(opts, next);
      render();
    },
    destroy() {
      el.remove();
    },
  };
}

export interface VanillaStreamingTextOptions {
  text: string;
  className?: string;
}

export interface VanillaStreamingTextHandle {
  el: HTMLSpanElement;
  setText(nextText: string): void;
  destroy(): void;
}

export function createStreamingText(
  opts: VanillaStreamingTextOptions,
): VanillaStreamingTextHandle {
  const el = document.createElement("span");
  el.className = opts.className ? `fui-stream-text ${opts.className}` : "fui-stream-text";

  let prevNodes: Node[] = [];
  let prevLen = 0;

  function apply(text: string, animateNew: boolean): void {
    const parts = text.split(/(\n|[ \t]+)/).filter(Boolean);
    if (parts.length < prevLen) {
      prevNodes = [];
      prevLen = 0;
    }

    const wordCount = parts.slice(prevLen).filter((part) => part.trim()).length;
    let wordIndex = 0;
    const nextNodes: Node[] = [];
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i]!;
      if (i < prevLen && prevNodes[i]) {
        nextNodes.push(prevNodes[i]!);
        continue;
      }
      if (part === "\n") {
        nextNodes.push(document.createElement("br"));
      } else if (/^[ \t]+$/.test(part)) {
        nextNodes.push(document.createTextNode(part));
      } else {
        const span = document.createElement("span");
        span.className = animateNew
          ? "fui-stream-word fui-stream-word--enter"
          : "fui-stream-word";
        const delay = animateNew ? getStreamWordDelay(wordIndex, wordCount) : 0;
        if (delay > 0) span.style.animationDelay = `${delay}ms`;
        wordIndex += 1;
        span.textContent = part;
        nextNodes.push(span);
      }
    }

    el.replaceChildren(...nextNodes);
    prevNodes = nextNodes;
    prevLen = nextNodes.length;
  }

  apply(opts.text, false);

  return {
    el,
    setText(nextText: string) {
      apply(nextText, true);
    },
    destroy() {
      prevNodes = [];
      el.remove();
    },
  };
}

export interface VanillaSkeletonOptions {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
  className?: string;
}

export function createSkeleton(opts: VanillaSkeletonOptions = {}): HTMLDivElement {
  const el = document.createElement("div");
  el.className = opts.className ? `fui-skeleton ${opts.className}` : "fui-skeleton";
  el.setAttribute("aria-hidden", "true");
  if (opts.width !== undefined) {
    el.style.width = typeof opts.width === "number" ? `${opts.width}px` : opts.width;
  }
  if (opts.height !== undefined) {
    el.style.height = typeof opts.height === "number" ? `${opts.height}px` : opts.height;
  }
  if (opts.radius !== undefined) {
    el.style.borderRadius = typeof opts.radius === "number" ? `${opts.radius}px` : opts.radius;
  }
  return el;
}

export interface VanillaSkeletonRevealOptions {
  loading: boolean;
  skeleton: Node;
  content: Node;
  className?: string;
}

export interface VanillaSkeletonRevealHandle {
  el: HTMLDivElement;
  setLoading(loading: boolean): void;
  destroy(): void;
}

export function createSkeletonReveal(
  opts: VanillaSkeletonRevealOptions,
): VanillaSkeletonRevealHandle {
  const el = document.createElement("div");
  el.className = opts.className
    ? `fui-skeleton-reveal ${opts.className}`
    : "fui-skeleton-reveal";

  const contentWrap = document.createElement("div");
  contentWrap.className = "fui-skeleton-content";
  contentWrap.appendChild(opts.content);

  const blocks = document.createElement("div");
  blocks.className = "fui-skeleton-blocks";
  blocks.appendChild(opts.skeleton);
  let leaveTimer: ReturnType<typeof setTimeout> | null = null;

  let wasLoading = opts.loading;

  function render(loading: boolean, isInitial = false): void {
    el.dataset.loading = loading ? "true" : "false";
    if (leaveTimer !== null) clearTimeout(leaveTimer);
    leaveTimer = null;
    delete blocks.dataset.leaving;
    blocks.removeAttribute("aria-hidden");
    if (loading) {
      el.setAttribute("aria-busy", "true");
      el.replaceChildren(blocks);
    } else {
      el.removeAttribute("aria-busy");
      const shouldReveal = !isInitial && wasLoading;
      contentWrap.className = shouldReveal
        ? "fui-skeleton-content fui-skeleton-content--reveal"
        : "fui-skeleton-content";
      el.replaceChildren(contentWrap);
      if (shouldReveal && !isReducedMotion(el)) {
        blocks.dataset.leaving = "true";
        blocks.setAttribute("aria-hidden", "true");
        el.prepend(blocks);
        leaveTimer = setTimeout(() => blocks.remove(), SKELETON_EXIT_MS);
      }
    }
    wasLoading = loading;
  }

  render(opts.loading, true);

  return {
    el,
    setLoading(loading: boolean) {
      render(loading);
    },
    destroy() {
      if (leaveTimer !== null) clearTimeout(leaveTimer);
      el.remove();
    },
  };
}

export interface VanillaLightboxOptions {
  ariaLabel?: string;
  content: Node;
  portalTarget?: HTMLElement | null;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  onClose?: () => void;
  className?: string;
}

export interface VanillaLightboxHandle {
  open(): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

export function createLightbox(opts: VanillaLightboxOptions): VanillaLightboxHandle {
  let scrim: HTMLDivElement | null = null;
  let opener: HTMLElement | null = null;
  let releaseRecede: (() => void) | null = null;
  let layer: ModalLayer | null = null;

  const onKeyDown = (event: KeyboardEvent) => {
    if (opts.closeOnEscape !== false && event.key === "Escape" && layer?.isTop() && !event.defaultPrevented) {
      event.preventDefault();
      close();
    }
  };

  function close(): void {
    if (!scrim) return;
    document.removeEventListener("keydown", onKeyDown);
    scrim.remove();
    scrim = null;
    releaseRecede?.();
    releaseRecede = null;
    layer?.release();
    layer = null;
    opener?.focus?.();
    opener = null;
    opts.onClose?.();
  }

  function open(): void {
    if (scrim || typeof document === "undefined") return;
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    scrim = document.createElement("div");
    scrim.className = "fui-lightbox-scrim";
    scrim.addEventListener("mousedown", (event) => {
      if (opts.closeOnBackdrop !== false && event.target === scrim) {
        close();
      }
    });

    const surface = document.createElement("div");
    surface.setAttribute("role", "dialog");
    surface.setAttribute("aria-modal", "true");
    surface.setAttribute("aria-label", opts.ariaLabel ?? "Media Preview");
    surface.tabIndex = -1;
    surface.className = opts.className
      ? `fui-lightbox-surface ${opts.className}`
      : "fui-lightbox-surface";
    surface.appendChild(opts.content);
    scrim.appendChild(surface);

    (opts.portalTarget ?? document.body).appendChild(scrim);
    releaseRecede = acquireModalRecede();
    layer = acquireModalLayer();
    document.addEventListener("keydown", onKeyDown);
    surface.focus();
  }

  return {
    open,
    close,
    isOpen: () => scrim !== null,
    destroy: () => {
      if (scrim) {
        document.removeEventListener("keydown", onKeyDown);
        scrim.remove();
        scrim = null;
        releaseRecede?.();
        releaseRecede = null;
        layer?.release();
        layer = null;
        opener = null;
      }
    },
  };
}
