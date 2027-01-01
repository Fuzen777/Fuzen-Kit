import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** Line of the first closing brace without an opening one, or of a rule left open; null when balanced. */
function findUnbalancedLine(css: string): number | null {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
  const openLines: number[] = [];
  for (const [index, line] of withoutComments.split("\n").entries()) {
    for (const character of line) {
      if (character === "{") {
        openLines.push(index + 1);
      } else if (character === "}" && openLines.pop() === undefined) {
        return index + 1;
      }
    }
  }
  return openLines[0] ?? null;
}

describe("styles.css", () => {
  // Browsers skip over a stray brace, but apps that build the file with Tailwind stop on it.
  it("closes every rule it opens, and nothing else", () => {
    expect(findUnbalancedLine("a {}\n/* } */\n}")).toBe(3);
    expect(findUnbalancedLine("a {\n b {}\n")).toBe(1);
    const css = fs.readFileSync(path.resolve("src/styles/styles.css"), "utf8");
    expect(findUnbalancedLine(css)).toBeNull();
  });

  // A bare :has() can match any element, so the browser checks the whole page again after each change (APPS-209).
  it("never starts a selector with a bare :has()", () => {
    const css = fs.readFileSync(path.resolve("src/styles/styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css.match(/^\s*\*?:has\(/gm)).toBeNull();
  });

  // Tailwind v4's LightningCSS only emits `--lightningcss-light`/`--lightningcss-dark` when CSS declares `color-scheme`.
  it("declares default color-scheme and data-theme overrides for light-dark() tokens", () => {
    const css = fs.readFileSync(path.resolve("src/styles/styles.css"), "utf8");
    expect(css).toMatch(/:root\s*\{[^}]*color-scheme:\s*light dark;/);
    expect(css).toMatch(/:root\[data-theme="dark"\]\s*\{[^}]*color-scheme:\s*dark;/);
    expect(css).toMatch(/:root\[data-theme="light"\]\s*\{[^}]*color-scheme:\s*light;/);
    expect(css).toMatch(/:root\[data-theme="auto"\]\s*\{[^}]*color-scheme:\s*light dark;/);
  });

  // Shimmer backgrounds must shift by an exact multiple of their tile width so the loop never snaps backward.
  it("keeps fui-shimmer-sweep periodic with 200% background-size on skeleton and shimmer text", () => {
    const css = fs.readFileSync(path.resolve("src/styles/styles.css"), "utf8");
    expect(css).toMatch(/\.fui-shimmer-text\s*\{[^}]*background-size:\s*200%\s+100%;/);
    expect(css).toMatch(/\.fui-skeleton\s*\{[^}]*background-size:\s*200%\s+100%;/);
    expect(css).toMatch(
      /@keyframes fui-shimmer-sweep\s*\{\s*0%\s*\{\s*background-position:\s*200%\s+0;\s*\}\s*100%\s*\{\s*background-position:\s*0%\s+0;\s*\}\s*\}/,
    );
  });
});
