import type { BadgeTone } from "./badge.js";
import { ICONS, ITEM_ICONS } from "./icons.js";

/** Kept out of `ICONS`: many components use that list whole, and each addition would put them up for review in Fuzen-Demo. */
export const COMMENT_ICONS = {
  bot:
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2M20 14h2M15 13v2M9 13v2"/></svg>',
  user:
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
  send:
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11zM21.854 2.147l-10.94 10.939"/></svg>',
  question:
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/></svg>',
} as const;

/** Where an entry stands for the people and agents who have to act on it. */
export type CommentState = "sent" | "seen" | "done" | "question" | "declined";

export interface CommentStateLook {
  label: string;
  tone: BadgeTone;
  /** SVG text. */
  icon: string;
}

export const COMMENT_STATES: Readonly<Record<CommentState, CommentStateLook>> = {
  sent: { label: "Sent", tone: "warning", icon: COMMENT_ICONS.send },
  seen: { label: "Seen", tone: "signature", icon: ITEM_ICONS.eye! },
  done: { label: "Done", tone: "success", icon: ICONS.check },
  question: { label: "Question for You", tone: "warning", icon: COMMENT_ICONS.question },
  declined: { label: "Not Done", tone: "error", icon: ICONS.close },
};

/** `newest` puts the last entry, and the writing box, at the top. */
export type CommentFeedOrder = "newest" | "oldest";

/** Bars in the effort meter, one per level from low to max. */
export const EFFORT_BARS = 5;

const EFFORT_LEVELS: Readonly<Record<string, { label: string; bars: number }>> = {
  minimal: { label: "Minimal", bars: 1 },
  low: { label: "Low", bars: 1 },
  medium: { label: "Medium", bars: 2 },
  high: { label: "High", bars: 3 },
  xhigh: { label: "Extra High", bars: 4 },
  max: { label: "Max", bars: 5 },
};

/** How to show an agent's reasoning effort, or `null` when it wasn't recorded. A level without a rank has no bars. */
export function describeEffort(effort: string | null | undefined): { label: string; bars: number | null } | null {
  const level = effort?.trim();
  if (!level) return null;
  return EFFORT_LEVELS[level.toLowerCase()] ?? { label: level, bars: null };
}
