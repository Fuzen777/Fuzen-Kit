import { MOTION_MS } from "./motionMs.js";

export interface IconPickerOption {
  id: string;
  label: string;
  keywords?: readonly string[];
  group?: string;
  /** Optional inline SVG markup used when no custom `renderIcon` callback is supplied. */
  svg?: string;
}

export interface IconPickerGroup {
  group: string | null;
  items: IconPickerOption[];
}

export interface IconPickerLabels {
  dialog: string;
  searchPlaceholder: string;
  searchAriaLabel: string;
  clearSearch: string;
  noMatches: string;
  gridLabel: string;
  clearIcon: string;
  reset: string;
  /** Heading of the icons used last. */
  recent: string;
  /** Heading of the icons without a group, when others have one. */
  ungrouped: string;
  /** Names the category bar. */
  categories: string;
}

export const DEFAULT_ICON_PICKER_LABELS: IconPickerLabels = {
  dialog: "Choose Icon",
  searchPlaceholder: "Search Icons…",
  searchAriaLabel: "Search Icons",
  clearSearch: "Clear Search",
  noMatches: "No Matching Icons",
  gridLabel: "Icons",
  clearIcon: "No Icon",
  reset: "Reset",
  recent: "Recently Used",
  ungrouped: "Other",
  categories: "Categories",
};

/**
 * Filters icon options using whitespace-separated tokens matched case-insensitively
 * across `id`, `label`, `group`, and `keywords`.
 */
export function filterIconOptions(
  options: readonly IconPickerOption[],
  query: string,
): IconPickerOption[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return [...options];
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  return options.filter((opt) => {
    const haystack = [
      opt.id,
      opt.label,
      opt.group ?? "",
      ...(opt.keywords ?? []),
    ]
      .join(" ")
      .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}

/**
 * Groups icon options in declaration order when any option defines a non-empty `group`.
 * Ungrouped items mixed with grouped items are collected in a trailing `null` group.
 */
export function groupIconOptions(options: readonly IconPickerOption[]): IconPickerGroup[] {
  const hasGroup = options.some((opt) => Boolean(opt.group && opt.group.trim()));
  if (!hasGroup) {
    return options.length > 0 ? [{ group: null, items: [...options] }] : [];
  }

  const order: string[] = [];
  const buckets = new Map<string, IconPickerOption[]>();
  const ungrouped: IconPickerOption[] = [];

  for (const opt of options) {
    const name = opt.group?.trim() ?? "";
    if (!name) {
      ungrouped.push(opt);
      continue;
    }
    let list = buckets.get(name);
    if (!list) {
      list = [];
      buckets.set(name, list);
      order.push(name);
    }
    list.push(opt);
  }

  const result: IconPickerGroup[] = order.map((group) => ({
    group,
    items: buckets.get(group) ?? [],
  }));
  if (ungrouped.length > 0) {
    result.push({ group: null, items: ungrouped });
  }
  return result;
}

export const MAX_RECENT_ICONS = 5;

/** The icons used last, with `id` first. An app saves the result and gives it back as `recent`. */
export function addRecentIcon(recent: readonly string[], id: string, max = MAX_RECENT_ICONS): string[] {
  return [id, ...recent.filter((other) => other !== id)].slice(0, max);
}

export interface IconPickerSection {
  key: string;
  /** Null when no icon has a group: the list then has no headings and no category bar. */
  label: string | null;
  items: IconPickerOption[];
  isRecent: boolean;
}

/** What the picker lists: the icons used last, then each group. A search leaves the recent ones out, since they'd show twice. */
export function getIconSections(
  options: readonly IconPickerOption[],
  query: string,
  recent: readonly string[] | undefined,
  labels: IconPickerLabels,
): IconPickerSection[] {
  const groups = groupIconOptions(filterIconOptions(options, query));
  const hasNames = groups.some(({ group }) => group !== null);
  const recentItems = query.trim()
    ? []
    : (recent ?? []).slice(0, MAX_RECENT_ICONS).flatMap((id) => options.find((option) => option.id === id) ?? []);
  const sections = groups.map(({ group, items }) => ({
    key: group === null ? "ungrouped" : `group:${group}`,
    label: group ?? (hasNames || recentItems.length > 0 ? labels.ungrouped : null),
    items,
    isRecent: false,
  }));
  return recentItems.length > 0
    ? [{ key: "recent", label: labels.recent, items: recentItems, isRecent: true }, ...sections]
    : sections;
}

/** The strip under the icons has room for about this many letters. A longer name also gets a tooltip. */
const MAX_NAME_LENGTH = 28;

export function getIconCellTooltip(option: IconPickerOption): string | undefined {
  return option.label.length > MAX_NAME_LENGTH ? option.label : undefined;
}

const ICON_JUMP_MS = MOTION_MS.step;

export interface IconSectionScroller {
  jumpTo: (key: string) => void;
  destroy: () => void;
}

/**
 * Glides the list to a category, and says which one is being read as it scrolls. Each section of `body` is an
 * `.fui-ip-section` with its `data-section` key.
 */
export function createIconSectionScroller(
  body: HTMLElement,
  onActiveChange: (key: string) => void,
  { isReducedMotion, getSpeed = () => 1 }: { isReducedMotion: () => boolean; getSpeed?: () => number },
): IconSectionScroller {
  let frame = 0;
  /** Where the last jump ended. The category it went to stays marked there, even one too short to reach the top. */
  let landedAt: number | null = null;
  const listSections = () => Array.from(body.querySelectorAll<HTMLElement>(".fui-ip-section"));

  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };
  const onScroll = () => {
    if (frame !== 0 || (landedAt !== null && Math.abs(body.scrollTop - landedAt) < 1)) return;
    landedAt = null;
    const sections = listSections();
    const isAtEnd = body.scrollTop > 0 && body.scrollTop + body.clientHeight >= body.scrollHeight - 1;
    const current = isAtEnd
      ? sections.at(-1)
      : (sections.filter((section) => section.offsetTop <= body.scrollTop + 24).at(-1) ?? sections[0]);
    if (current?.dataset.section) onActiveChange(current.dataset.section);
  };
  body.addEventListener("scroll", onScroll, { passive: true });
  body.addEventListener("wheel", stop, { passive: true });
  body.addEventListener("pointerdown", stop);

  return {
    jumpTo(key) {
      const section = listSections().find((candidate) => candidate.dataset.section === key);
      if (!section) return;
      stop();
      onActiveChange(key);
      const from = body.scrollTop;
      const to = Math.max(0, Math.min(section.offsetTop, body.scrollHeight - body.clientHeight));
      const land = () => {
        body.scrollTop = to;
        landedAt = body.scrollTop;
        frame = 0;
      };
      if (isReducedMotion() || from === to) {
        land();
        return;
      }
      const length = ICON_JUMP_MS / getSpeed();
      const startedAt = performance.now();
      const step = (time: number) => {
        const part = Math.min(1, Math.max(0, (time - startedAt) / length));
        if (part === 1) {
          land();
          return;
        }
        body.scrollTop = from + (to - from) * (1 - (1 - part) ** 3);
        frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    },
    destroy() {
      stop();
      body.removeEventListener("scroll", onScroll);
      body.removeEventListener("wheel", stop);
      body.removeEventListener("pointerdown", stop);
    },
  };
}

/** Keeps the marked category in sight when the bar itself scrolls. */
export function revealIconCategory(bar: HTMLElement | null | undefined): void {
  const current = bar?.querySelector<HTMLElement>('[aria-current="true"]');
  if (!bar || !current) return;
  const top = current.offsetTop - bar.offsetTop;
  if (top < bar.scrollTop) bar.scrollTop = top - 6;
  else if (top + current.offsetHeight > bar.scrollTop + bar.clientHeight) bar.scrollTop = top + current.offsetHeight + 6 - bar.clientHeight;
}

/** Up and Down go through the category bar, which the Tab key enters once. */
export function moveInIconCategories(event: KeyboardEvent | { key: string; preventDefault: () => void }, buttons: readonly HTMLElement[]): void {
  const index = buttons.findIndex((button) => button === button.ownerDocument.activeElement);
  const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: buttons.length - 1 }[event.key];
  if (index === -1 || next === undefined) return;
  event.preventDefault();
  buttons[Math.max(0, Math.min(buttons.length - 1, next))]?.focus();
}
