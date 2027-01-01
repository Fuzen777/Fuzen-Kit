import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const STYLES_PATH = path.resolve("src/styles/styles.css");

describe("Shared 1C-C Scrollbar Styles (APPS-059)", () => {
  it("guards every scrollbar-width declaration behind @supports not selector(::-webkit-scrollbar)", () => {
    const css = fs.readFileSync(STYLES_PATH, "utf8");
    const lines = css.split(/\r?\n/);

    // Strip comments? Checking brace depth around @supports not selector(::-webkit-scrollbar).
    let inSupportsScrollbar = false;
    let supportsDepth = 0;
    let depth = 0;
    const unguarded: Array<{ line: number; text: string }> = [];

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]!;
      if (/@supports\s+not\s+selector\(\s*::-webkit-scrollbar\s*\)/.test(line)) {
        inSupportsScrollbar = true;
        supportsDepth = depth;
      }
      if (/scrollbar-(width|color)\s*:/.test(line) && !inSupportsScrollbar) {
        unguarded.push({ line: i + 1, text: line.trim() });
      }
      const opens = (line.match(/\{/g) ?? []).length;
      const closes = (line.match(/\}/g) ?? []).length;
      depth += opens - closes;
      if (inSupportsScrollbar && depth <= supportsDepth) {
        inSupportsScrollbar = false;
      }
    }

    expect(unguarded).toEqual([]);
  });

  it("covers .fui-scroll, [data-fui-scrollbars], all 5 internal containers, and transparent corner", () => {
    const css = fs.readFileSync(STYLES_PATH, "utf8");
    for (const selector of [
      ".fui-scroll",
      '[data-fui-scrollbars="true"]',
      ".fui-modal-body",
      ".fui-notif-drawer-list",
      ".fui-ip-body",
      ".fui-select-list",
      ".fui-menu-list",
    ]) {
      expect(css).toContain(`${selector}::-webkit-scrollbar`);
    }
    expect(css).toMatch(/::-webkit-scrollbar-corner\s*\{\s*background:\s*transparent;/);
    expect(css).toContain("width: 10px;");
    expect(css).toContain("border: 4px solid transparent;");
    expect(css).toContain("background-clip: content-box;");
  });

  it("gives every scrolling part of the Kit the shared scrollbar", () => {
    const css = fs.readFileSync(STYLES_PATH, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const components = ["src/react", "src/markdown", "src/markdown-editor"]
      .flatMap((folder) => fs.readdirSync(folder).map((file) => fs.readFileSync(path.join(folder, file), "utf8")))
      .join("\n");
    const scrolling = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , rules]) => /overflow(-[xy])?:[^;]*\b(auto|scroll)\b/.test(rules!))
      .flatMap(([, selectors]) => selectors!.split(",").map((selector) => selector.trim().split(/\s+/).at(-1)!));
    // A text area scrolls without being told to.
    const missing = [...new Set([...scrolling, ".fui-textarea"])].filter((selector) => {
      const hasClass = new RegExp(`\\b${selector.replace(".", "")} fui-scroll\\b`).test(components);
      const hasRule = css.includes(`${selector}::-webkit-scrollbar`) || new RegExp(`${selector} \\{\\s*&::-webkit-scrollbar`).test(css);
      return !hasClass && !hasRule;
    });
    expect(scrolling.length).toBeGreaterThan(5);
    expect(missing, "Add the fui-scroll class to these").toEqual([]);
  });

  it("gives code blocks in Markdown the same scrollbar as everything else", () => {
    const css = fs.readFileSync(STYLES_PATH, "utf8").replace(/\r\n/g, "\n");
    const block = css.slice(css.indexOf(".fui-markdown pre {\n  &::-webkit-scrollbar"));
    for (const part of ["::-webkit-scrollbar", ":hover::-webkit-scrollbar-track", "::-webkit-scrollbar-thumb", ":hover::-webkit-scrollbar-thumb", "::-webkit-scrollbar-thumb:hover"]) {
      const shared = css.slice(css.indexOf(`.fui-menu-list${part} {`)).match(/\{([^}]*)\}/)![1]!;
      const own = block.slice(block.indexOf(`&${part} {`)).match(/\{([^}]*)\}/)![1]!;
      expect(own.replace(/\s+/g, " "), part).toBe(shared.replace(/\s+/g, " "));
    }
  });
});
