/**
 * Pure zero-dependency notification store, types, burst coalescing, hover pause,
 * async action state machine, history ring buffer, and opt-in Web Audio chime.
 */
import { MOTION_MARGIN_MS, MOTION_MS } from "./motionMs.js";

export type NotificationTone = "info" | "success" | "warning" | "error";

/**
 * `"compact"` is one line for quick feedback. It only applies to a short info or success with at
 * most one button and no detail, badge or chips: anything else, or a text too long for the line,
 * shows as a full card.
 */
export type NotificationCardStyle = "default" | "milestone" | "compact";

export type NotificationChipTone = "neutral" | "info" | "success" | "warning" | "error";

export interface NotificationChip {
  label: string;
  value: string | number;
  tone?: NotificationChipTone;
}

export type NotificationSoundPreset = "default" | "completion" | "none";

export type NotificationSource = "in-app" | "desktop" | "dnd";

export type NotificationCorner = "br" | "tr" | "bl" | "tl";

export type DesktopNotificationMode = "custom" | "native" | "off";

export type NotificationHistoryFilter = "all" | "unread" | "issues" | "missed";

export type NotificationDensity = "compact" | "comfortable";

export type NotificationCoalesceScope = "key" | "key-and-title";

export interface NotificationActionError {
  title: string;
  message?: string;
  detail?: string;
  retryLabel?: string;
}

export interface NotificationAction {
  label: string;
  variant?: "secondary" | "danger";
  /** Return a Promise to show an inline busy spinner and pause timers until settled. */
  onClick: () => void | Promise<void>;
  /** Optional error mapper when an async action rejects; morphs the card into a sticky Error toast. */
  describeError?: (error: unknown) => NotificationActionError;
}

export interface NotificationAppIdentity {
  id: string;
  name: string;
  shortName?: string;
  iconSvg?: string;
}

export interface NotificationTarget {
  id: string;
  label: string;
}

export interface NotificationInput {
  tone: NotificationTone;
  title: string;
  message?: string;
  /** Optional muted secondary line (error cause, skipped summary, path, etc.). */
  detail?: string;
  /** Visual card variant (`"milestone"` adds tonal wash/border, `"compact"` is one line for quick feedback). */
  cardStyle?: NotificationCardStyle;
  /** Optional compact status pill tag shown beside the title (e.g. `"Cycle Done"`). */
  badge?: string;
  /** Optional inline tabular-nums summary chips (e.g. Done / Review / Deferred / Left). */
  chips?: readonly NotificationChip[];
  /** Optional per-notification sound preset override (`"completion"`, `"default"`, or `"none"`). */
  sound?: NotificationSoundPreset;
  /** Logical category key for 1 s burst coalescing. */
  coalesceKey?: string;
  /** Whether coalescing matches `coalesceKey` alone or `coalesceKey` + `title`. Defaults to `"key"`. */
  coalesceScope?: NotificationCoalesceScope;
  /** Coalesced count increment (defaults to 1). */
  count?: number;
  coalescedCopy?: (count: number) => { title: string; message?: string; detail?: string };
  /** Auto-dismiss delay in ms. Defaults to 5000 (9000 with action); null = sticky until dismissed. */
  ttlMs?: number | null;
  /** The main button. */
  action?: NotificationAction;
  /** Other buttons, shown before the main one. */
  secondaryActions?: readonly NotificationAction[];
  /** Optional override for the framed header destination label (falls back to `target.label` or tone name). */
  headerLabel?: string;
  /** Desktop-only metadata for click-to-focus routing and Framed Header app icon identity. */
  app?: NotificationAppIdentity;
  target?: NotificationTarget;
  /** Whether to append this notification into the History buffer. Defaults to `true`. */
  recordHistory?: boolean;
}

export interface NotificationRecord {
  id: number;
  tone: NotificationTone;
  title: string;
  message?: string;
  detail?: string;
  cardStyle?: NotificationCardStyle;
  badge?: string;
  chips?: readonly NotificationChip[];
  sound?: NotificationSoundPreset;
  coalesceKey?: string;
  coalesceScope: NotificationCoalesceScope;
  count: number;
  revision: number;
  coalescedCopy?: (count: number) => { title: string; message?: string; detail?: string };
  ttlMs: number | null;
  remainingMs: number | null;
  startedAt: number | null;
  action?: NotificationAction;
  secondaryActions?: readonly NotificationAction[];
  actionBusy: boolean;
  /** Which of `secondaryActions` is running, or null for the main one. */
  busySecondaryIndex: number | null;
  /** Kept out of sight, with its timer stopped, until the window has room for it. */
  waiting: boolean;
  headerLabel?: string;
  app?: NotificationAppIdentity;
  target?: NotificationTarget;
  leaving: boolean;
  read: boolean;
  source: NotificationSource;
  createdAt: number;
  updatedAt: number;
}

export interface NotificationHistoryEntry {
  id: number;
  tone: NotificationTone;
  title: string;
  message?: string;
  detail?: string;
  cardStyle?: NotificationCardStyle;
  badge?: string;
  chips?: readonly NotificationChip[];
  count: number;
  read: boolean;
  source: NotificationSource;
  app?: NotificationAppIdentity;
  target?: NotificationTarget;
  createdAt: number;
  updatedAt: number;
}

export interface NotificationSnapshot {
  toasts: readonly NotificationRecord[];
  history: readonly NotificationHistoryEntry[];
  paused: boolean;
  unreadCount: number;
}

export interface NotificationStoreOptions {
  /** How many show at once. The older ones wait behind a count. */
  maxVisible?: number;
  maxHistory?: number;
  coalesceWindowMs?: number;
  exitMs?: number;
  /** Minimum remaining ms granted when resuming after hover/focus pause (clamped to `ttlMs`). */
  resumeFloorMs?: number;
  sound?: boolean;
  reducedMotion?: boolean;
  keepHistory?: boolean;
  now?: () => number;
  setTimeoutFn?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeoutFn?: (handle: ReturnType<typeof setTimeout>) => void;
  playSoundFn?: (tone: NotificationTone) => void;
  playCompletionSoundFn?: () => void;
}

export const DEFAULT_TOAST_TTL_MS = 5000;
export const DEFAULT_ACTION_TOAST_TTL_MS = 9000;
export const DEFAULT_COALESCE_WINDOW_MS = 1000;
export const DEFAULT_HOVER_RESUME_FLOOR_MS = 1500;
export const DEFAULT_MAX_VISIBLE_TOASTS = 5;
/** How many are kept, with those waiting. The oldest beyond it only stay in the history. As in the Rust plugin. */
export const MAX_KEPT_TOASTS = 20;
export const DEFAULT_MAX_HISTORY = 50;
export const TOAST_CLEAR_HOLD_MS = MOTION_MS.toast / 2;
export const TOAST_SPACER_COLLAPSE_MS = MOTION_MS.move;
export const TOAST_FLY_EXIT_MS = MOTION_MS.toast;
/** With more room than the others: a card is measured before it starts to leave. */
export const TOAST_EXIT_MS = TOAST_CLEAR_HOLD_MS + TOAST_SPACER_COLLAPSE_MS + 3 * MOTION_MARGIN_MS;
export const NOTIF_ROW_EXIT_MS = MOTION_MS.move;
export const NOTIF_DRAWER_EXIT_MS = MOTION_MS.exit + MOTION_MARGIN_MS;

export interface NotificationFlyoutPosition {
  rightPx: number;
  topPx: number;
  maxHeightPx: number;
  caretRightPx: number | null;
  hasAnchor: boolean;
}

export interface ComputeNotificationFlyoutOptions {
  viewportWidth: number;
  viewportHeight: number;
  titleBarHeightPx: number;
  flyoutWidth: number;
  anchorRect: { left: number; right: number; bottom: number; width: number } | null;
  edgeMargin?: number;
  gapPx?: number;
}

/**
 * Computes viewport-clamped Bell-anchored flyout coordinates strictly below the title bar,
 * keeping right-cluster title-bar bells flush to the window margin while shifting smoothly
 * for center/left-mounted bells and reporting caret offset from the flyout's right edge.
 */
export function computeNotificationFlyoutPosition(
  options: ComputeNotificationFlyoutOptions,
): NotificationFlyoutPosition {
  const edgeMargin = options.edgeMargin ?? 12;
  const gapPx = options.gapPx ?? 8;
  const minTop = Math.max(0, options.titleBarHeightPx) + gapPx;
  const fallbackMaxHeight = Math.max(180, options.viewportHeight - minTop - edgeMargin);
  const anchor = options.anchorRect;

  if (!anchor || anchor.width <= 0 || options.viewportWidth <= 0) {
    return {
      rightPx: edgeMargin,
      topPx: minTop,
      maxHeightPx: fallbackMaxHeight,
      caretRightPx: null,
      hasAnchor: false,
    };
  }

  const effectiveWidth = Math.max(
    1,
    Math.min(options.flyoutWidth, Math.max(1, options.viewportWidth - edgeMargin * 2)),
  );
  const bellCenterX = (anchor.left + anchor.right) / 2;
  const rightAlignedMin = options.viewportWidth - edgeMargin - effectiveWidth + 24;
  const rightAlignedMax = options.viewportWidth - edgeMargin - 16;

  let flyoutLeft: number;
  if (bellCenterX >= rightAlignedMin && bellCenterX <= rightAlignedMax) {
    flyoutLeft = options.viewportWidth - edgeMargin - effectiveWidth;
  } else {
    const desiredLeft = bellCenterX - effectiveWidth / 2;
    const maxLeft = Math.max(edgeMargin, options.viewportWidth - edgeMargin - effectiveWidth);
    flyoutLeft = Math.max(edgeMargin, Math.min(maxLeft, desiredLeft));
  }

  const flyoutRight = flyoutLeft + effectiveWidth;
  const rightPx = Math.max(edgeMargin, Math.round(options.viewportWidth - flyoutRight));
  const rawCaretRight = flyoutRight - bellCenterX;
  const caretRightPx = Math.round(
    Math.max(18, Math.min(Math.max(18, effectiveWidth - 18), rawCaretRight)),
  );

  const belowAnchorTop = Math.max(options.titleBarHeightPx, anchor.bottom) + gapPx;
  const spaceBelowAnchor = options.viewportHeight - belowAnchorTop - edgeMargin;
  const topPx = Math.round(spaceBelowAnchor >= 200 ? belowAnchorTop : minTop);
  const maxHeightPx = Math.round(
    Math.max(180, options.viewportHeight - topPx - edgeMargin),
  );

  return {
    rightPx,
    topPx,
    maxHeightPx,
    caretRightPx,
    hasAnchor: true,
  };
}

/** Splits notification history entries into unread cards above compact read rows. */
export function splitNotificationHistoryByRead(entries: readonly NotificationHistoryEntry[]): {
  unread: NotificationHistoryEntry[];
  read: NotificationHistoryEntry[];
  showReadDivider: boolean;
} {
  const unread: NotificationHistoryEntry[] = [];
  const read: NotificationHistoryEntry[] = [];
  for (const entry of entries) {
    if (entry.read) {
      read.push(entry);
    } else {
      unread.push(entry);
    }
  }
  return {
    unread,
    read,
    showReadDivider: unread.length > 0 && read.length > 0,
  };
}

export interface ToastLeaveGeometry {
  direction: "down" | "up";
  anchor: "bottom" | "top";
  boundsOffsetPx: number;
  boundsHeightPx: number;
  flyerOffsetPx: number;
  cardHeightPx: number;
  slotHeightPx: number;
  travelPx: number;
  hasNeighbor: boolean;
}

export interface MeasureToastLeaveOptions {
  itemId: number;
  orderedIds: readonly number[];
  getSlotElement: (id: number) => HTMLElement | null;
  stackEl: HTMLElement | null;
  viewportEl?: HTMLElement | null;
  anchor?: "bottom" | "top";
}

function getToastCardRect(slotEl: HTMLElement | null): DOMRect | null {
  if (!slotEl) return null;
  const cardEl =
    slotEl.querySelector<HTMLElement>(".fui-toast-slot-card-wrap") ??
    slotEl.querySelector<HTMLElement>(".fui-toast-card");
  return (cardEl ?? slotEl).getBoundingClientRect();
}

/**
 * Measures the exiting toast slot and its single immediate neighbor in the travel direction
 * so `2B` Recede & Vanish Behind clips and dissolves strictly at that neighbor's midpoint
 * (or exits cleanly off the viewport edge when dismissing the edge-most card).
 */
export function measureToastLeaveGeometry(
  options: MeasureToastLeaveOptions,
): ToastLeaveGeometry {
  const anchor = options.anchor ?? "bottom";
  const direction: "down" | "up" = anchor === "top" ? "up" : "down";
  const idx = options.orderedIds.indexOf(options.itemId);
  const neighborId =
    direction === "down"
      ? idx >= 0 && idx + 1 < options.orderedIds.length
        ? options.orderedIds[idx + 1]
        : null
      : idx > 0
        ? options.orderedIds[idx - 1]
        : null;

  const slotEl = options.getSlotElement(options.itemId);
  const cardRect = getToastCardRect(slotEl);
  const slotRect = slotEl?.getBoundingClientRect() ?? null;
  const stackRect = options.stackEl?.getBoundingClientRect() ?? null;

  if (
    !slotEl ||
    !cardRect ||
    !slotRect ||
    !stackRect ||
    cardRect.height <= 0 ||
    slotRect.height <= 0
  ) {
    return {
      direction,
      anchor,
      boundsOffsetPx: 0,
      boundsHeightPx: 260,
      flyerOffsetPx: 32,
      cardHeightPx: 64,
      slotHeightPx: 72,
      travelPx: 96,
      hasNeighbor: neighborId !== null,
    };
  }

  const viewportTop =
    options.viewportEl?.getBoundingClientRect().top ?? 0;
  const viewportBottom =
    options.viewportEl?.getBoundingClientRect().bottom ??
    (typeof window !== "undefined" ? window.innerHeight : stackRect.bottom + 16);
  const viewportHeight = Math.max(120, viewportBottom - viewportTop);

  const slotHeightPx = Math.max(1, Math.round(slotRect.height));
  const cardHeightPx = Math.max(1, Math.round(cardRect.height));
  const neighborRect =
    neighborId !== null ? getToastCardRect(options.getSlotElement(neighborId)) : null;

  if (direction === "up") {
    const cardTopFromStack = Math.max(0, Math.round(cardRect.top - stackRect.top));
    if (neighborRect && neighborRect.height > 0) {
      const prevMidY = neighborRect.top + neighborRect.height * 0.5;
      const boundsOffsetPx = Math.round(prevMidY - stackRect.top);
      const boundsHeightPx = Math.max(
        cardHeightPx + 180,
        Math.round(viewportBottom - prevMidY + 36),
      );
      const flyerOffsetPx = cardTopFromStack - boundsOffsetPx;
      const travelPx = Math.max(64, Math.round(cardRect.bottom - prevMidY + 6));
      return {
        direction,
        anchor,
        boundsOffsetPx,
        boundsHeightPx,
        flyerOffsetPx,
        cardHeightPx,
        slotHeightPx,
        travelPx,
        hasNeighbor: true,
      };
    }

    const boundsOffsetPx = Math.round(viewportTop - stackRect.top);
    const boundsHeightPx = Math.max(cardHeightPx + 120, Math.round(viewportHeight + 24));
    const flyerOffsetPx = cardTopFromStack - boundsOffsetPx;
    const travelPx = Math.max(76, Math.round(cardRect.bottom - viewportTop + 8));
    return {
      direction,
      anchor,
      boundsOffsetPx,
      boundsHeightPx,
      flyerOffsetPx,
      cardHeightPx,
      slotHeightPx,
      travelPx,
      hasNeighbor: false,
    };
  }

  const cardBottomFromStack = Math.max(0, Math.round(stackRect.bottom - cardRect.bottom));
  if (neighborRect && neighborRect.height > 0) {
    const nextMidY = neighborRect.top + neighborRect.height * 0.5;
    const boundsOffsetPx = Math.round(stackRect.bottom - nextMidY);
    const boundsHeightPx = Math.max(
      cardHeightPx + 180,
      Math.round(nextMidY - viewportTop + 36),
    );
    const flyerOffsetPx = cardBottomFromStack - boundsOffsetPx;
    const travelPx = Math.max(64, Math.round(nextMidY - cardRect.top + 6));
    return {
      direction,
      anchor,
      boundsOffsetPx,
      boundsHeightPx,
      flyerOffsetPx,
      cardHeightPx,
      slotHeightPx,
      travelPx,
      hasNeighbor: true,
    };
  }

  const boundsOffsetPx = Math.round(stackRect.bottom - viewportBottom);
  const boundsHeightPx = Math.max(cardHeightPx + 120, Math.round(viewportHeight + 24));
  const flyerOffsetPx = cardBottomFromStack - boundsOffsetPx;
  const travelPx = Math.max(76, Math.round(viewportBottom - cardRect.top + 8));
  return {
    direction,
    anchor,
    boundsOffsetPx,
    boundsHeightPx,
    flyerOffsetPx,
    cardHeightPx,
    slotHeightPx,
    travelPx,
    hasNeighbor: false,
  };
}

let sharedAudioContext: AudioContext | null = null;

function getSharedAudioContext(): AudioContext | null {
  const AudioCtx =
    typeof window !== "undefined"
      ? (window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
      : undefined;
  if (!AudioCtx) return null;
  sharedAudioContext = sharedAudioContext ?? new AudioCtx();
  if (sharedAudioContext.state === "suspended") {
    void sharedAudioContext.resume().catch(() => {});
  }
  return sharedAudioContext;
}

/**
 * Plays a gentle two-note Web Audio sine chime for the given notification tone.
 * Safe no-op in environments without Web Audio support.
 */
export function playNotificationChime(tone: NotificationTone): void {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    const frequencies: Record<NotificationTone, readonly [number, number]> = {
      info: [523.25, 659.25],
      success: [587.33, 880],
      warning: [440, 392],
      error: [329.63, 261.63],
    };
    const [startFreq, endFreq] = frequencies[tone];
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(startFreq, now);
    oscillator.frequency.exponentialRampToValueAtTime(endFreq, now + 0.09);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.055, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.24);
  } catch {
    // Ignore audio errors when autoplay is blocked or AudioContext is unavailable.
  }
}

/**
 * Plays an ascending 3-note triangle-wave bell chime (`C5 -> E5 -> C6`) for
 * work-cycle completion milestones. Safe no-op when Web Audio is unavailable.
 */
export function playCompletionChime(): void {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes: readonly { freq: number; offset: number; decay: number }[] = [
      { freq: 523.25, offset: 0, decay: 0.22 },
      { freq: 659.25, offset: 0.09, decay: 0.22 },
      { freq: 1046.5, offset: 0.18, decay: 0.38 },
    ];
    for (const note of notes) {
      const start = now + note.offset;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = "triangle";
      oscillator.frequency.setValueAtTime(note.freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.075, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.decay);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(start);
      oscillator.stop(start + note.decay + 0.02);
    }
  } catch {
    // Ignore audio errors when autoplay is blocked or AudioContext is unavailable.
  }
}

/**
 * Dispatches notification audio honoring an explicit per-notification preset override.
 */
export function playNotificationSound(
  tone: NotificationTone,
  preset: NotificationSoundPreset | undefined,
  defaultSoundEnabled: boolean,
): void {
  if (preset === "none") return;
  if (preset === "completion") {
    playCompletionChime();
    return;
  }
  if (preset === "default" || defaultSoundEnabled) {
    playNotificationChime(tone);
  }
}

/** Filters notification history entries by the four drawer chips (`All`, `Unread`, `Issues`, `Missed`). */
export function filterNotificationHistory(
  entries: readonly NotificationHistoryEntry[],
  filter: NotificationHistoryFilter,
): NotificationHistoryEntry[] {
  switch (filter) {
    case "unread":
      return entries.filter((entry) => !entry.read);
    case "issues":
      return entries.filter((entry) => entry.tone === "warning" || entry.tone === "error");
    case "missed":
      return entries.filter((entry) => entry.source === "dnd");
    case "all":
    default:
      return [...entries];
  }
}

export type ToastBaseWash = "subtle" | "full";

const TOAST_TONE_LABELS: Record<NotificationTone, string> = {
  info: "Info",
  success: "Success",
  warning: "Warning",
  error: "Error",
};

/**
 * Formats a toast header timestamp as a live relative age (`Just now`, `5s ago`, `2m ago`)
 * or `"Sticky"` when the toast has no auto-dismiss TTL.
 */
export function formatToastRelativeTime(
  createdAt: number,
  now: number,
  isSticky: boolean,
): string {
  if (isSticky) return "Sticky";
  const elapsedSec = Math.max(0, Math.floor((now - createdAt) / 1000));
  if (elapsedSec < 3) return "Just now";
  if (elapsedSec < 60) return `${elapsedSec}s ago`;
  if (elapsedSec < 3600) return `${Math.floor(elapsedSec / 60)}m ago`;
  return `${Math.floor(elapsedSec / 3600)}h ago`;
}

/** Whether a notification that asks for `"compact"` is simple enough to be one line. */
export function isCompactToast(toast: {
  cardStyle?: NotificationCardStyle;
  tone: NotificationTone;
  detail?: unknown;
  badge?: string;
  chips?: readonly NotificationChip[];
  buttonCount: number;
}): boolean {
  return (
    toast.cardStyle === "compact" &&
    (toast.tone === "info" || toast.tone === "success") &&
    !toast.detail &&
    !toast.badge &&
    !toast.chips?.length &&
    toast.buttonCount <= 1
  );
}

/** How many pixels of a compact card's text don't fit on its line. */
export function measureCompactOverflow(card: HTMLElement): number {
  const line = card.querySelector<HTMLElement>(".fui-toast-line");
  return line ? Math.max(0, line.scrollWidth - line.clientWidth) : 0;
}

const TOAST_SLOT_GAP_PX = 8;
/** Room taken by the "2 Earlier" count. */
export const TOAST_WAITING_COUNT_PX = 32;

/**
 * How many of the oldest notifications have to wait, for lack of room or because `maxVisible` already show.
 * `heights` go from the oldest to the newest, and the newest always shows.
 */
export function countWaitingToasts(
  heights: readonly number[],
  room: number,
  maxVisible = DEFAULT_MAX_VISIBLE_TOASTS,
): number {
  const total = heights.reduce((sum, height) => sum + height, 0);
  if (total <= room && heights.length <= maxVisible) return 0;
  let left = room - TOAST_WAITING_COUNT_PX;
  let shown = 0;
  for (const height of [...heights].reverse()) {
    left -= height;
    if (shown === maxVisible || (left < 0 && shown > 0)) break;
    shown += 1;
  }
  return heights.length - shown;
}

/** The part of a slot whose height doesn't change while the slot unfolds. */
export function getToastCardWrap(slot: HTMLElement | null): HTMLElement | null {
  return slot?.querySelector<HTMLElement>(".fui-toast-slot-card-wrap") ?? null;
}

/** IDs of the notifications that have to wait, `orderedIds` going from the oldest to the newest. */
export function measureWaitingToasts(
  orderedIds: readonly number[],
  getSlotElement: (id: number) => HTMLElement | null,
  room: number,
  maxVisible?: number,
): number[] {
  const heights = orderedIds.map((id) => {
    const height = getToastCardWrap(getSlotElement(id))?.offsetHeight ?? 0;
    return height > 0 ? height + TOAST_SLOT_GAP_PX : 0;
  });
  return orderedIds.slice(0, countWaitingToasts(heights, room, maxVisible));
}

/** Room for an app's own stack: from the title bar, or the window's top, down to the stack's bottom. */
export function measureToastStackRoom(stack: HTMLElement | null): number {
  const bottom = stack?.getBoundingClientRect().bottom ?? 0;
  if (bottom <= 0) return Number.POSITIVE_INFINITY;
  const titleBar = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue("--fui-title-bar-height"),
  );
  return bottom - Math.max(16, (titleBar || 0) + 8);
}

/** The tallest the desktop overlay's window gets, as in `tauri-plugin-fuzen-notifications`. */
const OVERLAY_MAX_HEIGHT_PX = 640;
const OVERLAY_SCREEN_MARGINS_PX = 24;
const OVERLAY_PADDING_PX = 16;

/** Room for the desktop alerts of one app. */
export function measureToastOverlayRoom(): number {
  const screenHeight = window.screen?.availHeight ?? 0;
  const tallest =
    screenHeight > 0
      ? Math.min(OVERLAY_MAX_HEIGHT_PX, screenHeight - OVERLAY_SCREEN_MARGINS_PX)
      : OVERLAY_MAX_HEIGHT_PX;
  return tallest - OVERLAY_PADDING_PX;
}

/**
 * Resolves the Framed Header Strip destination label:
 * - explicit `headerLabel` override wins
 * - desktop overlay: `<App> › <Target>`, or `<App>` alone when `target` is omitted
 * - in-app: `<Target>`, or the tone label (`Info` / `Success` / `Warning` / `Error`)
 */
export function resolveToastHeaderLabel(options: {
  variant: "in-app" | "desktop";
  tone: NotificationTone;
  app?: NotificationAppIdentity;
  target?: NotificationTarget;
  headerLabel?: string;
}): string {
  const override = options.headerLabel?.trim();
  if (override) return override;
  const targetLabel = options.target?.label?.trim();
  if (options.variant === "desktop") {
    const appLabel = (options.app?.shortName ?? options.app?.name)?.trim();
    if (appLabel && targetLabel) return `${appLabel} › ${targetLabel}`;
    if (appLabel) return appLabel;
    if (targetLabel) return targetLabel;
    return TOAST_TONE_LABELS[options.tone];
  }
  return targetLabel || TOAST_TONE_LABELS[options.tone];
}

/**
 * Resolves the Whisper Base Wash tier for a toast card:
 * - `info`: neutral (no base wash)
 * - `error`: always `"full"` (`7%` wash)
 * - `success` / `warning`: `"subtle"` (`3.5%` whisper floor) when timed, `"full"` (`7%`) when sticky
 */
export function resolveToastBaseWash(
  tone: NotificationTone,
  isSticky: boolean,
): ToastBaseWash | undefined {
  if (tone === "info") return undefined;
  if (tone === "error") return "full";
  return isSticky ? "full" : "subtle";
}

/** Formats a timestamp as `HH:MM` (24-hour tabular-friendly string). */
export function formatNotificationTime(timestamp: number): string {
  const date = new Date(timestamp);
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

/**
 * Formats an unread notification timestamp as a concise relative age
 * (`Just now`, `5m ago`, `2h ago`, `3d ago`), clamping future timestamps to `Just now`.
 */
export function formatNotificationRelativeTime(
  timestamp: number,
  now: number = Date.now(),
): string {
  const elapsedSec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (elapsedSec < 60) return "Just now";
  if (elapsedSec < 3600) return `${Math.floor(elapsedSec / 60)}m ago`;
  if (elapsedSec < 86400) return `${Math.floor(elapsedSec / 3600)}h ago`;
  return `${Math.floor(elapsedSec / 86400)}d ago`;
}

interface InternalConfig {
  maxVisible: number;
  maxHistory: number;
  coalesceWindowMs: number;
  exitMs: number;
  resumeFloorMs: number;
  sound: boolean;
  reducedMotion: boolean;
  keepHistory: boolean;
}

/**
 * Stateful, framework-agnostic notification stack and history store.
 */
export class NotificationStore {
  private nextId = 1;
  private nextHistoryId = 1;
  private config: InternalConfig;
  private readonly now: () => number;
  private readonly setTimeoutFn: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  private readonly clearTimeoutFn: (handle: ReturnType<typeof setTimeout>) => void;
  private readonly playSoundFn: (tone: NotificationTone) => void;
  private readonly playCompletionSoundFn: () => void;

  private toasts: NotificationRecord[] = [];
  private history: NotificationHistoryEntry[] = [];
  private paused = false;
  private timers = new Map<number, ReturnType<typeof setTimeout>>();
  private exitTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private listeners = new Set<() => void>();
  private snapshot: NotificationSnapshot;

  constructor(options: NotificationStoreOptions = {}) {
    this.config = {
      maxVisible: Math.max(1, options.maxVisible ?? DEFAULT_MAX_VISIBLE_TOASTS),
      maxHistory: Math.max(0, options.maxHistory ?? DEFAULT_MAX_HISTORY),
      coalesceWindowMs: Math.max(0, options.coalesceWindowMs ?? DEFAULT_COALESCE_WINDOW_MS),
      exitMs: Math.max(0, options.exitMs ?? TOAST_EXIT_MS),
      resumeFloorMs: Math.max(0, options.resumeFloorMs ?? DEFAULT_HOVER_RESUME_FLOOR_MS),
      sound: options.sound ?? false,
      reducedMotion: options.reducedMotion ?? false,
      keepHistory: options.keepHistory ?? true,
    };
    this.now = options.now ?? (() => Date.now());
    this.setTimeoutFn = options.setTimeoutFn ?? ((cb, ms) => setTimeout(cb, ms));
    this.clearTimeoutFn = options.clearTimeoutFn ?? ((handle) => clearTimeout(handle));
    this.playSoundFn = options.playSoundFn ?? playNotificationChime;
    this.playCompletionSoundFn = options.playCompletionSoundFn ?? playCompletionChime;
    this.snapshot = this.buildSnapshot();
  }

  private playSoundFor(tone: NotificationTone, preset: NotificationSoundPreset | undefined): void {
    if (preset === "none") return;
    if (preset === "completion") {
      this.playCompletionSoundFn();
      return;
    }
    if (preset === "default" || this.config.sound) {
      this.playSoundFn(tone);
    }
  }

  private buildSnapshot(): NotificationSnapshot {
    const unreadCount = this.history.reduce((total, entry) => total + (entry.read ? 0 : 1), 0);
    return {
      toasts: this.toasts.map((toast) => ({
        ...toast,
        chips: toast.chips ? [...toast.chips] : undefined,
      })),
      history: this.history.map((entry) => ({
        ...entry,
        chips: entry.chips ? [...entry.chips] : undefined,
      })),
      paused: this.paused,
      unreadCount,
    };
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    for (const listener of this.listeners) {
      listener();
    }
  }

  private clearTimer(id: number): void {
    const handle = this.timers.get(id);
    if (handle !== undefined) {
      this.clearTimeoutFn(handle);
      this.timers.delete(id);
    }
  }

  private clearExitTimer(id: number): void {
    const handle = this.exitTimers.get(id);
    if (handle !== undefined) {
      this.clearTimeoutFn(handle);
      this.exitTimers.delete(id);
    }
  }

  private scheduleTimer(toast: NotificationRecord): void {
    this.clearTimer(toast.id);
    if (
      toast.leaving ||
      toast.actionBusy ||
      toast.waiting ||
      this.paused ||
      toast.ttlMs === null ||
      toast.remainingMs === null
    ) {
      toast.startedAt = null;
      return;
    }
    const delay = Math.max(0, toast.remainingMs);
    toast.startedAt = this.now();
    const handle = this.setTimeoutFn(() => {
      this.timers.delete(toast.id);
      this.dismiss(toast.id);
    }, delay);
    this.timers.set(toast.id, handle);
  }

  private pauseToastClock(toast: NotificationRecord, now: number): void {
    this.clearTimer(toast.id);
    if (toast.startedAt !== null && toast.remainingMs !== null) {
      const elapsed = Math.max(0, now - toast.startedAt);
      toast.remainingMs = Math.max(0, toast.remainingMs - elapsed);
    }
    toast.startedAt = null;
  }

  /** Restarts a stopped timer, leaving enough time to read. */
  private resumeToastClock(toast: NotificationRecord): void {
    if (toast.ttlMs !== null && toast.remainingMs !== null) {
      toast.remainingMs = Math.max(
        toast.remainingMs,
        Math.min(toast.ttlMs, this.config.resumeFloorMs),
      );
    }
    this.scheduleTimer(toast);
  }

  private appendHistory(entry: Omit<NotificationHistoryEntry, "id">): void {
    if (!this.config.keepHistory || this.config.maxHistory === 0) return;
    this.history.unshift({ id: this.nextHistoryId++, ...entry });
    while (this.history.length > this.config.maxHistory) {
      this.history.pop();
    }
  }

  private updateHistoryForCoalesce(toast: NotificationRecord): void {
    if (!this.config.keepHistory) return;
    const match = this.history.find(
      (entry) =>
        entry.source === toast.source &&
        entry.title === toast.title &&
        Math.abs(toast.updatedAt - entry.updatedAt) <= this.config.coalesceWindowMs,
    );
    if (match) {
      match.count = toast.count;
      match.message = toast.message;
      match.detail = toast.detail;
      match.cardStyle = toast.cardStyle;
      match.badge = toast.badge;
      match.chips = toast.chips ? [...toast.chips] : undefined;
      match.tone = toast.tone;
      match.updatedAt = toast.updatedAt;
    }
  }

  /** Subscribes to store snapshot updates and returns an unsubscribe function. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Returns the current immutable snapshot (safe for `useSyncExternalStore`). */
  getSnapshot = (): NotificationSnapshot => this.snapshot;

  /** Updates runtime store options cleanly. */
  configure(
    partial: Partial<
      Pick<
        NotificationStoreOptions,
        "sound" | "reducedMotion" | "keepHistory" | "maxVisible" | "maxHistory" | "coalesceWindowMs"
      >
    >,
  ): void {
    if (partial.sound !== undefined) this.config.sound = partial.sound;
    if (partial.reducedMotion !== undefined) this.config.reducedMotion = partial.reducedMotion;
    if (partial.keepHistory !== undefined) this.config.keepHistory = partial.keepHistory;
    if (partial.maxVisible !== undefined) this.config.maxVisible = Math.max(1, partial.maxVisible);
    if (partial.maxHistory !== undefined) {
      this.config.maxHistory = Math.max(0, partial.maxHistory);
      if (this.history.length > this.config.maxHistory) {
        this.history.length = this.config.maxHistory;
      }
    }
    if (partial.coalesceWindowMs !== undefined) {
      this.config.coalesceWindowMs = Math.max(0, partial.coalesceWindowMs);
    }
    this.emit();
  }

  /** Pushes a new notification onto the stack (or coalesces in-place within `coalesceWindowMs`). */
  push(input: NotificationInput, source: NotificationSource = "in-app"): number {
    const now = this.now();
    const added = Math.max(1, input.count ?? 1);
    const scope = input.coalesceScope ?? "key";

    if (input.coalesceKey) {
      const existing = [...this.toasts]
        .reverse()
        .find(
          (item) =>
            !item.leaving &&
            item.coalesceKey === input.coalesceKey &&
            (scope !== "key-and-title" || item.title === input.title) &&
            now - item.updatedAt <= this.config.coalesceWindowMs,
        );
      if (existing) {
        existing.count += added;
        existing.revision += 1;
        existing.tone = input.tone;
        existing.updatedAt = now;
        if (input.action !== undefined) existing.action = input.action;
        if (input.secondaryActions !== undefined) existing.secondaryActions = input.secondaryActions;
        if (input.headerLabel !== undefined) existing.headerLabel = input.headerLabel;
        if (input.app !== undefined) existing.app = input.app;
        if (input.target !== undefined) existing.target = input.target;
        if (input.cardStyle !== undefined) existing.cardStyle = input.cardStyle;
        if (input.badge !== undefined) existing.badge = input.badge;
        if (input.chips !== undefined) existing.chips = [...input.chips];
        if (input.sound !== undefined) existing.sound = input.sound;
        const copyFn = input.coalescedCopy ?? existing.coalescedCopy;
        if (copyFn) {
          existing.coalescedCopy = copyFn;
          const nextCopy = copyFn(existing.count);
          existing.title = nextCopy.title;
          existing.message = nextCopy.message;
          existing.detail = nextCopy.detail;
        } else {
          existing.title = input.title;
          existing.message = input.message;
          existing.detail = input.detail;
        }
        const resolvedTtl =
          input.ttlMs === undefined ? existing.ttlMs : input.ttlMs;
        existing.ttlMs = resolvedTtl;
        existing.remainingMs = resolvedTtl;
        this.scheduleTimer(existing);
        this.updateHistoryForCoalesce(existing);
        this.playSoundFor(existing.tone, existing.sound);
        this.emit();
        return existing.id;
      }
    }

    const ttlMs =
      input.ttlMs === undefined
        ? input.action || input.secondaryActions?.length
          ? DEFAULT_ACTION_TOAST_TTL_MS
          : DEFAULT_TOAST_TTL_MS
        : input.ttlMs;

    const record: NotificationRecord = {
      id: this.nextId++,
      tone: input.tone,
      title: input.title,
      message: input.message,
      detail: input.detail,
      cardStyle: input.cardStyle,
      badge: input.badge,
      chips: input.chips ? [...input.chips] : undefined,
      sound: input.sound,
      coalesceKey: input.coalesceKey,
      coalesceScope: scope,
      count: added,
      revision: 0,
      coalescedCopy: input.coalescedCopy,
      ttlMs,
      remainingMs: ttlMs,
      startedAt: null,
      action: input.action,
      secondaryActions: input.secondaryActions,
      actionBusy: false,
      busySecondaryIndex: null,
      waiting: false,
      headerLabel: input.headerLabel,
      app: input.app,
      target: input.target,
      leaving: false,
      read: false,
      source,
      createdAt: now,
      updatedAt: now,
    };

    this.toasts.push(record);
    this.evictOverflow();
    this.scheduleTimer(record);

    if (input.recordHistory !== false) {
      this.appendHistory({
        tone: record.tone,
        title: record.title,
        message: record.message,
        detail: record.detail,
        cardStyle: record.cardStyle,
        badge: record.badge,
        chips: record.chips ? [...record.chips] : undefined,
        count: record.count,
        read: false,
        source,
        app: record.app,
        target: record.target,
        createdAt: now,
        updatedAt: now,
      });
    }

    this.playSoundFor(record.tone, record.sound);
    this.emit();
    return record.id;
  }

  private evictOverflow(): void {
    const limit = Math.max(MAX_KEPT_TOASTS, this.config.maxVisible);
    while (this.toasts.filter((toast) => !toast.leaving).length > limit) {
      const oldestNonSticky = this.toasts.find((toast) => !toast.leaving && toast.ttlMs !== null);
      const victim = oldestNonSticky ?? this.toasts.find((toast) => !toast.leaving);
      if (!victim) break;
      this.removeImmediately(victim.id);
    }
  }

  private removeImmediately(id: number): void {
    this.clearTimer(id);
    this.clearExitTimer(id);
    this.toasts = this.toasts.filter((toast) => toast.id !== id);
    if (!this.toasts.some((toast) => !toast.leaving)) {
      this.paused = false;
    }
  }

  /** Records an alert suppressed during fullscreen or Do Not Disturb directly into History as `Missed`. */
  recordMissed(input: NotificationInput): void {
    const now = this.now();
    this.appendHistory({
      tone: input.tone,
      title: input.title,
      message: input.message,
      detail: input.detail,
      cardStyle: input.cardStyle,
      badge: input.badge,
      chips: input.chips ? [...input.chips] : undefined,
      count: Math.max(1, input.count ?? 1),
      read: false,
      source: "dnd",
      app: input.app,
      target: input.target,
      createdAt: now,
      updatedAt: now,
    });
    this.emit();
  }

  /** Dismisses a single toast smoothly (or immediately under Reduced Motion). */
  dismiss(id: number): void {
    const toast = this.toasts.find((item) => item.id === id);
    if (!toast || toast.leaving) return;
    this.clearTimer(id);
    toast.startedAt = null;

    if (this.config.reducedMotion || this.config.exitMs === 0 || toast.waiting) {
      this.removeImmediately(id);
      this.emit();
      return;
    }

    toast.leaving = true;
    // If no active non-leaving toast remains, clear pause right away so future toasts never stall.
    if (!this.toasts.some((item) => !item.leaving)) {
      this.paused = false;
    }
    this.emit();

    const handle = this.setTimeoutFn(() => {
      this.exitTimers.delete(id);
      this.toasts = this.toasts.filter((item) => item.id !== id);
      if (!this.toasts.some((item) => !item.leaving)) {
        this.paused = false;
      }
      this.emit();
    }, this.config.exitMs);
    this.exitTimers.set(id, handle);
  }

  /** Clears all active toasts and resets hover pause. */
  clear(): void {
    for (const id of [...this.timers.keys()]) this.clearTimer(id);
    for (const id of [...this.exitTimers.keys()]) this.clearExitTimer(id);
    this.toasts = [];
    this.paused = false;
    this.emit();
  }

  /** Pauses or resumes every active timed toast in the stack. */
  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    const now = this.now();
    for (const toast of this.toasts) {
      if (toast.leaving || toast.actionBusy) continue;
      if (paused) {
        this.pauseToastClock(toast, now);
      } else {
        this.resumeToastClock(toast);
      }
    }
    this.emit();
  }

  /** Keeps these notifications out of sight, with their timers stopped, and brings the others back. */
  setWaiting(ids: readonly number[]): void {
    const now = this.now();
    let changed = false;
    for (const toast of this.toasts) {
      const waiting = !toast.leaving && ids.includes(toast.id);
      if (toast.waiting === waiting) continue;
      toast.waiting = waiting;
      changed = true;
      if (waiting) this.pauseToastClock(toast, now);
      else if (!toast.leaving) this.resumeToastClock(toast);
    }
    if (changed) this.emit();
  }

  /** Runs a toast's action with async spinner and failure-to-sticky-error morph support. `secondaryIndex` picks one of `secondaryActions`. */
  async runAction(id: number, secondaryIndex: number | null = null): Promise<void> {
    const toast = this.toasts.find((item) => item.id === id && !item.leaving);
    const action =
      secondaryIndex === null ? toast?.action : toast?.secondaryActions?.[secondaryIndex];
    if (!toast || !action || toast.actionBusy) return;

    const now = this.now();
    let result: void | Promise<void>;
    try {
      result = action.onClick();
    } catch (error) {
      this.handleActionFailure(toast, action, error);
      return;
    }

    if (!(result instanceof Promise)) {
      this.dismiss(id);
      return;
    }

    toast.actionBusy = true;
    toast.busySecondaryIndex = secondaryIndex;
    this.pauseToastClock(toast, now);
    this.emit();

    try {
      await result;
      this.dismiss(id);
    } catch (error) {
      const current = this.toasts.find((item) => item.id === id && !item.leaving);
      if (!current) return;
      this.handleActionFailure(current, action, error);
    }
  }

  private handleActionFailure(
    toast: NotificationRecord,
    originalAction: NotificationAction,
    error: unknown,
  ): void {
    if (!originalAction.describeError) {
      this.dismiss(toast.id);
      return;
    }
    const described = originalAction.describeError(error);
    toast.actionBusy = false;
    toast.busySecondaryIndex = null;
    toast.secondaryActions = undefined;
    toast.tone = "error";
    toast.title = described.title;
    toast.message = described.message;
    toast.detail = described.detail;
    toast.ttlMs = null;
    toast.remainingMs = null;
    toast.startedAt = null;
    toast.updatedAt = this.now();
    toast.action = {
      label: described.retryLabel ?? "Retry",
      variant: "danger",
      onClick: originalAction.onClick,
      describeError: originalAction.describeError,
    };
    this.clearTimer(toast.id);
    this.emit();
  }

  /** Returns the `[0, 1]` remaining countdown ratio, or `null` for sticky/unbounded toasts. */
  getCountdownRatio(toast: NotificationRecord, now: number = this.now()): number | null {
    if (toast.ttlMs === null || toast.ttlMs <= 0 || toast.remainingMs === null) {
      return null;
    }
    if (toast.leaving) return 0;
    if (this.paused || toast.actionBusy || toast.startedAt === null) {
      return Math.max(0, Math.min(1, toast.remainingMs / toast.ttlMs));
    }
    const remaining = Math.max(0, toast.remainingMs - Math.max(0, now - toast.startedAt));
    return Math.max(0, Math.min(1, remaining / toast.ttlMs));
  }

  /** Marks one history entry read. */
  markRead(id: number): void {
    const entry = this.history.find((item) => item.id === id);
    if (!entry || entry.read) return;
    entry.read = true;
    this.emit();
  }

  /** Marks every history entry read. */
  markAllRead(): void {
    let changed = false;
    for (const entry of this.history) {
      if (!entry.read) {
        entry.read = true;
        changed = true;
      }
    }
    if (changed) this.emit();
  }

  /** Removes a single entry from history. */
  removeHistory(id: number): void {
    const next = this.history.filter((item) => item.id !== id);
    if (next.length === this.history.length) return;
    this.history = next;
    this.emit();
  }

  /** Clears all entries from history. */
  clearHistory(): void {
    if (this.history.length === 0) return;
    this.history = [];
    this.emit();
  }

  /** Returns the number of unread history entries. */
  getUnreadCount(): number {
    return this.snapshot.unreadCount;
  }

  /** Returns history entries filtered for the drawer chips. */
  filterHistory(filter: NotificationHistoryFilter): NotificationHistoryEntry[] {
    return filterNotificationHistory(this.history, filter);
  }

  /** Disposes all pending timers and listeners. */
  destroy(): void {
    for (const id of [...this.timers.keys()]) this.clearTimer(id);
    for (const id of [...this.exitTimers.keys()]) this.clearExitTimer(id);
    this.listeners.clear();
  }
}
