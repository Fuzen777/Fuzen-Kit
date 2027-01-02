import { ICONS } from "./icons.js";

export type CalloutTone = "signature" | "info" | "success" | "warning" | "error" | "violet" | "teal" | "neutral";

export interface CalloutKind {
  tone: CalloutTone;
  title: string;
  icon: string;
}

const svg = (path: string) =>
  `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;

const BULB = svg('<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2z"/>');
const NOTE = svg('<path d="M4 4h16v12l-4 4H4z"/><path d="M20 16h-4v4"/>');
const CLIPBOARD = svg('<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 12h6M9 16h4"/>');
const LIST = svg('<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>');
const QUOTE = svg('<path d="M4 17c3 0 5-2 5-6V6H4v6h3M14 17c3 0 5-2 5-6V6h-5v6h3"/>');

const TODO = svg('<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/>');
const QUESTION = svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M12 16.5h.01"/>');
const CROSS = svg('<path d="M18 6 6 18M6 6l12 12"/>');
const BOLT = svg('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>');
const BUG = svg('<path d="M8 8a4 4 0 0 1 8 0v6a4 4 0 0 1-8 0zM12 8v10M3 12h5M16 12h5M4 6l4 3M20 6l-4 3M4 19l4-3M20 19l-4-3"/>');

/** Obsidian's callout names, with GitHub's. Their aliases follow in `CALLOUT_ALIASES`. */
const CALLOUT_KINDS: Record<string, CalloutKind> = {
  note: { tone: "info", title: "Note", icon: NOTE },
  info: { tone: "info", title: "Info", icon: ICONS.info },
  todo: { tone: "info", title: "Todo", icon: TODO },
  tip: { tone: "success", title: "Tip", icon: BULB },
  success: { tone: "success", title: "Success", icon: ICONS.checkCircle },
  question: { tone: "warning", title: "Question", icon: QUESTION },
  warning: { tone: "warning", title: "Warning", icon: ICONS.warning },
  failure: { tone: "error", title: "Failure", icon: CROSS },
  danger: { tone: "error", title: "Danger", icon: BOLT },
  bug: { tone: "error", title: "Bug", icon: BUG },
  abstract: { tone: "violet", title: "Abstract", icon: CLIPBOARD },
  important: { tone: "violet", title: "Important", icon: ICONS.alertCircle },
  example: { tone: "teal", title: "Example", icon: LIST },
  quote: { tone: "neutral", title: "Quote", icon: QUOTE },
};

const CALLOUT_ALIASES: Record<string, string> = {
  summary: "abstract",
  tldr: "abstract",
  hint: "tip",
  check: "success",
  done: "success",
  help: "question",
  faq: "question",
  caution: "warning",
  attention: "warning",
  fail: "failure",
  missing: "failure",
  error: "danger",
  cite: "quote",
};

/** Every kind, in the order menus show them. */
export const CALLOUTS: readonly (CalloutKind & { id: string })[] = Object.entries(CALLOUT_KINDS).map(([id, kind]) => ({ id, ...kind }));

/** Tone, default title and icon of a callout. An unknown name is treated as a note, as Obsidian does. */
export function resolveCalloutKind(name: string): CalloutKind {
  const key = name.trim().toLowerCase();
  return CALLOUT_KINDS[CALLOUT_ALIASES[key] ?? key] ?? CALLOUT_KINDS.note;
}

export interface CalloutHtmlOptions {
  kind: string;
  /** Rendered and already safe HTML. Falls back to the kind's own title. */
  titleHtml?: string;
  /** Rendered and already safe HTML. Without it, the callout is one line. */
  bodyHtml?: string;
  /** Leave out for a callout that doesn't fold. */
  folded?: boolean;
}

/** A callout as HTML, for Markdown renderers. `titleHtml` and `bodyHtml` go in as they are: sanitize the result. */
export function renderCalloutHtml({ kind, titleHtml, bodyHtml, folded }: CalloutHtmlOptions): string {
  const { tone, title, icon } = resolveCalloutKind(kind);
  const label = `<span class="fui-callout-icon">${icon}</span><span class="fui-callout-label">${titleHtml || title}</span>`;
  const body = bodyHtml ? `<div class="fui-callout-body">${bodyHtml}</div>` : "";
  if (folded !== undefined && body) {
    return `<details class="fui-callout" data-tone="${tone}"${folded ? "" : " open"}><summary class="fui-callout-title">${label}<span class="fui-callout-chevron">${ICONS.chevronRight}</span></summary>${body}</details>`;
  }
  return `<div class="fui-callout" data-tone="${tone}"${body ? "" : ' data-inline="true"'}><div class="fui-callout-title">${label}</div>${body}</div>`;
}
