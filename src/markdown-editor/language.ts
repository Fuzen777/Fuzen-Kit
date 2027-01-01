import { deleteMarkupBackward, insertNewlineContinueMarkupCommand, markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { Prec, type Extension } from "@codemirror/state";
import { keymap } from "@codemirror/view";

/** Blocks that one line can't hold, so `- ` or `# ` stays plain text there. */
const BLOCKS = ["ATXHeading", "SetextHeading", "BulletList", "OrderedList", "TaskList", "Blockquote", "FencedCode", "IndentedCode", "HorizontalRule", "HTMLBlock", "LinkReference", "Table"];

export function markdownSupport(singleLine: boolean): Extension {
  if (singleLine) return markdown({ base: markdownLanguage, extensions: { remove: BLOCKS }, addKeymap: false });
  return [
    markdown({ base: markdownLanguage, addKeymap: false }),
    Prec.high(
      keymap.of([
        // Enter goes on with a list, and ends it from an empty item, instead of spacing its items out.
        { key: "Enter", run: insertNewlineContinueMarkupCommand({ nonTightLists: false }) },
        { key: "Backspace", run: deleteMarkupBackward },
      ]),
    ),
  ];
}
