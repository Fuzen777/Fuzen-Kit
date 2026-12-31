const VK_F3 = 114;
const VK_F5 = 116;
const VK_F7 = 118;

/** Virtual keys, so they are the same keys on every layout: F, G, H, J, O, P, R, S and U. */
const CTRL_KEYS: ReadonlySet<number> = new Set([70, 71, 72, 74, 79, 80, 82, 83, 85]);
const PLAIN_KEYS: ReadonlySet<number> = new Set([VK_F3, VK_F5, VK_F7]);

export interface BrowserShortcutEventLike {
  keyCode: number;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

/** Whether the browser under the app would search, print, reload, save the page and the like. Developer tools aren't among them. */
export function isBrowserShortcut({ keyCode, ctrlKey, altKey, metaKey }: BrowserShortcutEventLike): boolean {
  if (altKey || metaKey) return false;
  return ctrlKey ? CTRL_KEYS.has(keyCode) || PLAIN_KEYS.has(keyCode) : PLAIN_KEYS.has(keyCode);
}

/**
 * Keeps the browser under a desktop app from opening its own search, print or history, and from reloading the app. The
 * app's own shortcuts on the same keys still work. Call it once, before anything else listens for keys, and only in the
 * app: a web page should leave these alone.
 */
export function blockBrowserShortcuts(target: Window = window): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (isBrowserShortcut(event)) event.preventDefault();
  };
  // On the way back up, so the app's shortcuts see the key untouched wherever they listen inside the page.
  target.addEventListener("keydown", onKeyDown);
  return () => target.removeEventListener("keydown", onKeyDown);
}
