import fs from "node:fs";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { MarkdownView, parseCallout, renderMarkdown, TEXT_COLORS, textColorTag, toExternalLink, toggleMarkdownTask } from "../src/markdown/index.js";

const MENTION = /(?<![A-Za-z0-9._%+-])@([A-Za-z0-9]+-\d+)(?![A-Za-z0-9-])/;

describe("renderMarkdown", () => {
  it("turns mentions into chips, except in code, emails and links", () => {
    const html = renderMarkdown("See @KOTO-014 and (@TSUN-002), not dev@KOTO-999.local, `@KOTO-015` or [@KOTO-017](https://a.test).\n\n```ts\n'@KOTO-016'\n```", { mentions: MENTION });
    expect([...html.matchAll(/data-mention="([^"]+)"/g)].map(([, id]) => id)).toEqual(["KOTO-014", "TSUN-002"]);
  });

  it("keeps the allowed tags and shows any other as written", () => {
    const html = renderMarkdown('<kbd class="fui-modal">Ctrl</kbd> <mark>m</mark> <u>u</u> H<sub>2</sub>O x<sup>2</sup> a<br>b <blink>old</blink>');
    for (const kept of ["<kbd>Ctrl</kbd>", "<mark>m</mark>", "<u>u</u>", "<sub>2</sub>", "<sup>2</sup>", "a<br>b"]) expect(html).toContain(kept);
    expect(html).toContain('<span class="fui-markdown-tag">&lt;blink&gt;</span>old<span class="fui-markdown-tag">&lt;/blink&gt;</span>');
    expect(html).not.toContain("fui-modal");
  });

  it("draws the palette's colors by name, and other colors as they are", () => {
    for (const color of TEXT_COLORS) expect(renderMarkdown(`${textColorTag(color)}text</span>`)).toContain(`data-color="${color.id}">text</span>`);
    expect(renderMarkdown('<span style="color:RED">a</span>')).toContain('<span style="color: RED">a</span>');
  });

  it("allows a style only when it is a color", () => {
    const html = renderMarkdown('<span style="position: fixed; inset: 0; color: red">a</span> <mark>b</mark>');
    expect(html).not.toMatch(/<span style/);
    expect(html).toContain('a<span class="fui-markdown-tag">&lt;/span&gt;</span>');
    expect(html).toContain("<mark>b</mark>");
    expect(renderMarkdown('<span style="color: url(https://a.test)">a</span>')).not.toMatch(/<span style/);
  });

  it("matches each closing tag with the one it closes", () => {
    expect(renderMarkdown('<span id="x">a <span style="color: #dc4c4c">b</span> c</span>')).toBe(
      '<p><span class="fui-markdown-tag">&lt;span id="x"&gt;</span>a <span class="fui-text-color" data-color="red">b</span> c<span class="fui-markdown-tag">&lt;/span&gt;</span></p>\n',
    );
  });

  it.each([
    "<script>alert(1)</script>",
    '<div style="position:fixed;inset:0">x</div>',
    '<img src="https://a.test/x.png" onerror="alert(1)">',
    '<form action="https://a.test"><input name="q"><button>go</button></form>',
    "<iframe src='https://a.test'></iframe>",
    "<style>body{display:none}</style>",
    '<a href="javascript:alert(1)">x</a>',
    "<svg onload=alert(1)>",
    '<details ontoggle="alert(1)" open><summary onclick="alert(1)">x</summary></details>',
    "[x](javascript:alert(1)) ![x](javascript:alert(1)) [y](data:text/html,x) [z](//a.test)",
    "<mark onmouseover=alert(1)>x</mark>",
    "```x\" onclick=\"alert(1)\ncode\n```",
  ])("leaves nothing that can run or cover the page: %s", (markdown) => {
    const page = document.createElement("div");
    page.innerHTML = renderMarkdown(markdown, { canOpenPaths: true });
    expect(page.querySelector("script, style, iframe, form, svg, input, button, [style]")).toBeNull();
    for (const element of page.querySelectorAll("*")) {
      for (const { name, value } of element.attributes) {
        expect(name).not.toMatch(/^on/);
        expect(value).not.toMatch(/^\s*(javascript|data):/i);
      }
    }
  });

  it("keeps foldable sections, and hides comments", () => {
    const html = renderMarkdown("<details open>\n<summary>More</summary>\n\n**Inside**\n\n</details>\n\n<!-- icon: star --> Text");
    expect(html).toMatch(/<details class="fui-markdown-fold" open[^>]*>\s*<summary>More<\/summary>/);
    expect(html).toContain("<strong>Inside</strong>");
    expect(html).not.toContain("icon: star");
  });

  it("renders callouts with their icon, folded or on one line", () => {
    const html = renderMarkdown("> [!note]- Technical Details\n> - [ ] Inside\n\n> [!tip] **Now:** ready\n\n> [!tldr]\n> Short");
    expect(html).toContain('<details class="fui-callout" data-tone="info"><summary');
    expect(html).toContain('<div class="fui-callout" data-tone="success" data-inline="true">');
    expect(html).toContain("<strong>Now:</strong>");
    expect(html).toContain(">TL;DR</span>");
    expect(html).toMatch(/<svg[^>]*viewBox="0 0 24 24"/);
    expect(parseCallout("[!warning]+ Heads Up\nBody")).toEqual({ kind: "warning", title: "Heads Up", folded: false, body: "Body" });
    expect(parseCallout("Just a quote")).toBeNull();
  });

  it("keeps column alignment, list numbers and line breaks", () => {
    const html = renderMarkdown("| A | B |\n| :-: | --: |\n| 1 | 2 |\n\n3. three\n\none\ntwo");
    expect(html).toContain('<div class="fui-markdown-table fui-scroll"><table>');
    expect(html).toContain('<th align="center">A</th>');
    expect(html).toContain('<td align="right">2</td>');
    expect(html).toContain('<ol start="3">');
    expect(html).toContain("one<br>two");
  });

  it("shows special characters as written", () => {
    expect(renderMarkdown("a < b && c > d, AT&T, `<b>`, \\<i>")).toContain("a &lt; b &amp;&amp; c &gt; d, AT&amp;T, <code>&lt;b&gt;</code>, &lt;i&gt;");
  });
});

describe("text colors", () => {
  const css = fs.readFileSync("src/styles/styles.css", "utf8");
  const luminance = (hex: string) => {
    const [red, green, blue] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const contrast = (first: string, second: string) => {
    const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
    return (light + 0.05) / (dark + 0.05);
  };

  it.each(TEXT_COLORS)("$name has its rule and reads well in both themes", ({ id, dark, light }) => {
    expect(css).toContain(`.fui-text-color[data-color="${id}"] { color: light-dark(${light}, ${dark}); }`);
    for (const background of ["#0c0c0c", "#161616", "#090909"]) expect(contrast(dark, background)).toBeGreaterThanOrEqual(4.5);
    for (const background of ["#ffffff", "#fafafa", "#f3f3f3"]) expect(contrast(light, background)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("toggleMarkdownTask", () => {
  const text = "- [ ] one\r\n```\n- [ ] code\n```\n> - [x] quoted\n1. [ ] numbered\n- [ ]\n  - [X] nested";

  it("changes one item and nothing else", () => {
    expect(toggleMarkdownTask(text, 0)).toBe(text.replace("[ ] one", "[x] one"));
    expect(toggleMarkdownTask(text, 1)).toBe(text.replace("[x] quoted", "[ ] quoted"));
    expect(toggleMarkdownTask(text, 3)).toBe(text.replace("[X] nested", "[ ] nested"));
    expect(toggleMarkdownTask(text, 9)).toBe(text);
  });

  it("counts items the way they are drawn", () => {
    for (const markdown of [text, "> [!note] T\n> - [ ] a\n\n- [ ] b", "- [ ] a\n\n  ```\n  - [ ] no\n  ```\n\n- [x] b", "* [ ] a\n+ [x] b\n\n~~~~\n~~~\n- [ ] no\n~~~~\n- [ ] c"]) {
      const count = [...renderMarkdown(markdown).matchAll(/data-task=/g)].length;
      expect(count).toBeGreaterThan(1);
      expect(toggleMarkdownTask(markdown, count - 1)).not.toBe(markdown);
      expect(toggleMarkdownTask(markdown, count)).toBe(markdown);
    }
  });
});

it("opens only web and mail addresses outside the app", () => {
  expect(toExternalLink("www.a.test/x")).toBe("https://www.a.test/x");
  expect(toExternalLink("mailto:me@a.test")).toBe("mailto:me@a.test");
  for (const href of ["javascript:alert(1)", "file:///c:/x", "x.md", "https://a b", "mailto:", ""]) expect(toExternalLink(href)).toBeNull();
});

describe("MarkdownView", () => {
  it("checks an item, and keeps the focus and what was unfolded", () => {
    function Host() {
      const [text, setText] = useState("> [!note]- More\n> Hidden\n\n- [ ] one\n- [ ] two");
      return <MarkdownView value={text} onChange={setText} />;
    }
    const { container } = render(<Host />);
    container.querySelector("details")!.open = true;
    const second = screen.getAllByRole("checkbox")[1];
    second.focus();
    fireEvent.click(second);
    const after = screen.getAllByRole("checkbox");
    expect(after.map((box) => (box as HTMLInputElement).checked)).toEqual([false, true]);
    expect(after[1]).toHaveFocus();
    expect(container.querySelector("details")!.open).toBe(true);
  });

  it("leaves the boxes alone when the text can't change", () => {
    render(<MarkdownView value="- [ ] one" />);
    expect(screen.getByRole("checkbox")).toBeDisabled();
  });

  it("hands links and mentions to the app, and never leaves the page", () => {
    const calls = { link: vi.fn(), anchor: vi.fn(), path: vi.fn(), mention: vi.fn(), hover: vi.fn() };
    render(
      <MarkdownView value="[web](https://a.test) [down](#The-End) [file](docs/a.md) @KOMA-1" mentions={MENTION} onOpenLink={calls.link} onOpenAnchor={calls.anchor} onOpenPath={calls.path} onOpenMention={calls.mention} onHoverMention={calls.hover} />,
    );
    for (const name of ["web", "down", "file"]) expect(fireEvent.click(screen.getByRole("link", { name }))).toBe(false);
    expect(calls.link).toHaveBeenCalledWith("https://a.test");
    expect(calls.anchor).toHaveBeenCalledWith("The-End");
    expect(calls.path).toHaveBeenCalledWith("docs/a.md");
    const chip = screen.getByRole("button", { name: "@KOMA-1" });
    fireEvent.mouseOver(chip);
    expect(calls.hover).toHaveBeenLastCalledWith({ id: "KOMA-1", element: chip });
    fireEvent.click(chip);
    expect(calls.mention).toHaveBeenCalledWith("KOMA-1");
    expect(calls.hover).toHaveBeenLastCalledWith(null);
  });

  it("shows a path as text when the app can't open files", () => {
    render(<MarkdownView value="[file](docs/a.md)" />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("file")).toHaveAttribute("data-tooltip", "docs/a.md");
  });

  it("loads Mermaid only for a diagram, and says why one can't be drawn", async () => {
    const draw = vi.fn(async (_id: string, source: string) => {
      if (source.includes("broken")) throw new Error("Parse error");
      return { svg: '<svg viewBox="0 0 1 1"><script>alert(1)</script><text>Drawn</text></svg>' };
    });
    const loadMermaid = vi.fn(async () => ({ default: { initialize: vi.fn(), render: draw } }));
    const { container, rerender } = render(<MarkdownView value="no diagram" loadMermaid={loadMermaid} />);
    expect(loadMermaid).not.toHaveBeenCalled();
    rerender(<MarkdownView value={"```mermaid\nflowchart LR\n  A --> B\n```\n\n```mermaid\nbroken\n```"} loadMermaid={loadMermaid} />);
    await waitFor(() => expect(container.querySelector(".fui-diagram > svg text")).toHaveTextContent("Drawn"));
    expect(container.querySelector("script")).toBeNull();
    await waitFor(() => expect(container.querySelector(".fui-diagram-problem")).toHaveTextContent("This diagram can't be drawn: Parse error"));
    expect(container.querySelector(".fui-diagram pre")).toHaveTextContent("broken");
    await act(async () => {});
  });

  it("shows what the app gives for an empty text", () => {
    render(<MarkdownView value={"  \n"} empty="Nothing Yet" />);
    expect(screen.getByText("Nothing Yet")).toBeInTheDocument();
  });
});
