// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { CODE_LANGUAGES, findCodeLanguage, highlightCode, nameCodeLanguage, tokenizeCode } from "../src/markdown/highlight.js";

const textOf = (lines: string[]) => {
  const element = document.createElement("div");
  return lines.map((line) => ((element.innerHTML = line), element.textContent)).join("\n");
};

const SAMPLES: Record<string, string> = {
  ts: '/* two\nlines */\nconst a: number = 1 < 2 ? `x ${b} & "y"` : \'z\';\n\n',
  powershell: "# Note\nGet-ChildItem -Path $root | Where-Object { $_.Length -gt 1KB }",
  md: "# Title\n\n**bold** and *slanted* `code` [a](https://b.test)\n> quote",
  html: '<a href="x">A &amp; B</a><!-- c -->',
  python: 'def f(x):\n    """Two\n    lines"""\n    return x',
  bat: "@echo off\nset A=1",
};

describe("code colors", () => {
  it("never changes the code", () => {
    for (const [language, code] of Object.entries(SAMPLES)) expect(textOf(highlightCode(code, language)), language).toBe(code);
    expect(textOf(highlightCode("<script>alert(1)</script>", "nothing-known"))).toBe("<script>alert(1)</script>");
  });

  it("keeps a color over several lines, and escapes everything", () => {
    const lines = highlightCode(SAMPLES.ts, "ts");
    expect(lines[0]).toBe('<span class="fui-code-comment">/* two</span>');
    expect(lines[1]).toBe('<span class="fui-code-comment">lines */</span>');
    expect(lines[2]).toContain("1</span> &lt; ");
  });

  it("colors every language that can be chosen, except diagrams", () => {
    for (const { id } of CODE_LANGUAGES) if (id !== "mermaid") expect(() => tokenizeCode("a = 1", id), id).not.toThrow();
    expect(tokenizeCode("graph LR", "mermaid")).toEqual([]);
  });

  it("knows a language by its other names and by a file's extension", () => {
    expect(findCodeLanguage("TypeScript")?.id).toBe("ts");
    expect(findCodeLanguage("yml")?.label).toBe("YAML");
    expect(nameCodeLanguage("")).toBe("Plain Text");
    expect(nameCodeLanguage("ps1")).toBe("PowerShell");
    expect(nameCodeLanguage("Brainfuck")).toBe("Brainfuck");
  });
});
