import { ICONS } from "../core/icons.js";
import {
  isCompactToast,
  measureCompactOverflow,
  resolveToastBaseWash,
  resolveToastHeaderLabel,
  type NotificationAppIdentity,
  type NotificationCardStyle,
  type NotificationChip,
  type NotificationTarget,
  type NotificationTone,
} from "../core/notifications.js";

const TONE_ICONS: Record<NotificationTone, string> = {
  info: ICONS.info,
  success: ICONS.checkCircle,
  warning: ICONS.warning,
  error: ICONS.xCircle,
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgSpan(svg: string, className?: string): HTMLSpanElement {
  const span = el("span", className);
  span.setAttribute("aria-hidden", "true");
  span.style.display = "inline-flex";
  span.innerHTML = svg;
  return span;
}

export interface VanillaToastButton {
  label: string;
  variant?: "secondary" | "danger";
  busy?: boolean;
  onClick: () => void;
}

export interface VanillaToastCardOptions {
  variant: "in-app" | "desktop";
  tone: NotificationTone;
  title: string;
  message?: string;
  detail?: string;
  cardStyle?: NotificationCardStyle;
  badge?: string;
  chips?: readonly NotificationChip[];
  count: number;
  revision: number;
  app?: NotificationAppIdentity;
  target?: NotificationTarget;
  headerLabel?: string;
  sticky: boolean;
  /** Remaining countdown fraction, or null without a countdown. */
  countdownRatio: number | null;
  timeLabel: string;
  /** Shown in this order, the main one last. */
  buttons?: readonly VanillaToastButton[];
  /** Whether the last button is the main one, colored on a warning or an error. */
  hasMainButton?: boolean;
  onOpen: () => void;
  onDismiss: () => void;
}

export interface VanillaToastCard {
  element: HTMLDivElement;
  setTime: (label: string) => void;
  setCountdownRatio: (ratio: number) => void;
  removeCountdown: () => void;
}

/** One notification card without React, the same as `ToastCard`. */
export function createToastCard(options: VanillaToastCardOptions): VanillaToastCard {
  let timeLabel = options.timeLabel;
  let ratio = options.countdownRatio;
  let sweep: HTMLDivElement | null = null;
  let timeEl: HTMLSpanElement | null = null;
  let neededWidth = 0;

  const card = el("div", "fui-toast-card fui-remove-host");
  const baseWash = resolveToastBaseWash(options.tone, options.sticky);
  card.dataset.tone = options.tone;
  if (baseWash) card.dataset.baseWash = baseWash;
  if (options.cardStyle === "milestone") card.dataset.cardStyle = "milestone";
  card.dataset.variant = options.variant;
  card.setAttribute("role", options.tone === "error" ? "alert" : "status");
  card.addEventListener("click", options.onOpen);
  card.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
    options.onDismiss();
  });
  card.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    options.onDismiss();
  });

  const buildLeadIcon = () => {
    if (options.variant !== "desktop" || !options.app?.iconSvg) {
      return svgSpan(TONE_ICONS[options.tone], "fui-toast-head-icon");
    }
    const appIcon = svgSpan(options.app.iconSvg, "fui-toast-mini-app");
    appIcon.dataset.tooltip = options.app.name;
    return appIcon;
  };

  const buildClose = () => {
    const button = el("button", "fui-remove fui-toast-close");
    button.type = "button";
    button.setAttribute("aria-label", "Dismiss");
    button.dataset.tooltip = "Dismiss";
    button.appendChild(svgSpan(ICONS.close));
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      options.onDismiss();
    });
    return button;
  };

  const buildSweep = () => {
    if (ratio === null) return [];
    sweep = el("div", "fui-toast-sweep");
    sweep.setAttribute("aria-hidden", "true");
    sweep.style.setProperty("--fui-toast-ratio", ratio.toFixed(4));
    return [sweep];
  };

  const buildCount = () => {
    if (options.count <= 1) return [];
    const bump = options.revision > 0 ? " fui-toast-count-bump" : "";
    return [el("span", `fui-toast-count${bump}`, `×${options.count}`)];
  };

  const buildButtons = () => {
    const buttons = options.buttons ?? [];
    if (buttons.length === 0) return [];
    const row = el("div", "fui-toast-action-row");
    const isAnyBusy = buttons.some((button) => button.busy);
    buttons.forEach((button, index) => {
      const isMain = options.hasMainButton === true && index === buttons.length - 1;
      const isTinted = isMain && (options.tone === "warning" || options.tone === "error");
      const look =
        button.variant === "danger"
          ? " fui-toast-action-btn--danger"
          : isTinted
            ? " fui-toast-action-btn--tinted"
            : "";
      const node = el("button", `fui-toast-action-btn${look}`);
      node.type = "button";
      node.disabled = isAnyBusy;
      if (button.busy) node.appendChild(svgSpan(ICONS.loader, "fui-spin"));
      else if (button.label === "Undo") node.appendChild(svgSpan(ICONS.undo));
      node.appendChild(el("span", "fui-truncate", button.label));
      node.addEventListener("click", (event) => {
        event.stopPropagation();
        button.onClick();
      });
      row.appendChild(node);
    });
    return [row];
  };

  const buildChips = (chips: readonly NotificationChip[]) => {
    const row = el("div", "fui-toast-chips");
    for (const chip of chips) {
      const chipEl = el("span", "fui-toast-chip");
      if (chip.tone && chip.tone !== "neutral") chipEl.dataset.chipTone = chip.tone;
      chipEl.append(
        el("span", "fui-toast-chip-value", String(chip.value)),
        el("span", undefined, chip.label),
      );
      row.appendChild(chipEl);
    }
    return row;
  };

  const drawCompact = () => {
    card.dataset.layout = "compact";
    timeEl = null;
    const line = el("div", "fui-toast-line");
    line.appendChild(el("span", "fui-toast-card-title", options.title));
    if (options.message) line.appendChild(el("span", "fui-toast-message", options.message));
    card.replaceChildren(
      ...buildSweep(),
      buildLeadIcon(),
      line,
      ...buildCount(),
      ...buildButtons(),
      buildClose(),
    );
  };

  const drawFull = () => {
    delete card.dataset.layout;
    const head = el("div", "fui-toast-head");
    timeEl = el("span", "fui-toast-time", timeLabel);
    head.append(
      buildLeadIcon(),
      el("span", "fui-toast-dest", resolveToastHeaderLabel(options)),
      timeEl,
      buildClose(),
    );

    const text = el("div", "fui-toast-text");
    const titleRow = el("div", "fui-toast-title-row");
    titleRow.appendChild(el("div", "fui-toast-card-title", options.title));
    if (options.badge) titleRow.appendChild(el("span", "fui-toast-badge", options.badge));
    titleRow.append(...buildCount());
    text.appendChild(titleRow);
    if (options.message) text.appendChild(el("div", "fui-toast-message", options.message));
    if (options.detail) text.appendChild(el("div", "fui-toast-detail", options.detail));
    if (options.chips?.length) text.appendChild(buildChips(options.chips));

    const inner = el("div", "fui-toast-body-inner");
    inner.append(text, ...buildButtons());
    const body = el("div", "fui-toast-body");
    body.append(...buildSweep(), inner);
    card.replaceChildren(head, body);
  };

  if (isCompactToast({ ...options, buttonCount: options.buttons?.length ?? 0 })) {
    drawCompact();
    if (typeof ResizeObserver !== "undefined") {
      let wasShown = false;
      const observer = new ResizeObserver(() => {
        if (!card.isConnected) {
          if (wasShown) observer.disconnect();
          return;
        }
        wasShown = true;
        if (neededWidth > 0) {
          if (card.offsetWidth < neededWidth) return;
          neededWidth = 0;
          drawCompact();
          return;
        }
        const overflow = measureCompactOverflow(card);
        if (overflow === 0) return;
        neededWidth = card.offsetWidth + overflow;
        drawFull();
      });
      observer.observe(card);
    }
  } else {
    drawFull();
  }

  return {
    element: card,
    setTime(label) {
      timeLabel = label;
      if (timeEl) timeEl.textContent = label;
    },
    setCountdownRatio(next) {
      if (ratio === null) return;
      ratio = next;
      sweep?.style.setProperty("--fui-toast-ratio", next.toFixed(4));
    },
    removeCountdown() {
      ratio = null;
      sweep?.remove();
      sweep = null;
    },
  };
}

/** Says how many older notifications wait for room. */
export function createToastWaitingCount(count: number): HTMLDivElement {
  const node = el("div", "fui-toast-earlier", `${count} Earlier`);
  node.dataset.tooltip = "They come back when there is room";
  return node;
}
