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
});
