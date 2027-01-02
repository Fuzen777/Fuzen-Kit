import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { TEXT_COLORS, textColorTag } from "../src/markdown/index.js";
import { clearFormatting, insertTable, isNewLine, linkSelection, listApplied, setCallout, setCodeLanguage, setTextColor, toggleCalloutFold, toggleCodeBlock, toggleHighlight, toggleInline, toggleLines, toggleLink, toggleQuote, toggleTag, unwrapCallout, type Edit } from "../src/markdown-editor/edits.js";
import { findCodeBlock, readCode } from "../src/markdown-editor/blocks.js";
import { markdownSupport } from "../src/markdown-editor/language.js";
import { applyToOriginal, minimalChange, toEditorText } from "../src/markdown-editor/lineEndings.js";
import { alignOf, cellText, deleteColumn, deleteRow, insertColumns, insertRows, moveColumn, moveRow, readTable, setAlign, setCell, writeTable } from "../src/markdown-editor/table.js";

/** `«` and `»` mark what is selected, `¦` a cursor. */
function read(marked: string, singleLine = false): EditorState {
  const cursor = marked.indexOf("¦");
  const from = cursor >= 0 ? cursor : marked.indexOf("«");
  const to = cursor >= 0 ? cursor : marked.indexOf("»") - 1;
  const state = EditorState.create({ doc: marked.replace(/[«»¦]/g, ""), selection: { anchor: from, head: to }, extensions: [markdownSupport(singleLine)] });
  ensureSyntaxTree(state, state.doc.length, 5000);
  return state;
}
function write(state: EditorState): string {
  const { from, to } = state.selection.main;
  const text = state.doc.toString();
  return from === to ? `${text.slice(0, from)}¦${text.slice(from)}` : `${text.slice(0, from)}«${text.slice(from, to)}»${text.slice(to)}`;
}
function run(marked: string, ...edits: Edit[]): string {
  let state = read(marked);
  for (const edit of edits) {
    const change = edit(state);
    if (change) state = state.update(change).state;
    ensureSyntaxTree(state, state.doc.length, 5000);
  }
  return write(state);
}

const red = textColorTag(TEXT_COLORS[0]);
const blue = textColorTag(TEXT_COLORS[8]);

describe("inline formatting", () => {
  it.each([
    ["a «word» b", "bold", "a **«word»** b"],
    ["a «word »b", "bold", "a **«word»** b"],
    ["a **«word»** b", "bold", "a «word» b"],
    ["a **wo¦rd** b", "bold", "a wo¦rd b"],
    ["a **big «word»** b", "bold", "a big «word» b"],
    ["a ¦", "italic", "a *¦*"],
    ["a **¦**", "bold", "a ¦"],
    ["«one **two** three»", "bold", "**«one two three»**"],
    ["one «two **three» four**", "bold", "one **«two three» four**"],
    ["**«word»**", "italic", "***«word»***"],
    ["- [ ] «one\n- two»", "strike", "- [ ] ~~«one~~\n- ~~two»~~"],
    ["> # «Title»", "code", "> # `«Title»`"],
  ] as const)("%s, %s", (before, format, after) => {
    expect(run(before, toggleInline(format))).toBe(after);
  });

  it("comes back to the same text when toggled twice", () => {
    for (const text of ["a «word» b", "- «one\n- two»", "x *«y»* z", "«a\n\nb»"]) expect(run(text, toggleInline("bold"), toggleInline("bold"))).toBe(text);
  });
});

describe("text color and highlight", () => {
  it.each([
    ["a «word» b", red, `a ${red}«word»</span> b`],
    [`a ${red}«word»</span> b`, blue, `a ${blue}«word»</span> b`],
    [`a ${red}«word»</span> b`, null, "a «word» b"],
    [`a ${red}one «two» three</span> b`, null, `a ${red}one </span>«two»${red} three</span> b`],
    [`a ${red}one «two» three</span> b`, blue, `a ${red}one </span>${blue}«two»</span>${red} three</span> b`],
    [`«a ${red}one» two</span>`, blue, `${blue}«a one»</span>${red} two</span>`],
    [`${red}one «two</span> b»`, blue, `${red}one </span>${blue}«two b»</span>`],
    [`${red}wo¦rd</span>`, blue, `${blue}wo¦rd</span>`],
    [`${red}wo¦rd</span>`, null, "wo¦rd"],
    ["a ¦", red, `a ${red}¦</span>`],
    ["- «one\n- two»", red, `- ${red}«one</span>\n- ${red}two»</span>`],
  ])("%s, %s", (before, open, after) => {
    expect(run(before, setTextColor(open))).toBe(after);
  });

  it("highlights and back", () => {
    expect(run("a «word» b", toggleHighlight)).toBe("a <mark>«word»</mark> b");
    expect(run("a <mark>«word»</mark> b", toggleHighlight)).toBe("a «word» b");
  });
});

describe("other text styles", () => {
  it.each([
    ["a «word» b", toggleTag("underline"), "a <u>«word»</u> b"],
    ["a <u>wo¦rd</u> b", toggleTag("underline"), "a wo¦rd b"],
    ["H<sup>«2»</sup>O", toggleTag("sub"), "H<sub>«2»</sub>O"],
    ["«Ctrl»", toggleTag("key"), "<kbd>«Ctrl»</kbd>"],
    [`a **b** ${red}<u>c</u></span> \`d\` [e](https://e.test)`.replace(/^/, "«") + "»", clearFormatting, "«a b c d [e](https://e.test)»"],
    ["**one «two» three**", clearFormatting, "**one** «two» **three**"],
    ["***one «two»***", clearFormatting, "***one*** «two»"],
    ["plain «text»", clearFormatting, "plain «text»"],
  ] as const)("%s", (before, edit, after) => {
    expect(run(before, edit)).toBe(after);
  });

  it("makes a link of the text an address is pasted over", () => {
    const paste = (marked: string, pasted: string) => {
      const state = read(marked);
      const change = linkSelection(state, pasted);
      return change && write(state.update(change).state);
    };
    expect(paste("see «the guide» now", " https://a.test/b ")).toBe("see [the guide](https://a.test/b)¦ now");
    for (const [marked, pasted] of [["see «the guide»", "other text"], ["«https://b.test»", "https://a.test"], ["see¦", "https://a.test"], ["`«code»`", "https://a.test"], ["```\n«code»\n```", "https://a.test"]]) expect(paste(marked, pasted), marked).toBeNull();
  });
});

describe("callouts and code blocks", () => {
  it("reads code without what is around it", () => {
    for (const marked of ["> - a\n>   ```js\n>   one¦\n>     two\n>\n>   ```", "```js\none¦\n  two\n\n```"]) {
      const state = read(marked);
      expect(readCode(state, findCodeBlock(state)!)).toBe("one\n  two\n");
    }
  });

  it.each([
    ["a\n\n¦", setCallout("tip"), "a\n\n> [!tip]\n> ¦"],
    ["¦", setCallout("note", true), "> [!note]-\n> ¦"],
    ["«one\ntwo»", setCallout("warning"), "> [!warning]\n> one\n> two¦"],
    ["> [!note]- My Title\n> te¦xt", setCallout("bug"), "> [!bug]- My Title\n> te¦xt"],
    ["> [!note] Note\n> te¦xt", setCallout("tip"), "> [!tip]\n> te¦xt"],
    ["> [!note|left]Title\n> te¦xt", setCallout("tip"), "> [!tip] Title\n> te¦xt"],
    ["> [!note] Title\n> te¦xt", toggleCalloutFold, "> [!note]- Title\n> te¦xt"],
    ["> [!note]- Title\n> te¦xt", toggleCalloutFold, "> [!note] Title\n> te¦xt"],
    ["> [!note] Title\n> te¦xt\n> - a", unwrapCallout, "Title\nte¦xt\n- a"],
    ["> [!note]\n> te¦xt", unwrapCallout, "te¦xt"],
    ["> [!note] A\n> > [!tip] B\n> > te¦xt", unwrapCallout, "> [!note] A\n> B\n> te¦xt"],
    ["> [!note] A\n> text\n> ¦", toggleCodeBlock, "> [!note] A\n> text\n> ```\n> ¦\n> ```"],
    ["> [!note] A\n> ```\n> co¦de\n> ```", toggleCodeBlock, "> [!note] A\n> co¦de"],
    ["- a\n  ```js\n  co¦de\n    more\n  ```", toggleCodeBlock, "- a\n  co¦de\n    more"],
    ["> [!note] A\n> text¦\n> more", insertTable, "> [!note] A\n> text\n> \n> ¦| Column 1 | Column 2 |\n> | --- | --- |\n> |  |  |\n> \n> more"],
    ["```js title\nco¦de\n```", setCodeLanguage("ts", 12), "```ts title\nco¦de\n```"],
    ["```\nco¦de\n```", setCodeLanguage("ts", 5), "```ts\nco¦de\n```"],
  ] as const)("%s", (before, edit, after) => {
    expect(run(before, edit)).toBe(after);
  });
});

describe("lines and blocks", () => {
  it.each([
    ["tit¦le", toggleLines("heading", 2), "## tit¦le"],
    ["## tit¦le", toggleLines("heading", 2), "tit¦le"],
    ["# tit¦le", toggleLines("heading", 3), "### tit¦le"],
    ["«one\n\ntwo»", toggleLines("numbered"), "1. «one\n\n2. two»"],
    ["- «one\n- two»", toggleLines("checklist"), "- [ ] «one\n- [ ] two»"],
    ["- [x] o¦ne", toggleLines("bullet"), "- o¦ne"],
    ["> o¦ne", toggleLines("bullet"), "> - o¦ne"],
    ["¦", toggleLines("bullet"), "- ¦"],
    ["«one\ntwo»", toggleQuote, "> «one\n> two»"],
    ["> «one\n> two»", toggleQuote, "«one\ntwo»"],
    ["«one\ntwo»", toggleCodeBlock, "```\n«one\ntwo»\n```"],
    ["```js\no¦ne\n```", toggleCodeBlock, "o¦ne"],
    ["¦", toggleCodeBlock, "```\n¦\n```"],
    ["«a ```` b»", toggleCodeBlock, "`````\n«a ```` b»\n`````"],
    ["text¦\nnext", insertTable, "text\n\n¦| Column 1 | Column 2 |\n| --- | --- |\n|  |  |\n\nnext"],
    ["«word»", toggleLink, "[word](«https://»)"],
    ["«https://a.test»", toggleLink, "[«Link»](https://a.test)"],
    ["[wo¦rd](https://a.test)", toggleLink, "wo¦rd"],
  ] as const)("%s", (before, edit, after) => {
    expect(run(before, edit)).toBe(after);
  });

  it("says what is applied", () => {
    expect([...listApplied(read("> - [ ] **«word»**"))].sort()).toEqual(["bold", "checklist", "quote"]);
    expect([...listApplied(read(`## ${red}wo¦rd</span>`))].sort()).toEqual(["color", "heading", "heading-2"]);
    expect([...listApplied(read("```\n# no¦t\n```"))]).toEqual(["codeblock"]);
    expect([...listApplied(read("«**a** b»"))]).toEqual([]);
  });

  it("knows a new line", () => {
    expect(isNewLine(read("a\n\n¦"))).toBe(true);
    expect(isNewLine(read("a\n/¦"), "/")).toBe(true);
    for (const text of ["a¦", "- ¦", "```\n¦\n```", "# ¦"]) expect(isNewLine(read(text)), text).toBe(false);
  });
});

describe("tables", () => {
  const text = "| Name   | Size |\n|:-------|-----:|\n| a \\| b | `1`  |\n| only\nc | d | extra |";
  const table = readTable(text)!;

  it("writes back exactly what it read", () => {
    for (const sample of [text, "a | b\n- | -\n1 | 2", "  | a |\n  | --- |", "|a|b|\n|---|:-:|\n||x|  "]) expect(writeTable(readTable(sample)!)).toBe(sample);
    expect(readTable("| a | b |\n| --- |")).toBeNull();
    expect(readTable("| a |")).toBeNull();
  });

  it("changes one cell and nothing else", () => {
    expect(cellText(table, 1, 0)).toBe("a | b");
    expect(writeTable(setCell(table, 1, 1, "22"))).toBe(text.replace("| `1`  |", "| 22   |"));
    expect(writeTable(setCell(table, 1, 0, "x|y"))).toBe(text.replace("a \\| b", "x\\|y"));
    expect(writeTable(setCell(table, 2, 1, "new"))).toBe(text.replace("| only\n", "| only| new \n"));
    expect(writeTable(setCell(table, 1, 0, cellText(table, 1, 0)))).toBe(text);
  });

  it("adds, moves, aligns and deletes", () => {
    const small = readTable("| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |")!;
    expect(writeTable(insertRows(small, 2, 2))).toBe("| a | b |\n| --- | --- |\n| 1 | 2 |\n|  |  |\n|  |  |\n| 3 | 4 |");
    expect(writeTable(insertColumns(small, 1))).toBe("| a |  | b |\n| --- | --- | --- |\n| 1 |  | 2 |\n| 3 |  | 4 |");
    expect(writeTable(moveRow(small, 1, 2))).toContain("| 3 | 4 |\n| 1 | 2 |");
    expect(writeTable(moveColumn(small, 0, 1))).toBe("| b | a |\n| --- | --- |\n| 2 | 1 |\n| 4 | 3 |");
    expect(writeTable(deleteRow(small, 1))).not.toContain("| 1 | 2 |");
    expect(writeTable(deleteColumn(small, 0))).toBe("| b |\n| --- |\n| 2 |\n| 4 |");
    const centered = setAlign(small, 1, "center");
    expect(writeTable(centered)).toContain("| --- | :---: |");
    expect([alignOf(centered, 0), alignOf(centered, 1), alignOf(table, 0), alignOf(table, 1)]).toEqual([null, "center", "left", "right"]);
    expect(writeTable(setAlign(centered, 1, null))).toBe(writeTable(small));
  });
});

describe("line endings", () => {
  const original = "one\r\ntwo\nthree\r\n\r\nfour";
  const change = (changes: Parameters<EditorState["changes"]>[0]) => applyToOriginal(original, EditorState.create({ doc: toEditorText(original) }).changes(changes));

  it("keeps each line's own ending", () => {
    expect(change([])).toBe(original);
    expect(change({ from: 4, insert: "X" })).toBe("one\r\nXtwo\nthree\r\n\r\nfour");
    expect(change([{ from: 0, insert: "A\nB " }, { from: 19, insert: "!" }])).toBe("A\r\nB one\r\ntwo\nthree\r\n\r\nfour!");
    expect(change({ from: 3, to: 4 })).toBe("onetwo\nthree\r\n\r\nfour");
    expect(change({ from: 0, to: 19, insert: "" })).toBe("");
  });

  it("finds the smallest change", () => {
    expect(minimalChange("abcabc", "abcXabc")).toEqual({ from: 3, to: 3, insert: "X" });
    expect(minimalChange("aaa", "aa")).toEqual({ from: 2, to: 3, insert: "" });
    expect(minimalChange("same", "same")).toBeNull();
  });
});
