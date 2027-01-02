/**
 * Pure keyboard shortcut capture, normalization, formatting, and validation helpers
 * for both `global` (Windows virtual-key chords matching `fuzen-launch::shortcut`)
 * and `in-app` (string bindings matching Koma/app keybind tables) modes.
 */

export const VK_SPACE = 32;
export const VK_0 = 48;
export const VK_9 = 57;
export const VK_A = 65;
export const VK_Z = 90;
export const VK_F1 = 112;
export const VK_F12 = 123;

/** Windows virtual keys for Shift, Ctrl, Alt, and Left/Right Win. */
export const MODIFIER_KEY_CODES: ReadonlySet<number> = new Set([16, 17, 18, 91, 92]);

const MODIFIER_KEYS: ReadonlySet<string> = new Set([
  "Control",
  "Shift",
  "Alt",
  "Meta",
  "AltGraph",
]);

const RESERVED_IN_APP_CHORDS: ReadonlySet<string> = new Set([
  "ctrl+c",
  "ctrl+v",
  "ctrl+x",
  "ctrl+a",
  "ctrl+z",
  "ctrl+y",
]);

const CODE_PUNCTUATION: Record<string, string> = {
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backquote: "`",
};

const NAMED_KEY_TOKENS: Record<string, string> = {
  Enter: "enter",
  NumpadEnter: "enter",
  Space: "space",
  " ": "space",
  ArrowUp: "arrowup",
  ArrowDown: "arrowdown",
  ArrowLeft: "arrowleft",
  ArrowRight: "arrowright",
  Backspace: "backspace",
  Delete: "delete",
  Home: "home",
  End: "end",
  PageUp: "pageup",
  PageDown: "pagedown",
};

const DISPLAY_KEY_LABELS: Record<string, string> = {
  enter: "Enter",
  space: "Space",
  arrowup: "Up",
  arrowdown: "Down",
  arrowleft: "Left",
  arrowright: "Right",
  backspace: "Backspace",
  delete: "Delete",
  home: "Home",
  end: "End",
  pageup: "Page Up",
  pagedown: "Page Down",
};

export interface GlobalShortcut {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  win: boolean;
  keyCode: number;
}

export type ShortcutMode = "global" | "in-app";

export type ShortcutErrorKind =
  | "unsupportedKey"
  | "needsModifier"
  | "winNotAllowed"
  | "reservedChord"
  | "taken"
  | "usedHere"
  | "notSaved";

export interface ShortcutFeedback {
  tone: "error" | "warning";
  message: string;
  detail?: string;
}

export interface ShortcutValidationResult {
  ok: boolean;
  error?: ShortcutErrorKind;
}

export interface ShortcutKeyEventLike {
  key?: string;
  code?: string;
  keyCode: number;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  getModifierState?(key: string): boolean;
}

type ModifierEvent = Pick<
  ShortcutKeyEventLike,
  "ctrlKey" | "altKey" | "shiftKey" | "metaKey" | "getModifierState"
>;

/**
 * The modifiers held during a key event, with AltGr as Ctrl+Alt. Windows treats the two as one, and browsers report
 * both the same way with a key that types something: AltGraph on, and Ctrl and Alt off.
 */
export function readHeldModifiers(event: ModifierEvent): { ctrl: boolean; alt: boolean; shift: boolean; win: boolean } {
  const altGr = event.getModifierState?.("AltGraph") ?? false;
  return {
    ctrl: event.ctrlKey || altGr,
    alt: event.altKey || altGr,
    shift: event.shiftKey,
    win: event.metaKey,
  };
}

export const DEFAULT_SHORTCUT_ERROR_MESSAGES: Record<ShortcutErrorKind, string> = {
  unsupportedKey: "That key can't be used as a shortcut.",
  needsModifier: "Add Ctrl, Alt, or Win to use this key.",
  winNotAllowed: "The Win key is reserved for system shortcuts.",
  reservedChord: "This shortcut is reserved for editing commands.",
  taken: "Another app is already using this shortcut.",
  usedHere: "Another shortcut in this app already uses these keys.",
  notSaved: "Couldn't save this shortcut.",
};

export function getHeldModifierLabels(
  event: ModifierEvent,
  allowWin = true,
): string[] {
  const { ctrl, alt, shift, win } = readHeldModifiers(event);
  const held: string[] = [];
  if (ctrl) held.push("Ctrl");
  if (alt) held.push("Alt");
  if (shift) held.push("Shift");
  if (allowWin && win) held.push("Win");
  return held;
}

export function isModifierOnlyEvent(event: ShortcutKeyEventLike): boolean {
  if (MODIFIER_KEY_CODES.has(event.keyCode)) return true;
  if (event.key && MODIFIER_KEYS.has(event.key)) return true;
  return false;
}

/**
 * Captures a global shortcut strictly by Windows virtual key code (`event.keyCode`)
 * so split-layout drivers like BÉPO `azerty-ctrl` match consistently.
 * Returns `null` while only modifiers are held.
 */
export function captureGlobalShortcut(event: ShortcutKeyEventLike): GlobalShortcut | null {
  if (isModifierOnlyEvent(event)) return null;
  return { ...readHeldModifiers(event), keyCode: event.keyCode };
}

function isSupportedGlobalKeyCode(keyCode: number): boolean {
  return (
    keyCode === VK_SPACE ||
    (keyCode >= VK_0 && keyCode <= VK_9) ||
    (keyCode >= VK_A && keyCode <= VK_Z) ||
    (keyCode >= VK_F1 && keyCode <= VK_F12)
  );
}

/**
 * Mirrors Rust `fuzen_launch::shortcut::Shortcut::check()` exactly.
 */
export function validateGlobalShortcut(shortcut: GlobalShortcut): ShortcutValidationResult {
  if (!isSupportedGlobalKeyCode(shortcut.keyCode)) {
    return { ok: false, error: "unsupportedKey" };
  }
  const isFunctionKey = shortcut.keyCode >= VK_F1 && shortcut.keyCode <= VK_F12;
  if (!isFunctionKey && !(shortcut.ctrl || shortcut.alt || shortcut.win)) {
    return { ok: false, error: "needsModifier" };
  }
  return { ok: true };
}

export function formatGlobalShortcutKeys(shortcut: GlobalShortcut): string[] {
  const keys: string[] = [];
  if (shortcut.ctrl) keys.push("Ctrl");
  if (shortcut.alt) keys.push("Alt");
  if (shortcut.shift) keys.push("Shift");
  if (shortcut.win) keys.push("Win");
  const code = shortcut.keyCode;
  if (code === VK_SPACE) keys.push("Space");
  else if (code >= VK_F1 && code <= VK_F12) keys.push(`F${code - VK_F1 + 1}`);
  else if (code >= VK_0 && code <= VK_9) keys.push(String.fromCharCode(code));
  else if (code >= VK_A && code <= VK_Z) keys.push(String.fromCharCode(code));
  else keys.push(`Key${code}`);
  return keys;
}

export function areGlobalShortcutsEqual(
  a: GlobalShortcut | null | undefined,
  b: GlobalShortcut | null | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.ctrl === b.ctrl &&
    a.alt === b.alt &&
    a.shift === b.shift &&
    a.win === b.win &&
    a.keyCode === b.keyCode
  );
}

/**
 * Normalizes an in-app binding string (e.g. `"Ctrl+Shift+Slash"` → `"ctrl+shift+/"`).
 */
export function normalizeInAppBinding(raw?: string | null): string {
  const trimmed = raw?.trim().toLowerCase() ?? "";
  if (!trimmed) return "";

  const parts = trimmed
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);

  let ctrl = false;
  let alt = false;
  let shift = false;
  let win = false;
  let keyToken = "";

  for (const part of parts) {
    if (part === "ctrl" || part === "control") ctrl = true;
    else if (part === "alt") alt = true;
    else if (part === "shift") shift = true;
    else if (part === "win" || part === "meta") win = true;
    else keyToken = part === "slash" ? "/" : part;
  }

  if (!keyToken || keyToken === "escape" || keyToken === "tab") {
    return "";
  }

  const out: string[] = [];
  if (ctrl) out.push("ctrl");
  if (alt) out.push("alt");
  if (shift) out.push("shift");
  if (win) out.push("win");
  out.push(keyToken);
  return out.join("+");
}

function resolveInAppKeyToken(event: ShortcutKeyEventLike): string {
  const { ctrl, alt } = readHeldModifiers(event);
  const hasChordModifier = ctrl || alt;
  const code = event.keyCode;

  // Prioritize Windows virtual keys for Ctrl/Alt chords (split layouts like BÉPO azerty-ctrl).
  if (hasChordModifier) {
    if (code >= VK_A && code <= VK_Z) return String.fromCharCode(code).toLowerCase();
    if (code >= VK_0 && code <= VK_9) return String.fromCharCode(code);
    if (code >= VK_F1 && code <= VK_F12) return `f${code - VK_F1 + 1}`;
  }

  if (event.code && NAMED_KEY_TOKENS[event.code]) {
    return NAMED_KEY_TOKENS[event.code]!;
  }
  if (event.key && NAMED_KEY_TOKENS[event.key]) {
    return NAMED_KEY_TOKENS[event.key]!;
  }
  if (event.code && CODE_PUNCTUATION[event.code]) {
    return CODE_PUNCTUATION[event.code]!;
  }
  if (code >= VK_F1 && code <= VK_F12) {
    return `f${code - VK_F1 + 1}`;
  }
  if (event.key && event.key.length === 1) {
    return event.key.toLowerCase();
  }
  if (code >= VK_A && code <= VK_Z) {
    return String.fromCharCode(code).toLowerCase();
  }
  if (code >= VK_0 && code <= VK_9) {
    return String.fromCharCode(code);
  }
  return "";
}

/**
 * Captures an in-app shortcut binding string, which an app can also compare with a saved one to know that its keys were
 * pressed: AltGr counts as Ctrl+Alt in both. Returns `null` while only modifiers are held
 * or when `event` has no usable key token.
 */
export function captureInAppShortcut(event: ShortcutKeyEventLike): string | null {
  if (isModifierOnlyEvent(event)) return null;
  const keyToken = resolveInAppKeyToken(event);
  if (!keyToken) return null;

  const { ctrl, alt, shift, win } = readHeldModifiers(event);
  const parts: string[] = [];
  if (ctrl) parts.push("ctrl");
  if (alt) parts.push("alt");
  if (shift) parts.push("shift");
  if (win) parts.push("win");
  parts.push(keyToken);
  return parts.join("+");
}

/**
 * Validates an in-app binding: rejects Win key and reserved editing chords.
 */
export function validateInAppShortcut(binding: string): ShortcutValidationResult {
  const normalized = normalizeInAppBinding(binding);
  if (!normalized) return { ok: false, error: "unsupportedKey" };
  const parts = normalized.split("+");
  const hasWin = parts.includes("win");
  if (hasWin) return { ok: false, error: "winNotAllowed" };
  if (RESERVED_IN_APP_CHORDS.has(normalized)) return { ok: false, error: "reservedChord" };
  return { ok: true };
}

export function formatInAppShortcutKeys(binding: string): string[] {
  const normalized = normalizeInAppBinding(binding);
  if (!normalized) return [];
  return normalized.split("+").map((part) => {
    if (part === "ctrl") return "Ctrl";
    if (part === "alt") return "Alt";
    if (part === "shift") return "Shift";
    if (part === "win") return "Win";
    if (DISPLAY_KEY_LABELS[part]) return DISPLAY_KEY_LABELS[part]!;
    if (/^f([1-9]|1[0-2])$/.test(part)) return part.toUpperCase();
    if (part.length === 1) return part.toUpperCase();
    return part[0]!.toUpperCase() + part.slice(1);
  });
}
