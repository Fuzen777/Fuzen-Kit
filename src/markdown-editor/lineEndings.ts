import type { ChangeSet } from "@codemirror/state";

/**
 * Makes the editor's changes in the text as it was given. The editor only knows `\n`, so without this a file with
 * Windows line endings would change everywhere on the first key.
 */
export function applyToOriginal(original: string, changes: ChangeSet): string {
  const lineBreak = /\r\n|\r|\n/.exec(original)?.[0] ?? "\n";
  let result = "";
  let at = 0;
  let editorAt = 0;
  /** Where the editor's position is in the original, going only forward. */
  const advance = (position: number) => {
    const start = at;
    while (editorAt < position) {
      at += original[at] === "\r" && original[at + 1] === "\n" ? 2 : 1;
      editorAt += 1;
    }
    return original.slice(start, at);
  };
  changes.iterChanges((from, to, _newFrom, _newTo, inserted) => {
    result += advance(from);
    advance(to);
    result += inserted.sliceString(0, inserted.length, lineBreak);
  }, true);
  return result + original.slice(at);
}

/** The text as the editor holds it. */
export function toEditorText(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/** The smallest change that turns one text into the other, so the cursor and the undo history stay precise. */
export function minimalChange(before: string, after: string): { from: number; to: number; insert: string } | null {
  if (before === after) return null;
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < shorter - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  return { from: start, to: before.length - end, insert: after.slice(start, after.length - end) };
}
