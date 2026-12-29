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
});
