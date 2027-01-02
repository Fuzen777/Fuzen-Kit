import { expect, test, type Page } from "@playwright/test";

test.setTimeout(20_000);

async function open(page: Page, query: Record<string, string> = {}) {
  await page.goto(`/tests/browser/markdown-editor-harness.html?${new URLSearchParams(query)}`);
  await expect(page.locator(".cm-content")).toBeVisible();
}

const text = (page: Page) => page.evaluate(() => window.text);
const calls = (page: Page) => page.evaluate(() => window.calls);
const active = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "");
const menuItem = (page: Page, name: string | RegExp) => page.locator(".fui-menu-item").filter({ hasText: name });

const TABLE = "| Backup | Size |\n| --- | ---: |\n| Hourly | **3 MB** |\n| Daily | 48 MB |";

test("the hover toolbar formats the selected text, and Undo brings it back", async ({ page }) => {
  await open(page, { text: "Some words here", toolbar: "hover" });
  await page.locator(".cm-line").dblclick({ position: { x: 15, y: 10 } });
  const bar = page.locator(".fui-mde-hover");
  await bar.getByRole("button", { name: "Bold" }).click();
  await expect.poll(() => text(page)).toBe("**Some** words here");
  await page.keyboard.press("Control+b");
  await bar.getByRole("button", { name: "Choose a Color" }).click();
  await page.getByRole("button", { name: "Blue", exact: true }).click();
  await expect.poll(() => text(page)).toBe('<span style="color: #3d7be6">Some</span> words here');
  await expect.poll(() => active(page)).toBe("Text");
  await page.keyboard.press("Control+z");
  await expect.poll(() => text(page)).toBe("Some words here");
});

test("a tag goes away whole with Backspace", async ({ page }) => {
  await open(page, { text: "a <mark>b</mark>" });
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+Home");
  for (let step = 0; step < 3; step += 1) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Backspace");
  await expect.poll(() => text(page)).toBe("a b");
});

test("a table is edited in place, and only what changes is rewritten", async ({ page }) => {
  await open(page, { text: `Before\n\n${TABLE}\n\nAfter` });
  await page.locator("td", { hasText: "Hourly" }).click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Every Hour");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Control+a");
  await page.locator(".fui-mde-hover").getByRole("button", { name: "Bold" }).click();
  await page.keyboard.press("Enter");
  await expect.poll(() => text(page)).toBe(`Before\n\n${TABLE.replace("Hourly | **3 MB**", "Every Hour | 3 MB")}\n\nAfter`);
  expect(await active(page)).toBe("Row 2, Column 2");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Weekly");
  await page.keyboard.press("Control+Enter");
  await page.keyboard.type("Monthly");
  await page.keyboard.press("Escape");
  await expect.poll(() => text(page)).toContain("| Daily | 48 MB |\n| Weekly |  |\n| Monthly |  |\n\nAfter");
});

test("the + bar stays while the pointer goes to it, and adds several when dragged", async ({ page }) => {
  await open(page, { text: TABLE });
  const box = (await page.locator(".fui-mde-table table").boundingBox())!;
  const bar = page.locator('.fui-mde-table-end[data-axis="row"]');
  await page.mouse.move(box.x + 80, box.y + box.height - 10);
  for (let step = 0; step < 20; step += 1) {
    await page.mouse.move(box.x + 80, box.y + box.height - 10 + step);
    await expect(bar).toHaveAttribute("data-shown", "");
  }
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + box.height + 75, { steps: 5 });
  await expect(bar).toHaveText("+3");
  await page.mouse.up();
  await expect(page.locator("tbody tr")).toHaveCount(5);
});

test("the toolbar goes when a cell is left for another field", async ({ page }) => {
  await open(page, { text: TABLE });
  await page.locator("td").last().click();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  await page.locator("td").first().click({ button: "right" });
  await expect(page.locator(".fui-menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".fui-mde-fixed")).toBeVisible();
  await page.getByLabel("After").click();
  await expect(page.locator(".fui-mde-fixed")).toHaveCount(0);
});

test("a menu moves and aligns columns, and shows the Markdown", async ({ page }) => {
  await open(page, { text: TABLE });
  await page.locator("th").nth(1).click({ button: "right" });
  await menuItem(page, "Move Left").click();
  await expect.poll(() => text(page)).toContain("| Size | Backup |\n| ---: | --- |\n| **3 MB** | Hourly |");
  expect(await active(page)).toBe("Header of Column 1");
  await page.locator("td").first().click({ button: "right" });
  await menuItem(page, "Edit Markdown").click();
  await expect(page.locator(".fui-mde-table")).toHaveCount(0);
});

test("a new line offers what to insert, with + and with /", async ({ page }) => {
  await open(page, { text: "Start\n" });
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.getByRole("button", { name: "Insert", exact: true }).click();
  await expect(page.locator(".fui-mde-fixed")).toBeVisible();
  await page.keyboard.type("numbered");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Insert", exact: true })).toHaveCount(0);
  await page.keyboard.type("one");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  await expect(page.locator(".fui-menu input")).toBeFocused();
  await page.keyboard.type("table");
  await page.keyboard.press("Enter");
  await expect.poll(() => active(page)).toBe("Header of Column 1");
  await page.keyboard.press("Escape");
  await page.keyboard.type("after");
  await expect.poll(() => text(page)).toMatch(/^Start\n1\. one\n\n\| Column 1 \| Column 2 \|\n\| --- \| --- \|\n\| {2}\| {2}\|\n\nafter$/);
});

test("the keyboard reaches the toolbar and comes back", async ({ page }) => {
  await open(page, { text: "word" });
  await page.locator(".cm-content").click();
  await page.keyboard.press("Alt+F10");
  expect(await active(page)).toBe("Heading");
  await page.keyboard.press("ArrowRight");
  expect(await active(page)).toBe("Bullet List");
  await page.keyboard.press("Escape");
  expect(await active(page)).toBe("Text");
  await page.getByLabel("After").click();
  await expect(page.locator(".fui-mde-fixed")).toHaveCount(0);
  await expect.poll(() => calls(page)).toEqual(["focus", "blur"]);
});

test("mentions are offered, and links only open with Ctrl", async ({ page }) => {
  await open(page, { text: "See [this](https://a.test) " });
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("@ko");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect.poll(() => text(page)).toBe("See [this](https://a.test) @KOMA-34 ");
  await page.locator(".fui-mde-link").click({ modifiers: ["Control"] });
  await page.locator(".fui-mention").click({ modifiers: ["Control"] });
  expect(await calls(page)).toEqual(["focus", "link https://a.test", "mention KOMA-34"]);
});

test("a click lands on the line it is on, below callouts and in an open one", async ({ page }) => {
  await open(page, { grows: "1", text: "> [!tip] One\n> Text\n\n> [!note]- Folded\n> Alpha\n> Beta\n\n```js\nfirst()\nsecond()\n```\n\n| A |\n| --- |\n| 1 |\n\nEnd" });
  const typeIn = async (line: string) => {
    await page.locator(".cm-line", { hasText: line }).click();
    await page.keyboard.press("End");
    await page.keyboard.type("!");
  };
  await typeIn("first()");
  await typeIn("End");
  await page.locator(".fui-callout", { hasText: "Folded" }).click();
  await typeIn("Alpha");
  await typeIn("Beta");
  await expect.poll(() => text(page)).toBe("> [!tip] One\n> Text\n\n> [!note]- Folded\n> Alpha!\n> Beta!\n\n```js\nfirst()!\nsecond()\n```\n\n| A |\n| --- |\n| 1 |\n\nEnd!");
});

test("the first letter of a list item appears where the cursor was", async ({ page }) => {
  await open(page, { text: "" });
  const cursor = () => page.evaluate(() => {
    const range = document.createRange();
    const selection = getSelection()!;
    range.setStart(selection.focusNode!, 0);
    range.setEnd(selection.focusNode!, selection.focusOffset);
    return range.getBoundingClientRect();
  });
  for (const marker of ["- ", "1. ", "Text\n- "]) {
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type(marker);
    const before = (await cursor()).right;
    await page.keyboard.type("a");
    expect(Math.abs((await cursor()).left - before)).toBeLessThan(1);
  }
});

test("the line being written is never under the toolbar", async ({ page }) => {
  await open(page, { text: Array.from({ length: 60 }, (_, index) => `Line ${index}`).join("\n") });
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  for (let index = 0; index < 4; index += 1) await page.keyboard.press("Enter");
  await page.keyboard.type("Last");
  const room = async () => {
    const line = (await page.locator(".cm-line", { hasText: "Last" }).boundingBox())!;
    return (await page.locator(".fui-mde-fixed").boundingBox())!.y - line.y - line.height;
  };
  await expect.poll(room).toBeGreaterThanOrEqual(0);
  // In a drawer, whose own space at the end lifts the toolbar.
  await open(page, { panel: "1", grows: "1", text: Array.from({ length: 40 }, (_, index) => `Line ${index}`).join("\n") });
  await page.locator(".cm-line").first().click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Last");
  await expect.poll(room).toBeGreaterThanOrEqual(0);
});

test("the toolbar stays in view while a long text goes on below the window", async ({ page }) => {
  await open(page, { grows: "1", text: Array.from({ length: 80 }, (_, index) => `Line ${index}`).join("\n") });
  await page.locator(".cm-line").first().click();
  await expect(page.locator(".fui-mde-fixed")).toBeInViewport({ ratio: 1 });
});

test("one line stays one line, and a file keeps its line endings", async ({ page }) => {
  await open(page, { line: "1", toolbar: "hover", text: "One" });
  await page.locator(".cm-content").click();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" a\nb");
  await expect.poll(() => text(page)).toBe("One a b");
  await page.keyboard.press("Enter");
  expect(await active(page)).toBe("");
  await open(page, { text: "one\r\ntwo\nthree", end: "1" });
  await page.locator(".cm-line").nth(1).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Add !" }).click();
  await expect.poll(() => text(page)).toBe("one\r\ntwo\r\n!\nthree");
});

const CALLOUT = "Before\n\n> [!note]- Title\n> First\n>\n> - Item\n\nAfter";
const markdownShows = (page: Page) => page.locator(".cm-content").evaluate((content) => /\[!|^>/m.test((content as HTMLElement).innerText));

test("a callout stays drawn while it is written in", async ({ page }) => {
  await open(page, { text: CALLOUT });
  const callout = page.locator(".fui-mde-callout");
  await expect(callout).not.toContainText("First");
  await callout.getByText("Title").click();
  await expect(callout).toContainText("First");
  await page.keyboard.press("End");
  await page.keyboard.type(" More");
  await page.keyboard.press("Enter");
  await page.keyboard.type("New line");
  await page.getByText("Item").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("two");
  expect(await markdownShows(page)).toBe(false);
  await expect.poll(() => text(page)).toBe("Before\n\n> [!note]- Title More\n> New line\n> First\n>\n> - Item\n> - two\n\nAfter");
  // Twice Enter ends the list, and once more leaves the callout.
  for (let step = 0; step < 3; step += 1) await page.keyboard.press("Enter");
  await page.keyboard.type("Out");
  await expect.poll(() => text(page)).toMatch(/> - two\n\nOut\n+After$/);
  await expect(callout).not.toContainText("First");
});

test("Backspace and Delete in a callout never leave its symbols behind", async ({ page }) => {
  await open(page, { text: "> [!tip] Title\n> one\n> two" });
  await page.getByText("two").click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Backspace");
  await expect.poll(() => text(page)).toBe("> [!tip] Title\n> onetwo");
  await page.keyboard.press("Control+z");
  await page.getByText("one").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Delete");
  await expect.poll(() => text(page)).toBe("> [!tip] Title\n> onetwo");
  await page.getByText("Title").click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Backspace");
  await expect.poll(() => text(page)).toBe("Title\nonetwo");
});

test("its icon changes a callout, and its arrow folds it without a change", async ({ page }) => {
  await open(page, { text: CALLOUT });
  await page.getByRole("button", { name: "Unfold" }).click();
  await expect(page.locator(".fui-mde-callout")).toContainText("First");
  await page.getByRole("button", { name: "Fold", exact: true }).click();
  await expect(page.locator(".fui-mde-callout")).not.toContainText("First");
  expect(await text(page)).toBe(CALLOUT);
  await page.getByRole("button", { name: /Change the Callout/ }).click();
  await page.getByRole("button", { name: "Bug", exact: true }).click();
  await expect.poll(() => text(page)).toContain("> [!bug]- Title");
  await expect.poll(() => active(page)).toBe("Text");
  await page.getByRole("button", { name: /Change the Callout/ }).click();
  await page.getByRole("button", { name: "Folded at First" }).click();
  await page.getByRole("button", { name: "Remove the Callout" }).click();
  await expect.poll(() => text(page)).toBe("Before\n\nTitle\nFirst\n\n- Item\n\nAfter");
});

test("the toolbar makes a callout, and what is pasted stays in it", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page, { text: "" });
  await page.locator(".cm-content").click();
  await page.locator(".fui-mde-fixed").getByRole("button", { name: "Callout" }).click();
  await page.getByRole("button", { name: "Warning", exact: true }).click();
  await page.evaluate(() => navigator.clipboard.writeText("one\ntwo"));
  await page.keyboard.press("Control+v");
  await expect.poll(() => text(page)).toBe("> [!warning]\n> one\n> two");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  await expect(page.locator(".fui-menu input")).toBeFocused();
  await page.keyboard.type("code");
  await page.keyboard.press("Enter");
  await page.keyboard.type("x = 1");
  await expect.poll(() => text(page)).toMatch(/^> \[!warning\]\n> one\n> two\n> ```\n> x = 1\n> ```$/);
  await expect(page.locator(".fui-mde-callout .fui-mde-codeframe")).toContainText("x = 1");
});

test("a code block hides its symbols, and its keys keep it whole", async ({ page }) => {
  await open(page, { text: "```ts\nconst a = 1;\n```" });
  await page.getByText("const").click();
  await expect(page.locator(".fui-code-keyword")).toHaveText("const");
  await expect(page.locator(".cm-content")).not.toContainText("```");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("  b();");
  await page.keyboard.press("Enter");
  await page.keyboard.type("c();");
  await expect.poll(() => text(page)).toBe("```ts\nconst a = 1;\n  b();\n  c();\n```");
  // At the ends of the text, the arrows make a line to go to.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type("after");
  for (let step = 0; step < 6; step += 1) await page.keyboard.press("ArrowUp");
  await page.keyboard.type("before");
  await expect.poll(() => text(page)).toBe("before\n\n```ts\nconst a = 1;\n  b();\n  c();\n```\n\nafter");
  await page.getByText("const").click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Backspace");
  await expect.poll(() => text(page)).toBe("before\n\nconst a = 1;\n  b();\n  c();\n\nafter");
});

test("typing ``` makes a whole block, and the bar changes its language", async ({ page }) => {
  await open(page, { text: "Start\n\nEnd" });
  await page.getByText("Start").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("```py");
  await page.keyboard.press("Enter");
  await page.keyboard.type("x = 1");
  await expect.poll(() => text(page)).toBe("Start\n```py\nx = 1\n```\n\nEnd");
  const bar = page.locator(".fui-code-bar");
  await bar.getByLabel("Language").click();
  await page.keyboard.type("rust");
  await page.keyboard.press("Enter");
  await expect.poll(() => text(page)).toBe("Start\n```rust\nx = 1\n```\n\nEnd");
  await expect.poll(() => active(page)).toBe("Text");
  await page.keyboard.press("Enter");
  await bar.getByRole("button", { name: "Line Numbers" }).click();
  await expect(page.locator(".fui-mde-codeframe")).toHaveAttribute("data-numbers", "true");
  await expect(bar).toBeVisible();
  expect(await text(page)).not.toContain("data");
});

test("each toolbar has its own buttons, and new styles have shortcuts", async ({ page }) => {
  await open(page, { text: "Some words" });
  await page.locator(".cm-line").dblclick({ position: { x: 15, y: 10 } });
  await expect(page.locator(".fui-mde-hover").getByRole("button", { name: "Underline" })).toBeVisible();
  await expect(page.locator(".fui-mde-hover").getByRole("button", { name: "Bullet List" })).toHaveCount(0);
  await expect(page.locator(".fui-mde-fixed").getByRole("button", { name: "Bold" })).toHaveCount(0);
  await page.keyboard.press("Control+u");
  await expect.poll(() => text(page)).toBe("<u>Some</u> words");
  await page.locator(".fui-mde-hover").getByRole("button", { name: "More Formatting" }).click();
  await menuItem(page, "Keyboard Key").click();
  await expect.poll(() => text(page)).toMatch(/<kbd>/);
  await page.locator(".fui-mde-hover").getByRole("button", { name: "Clear Formatting" }).click();
  await expect.poll(() => text(page)).toBe("Some words");
  await page.keyboard.press("Control+l");
  await expect.poll(() => text(page)).toBe("- [ ] Some words");
  await page.keyboard.press("Control+Shift+7");
  await expect.poll(() => text(page)).toBe("1. Some words");
});

test("a click never selects text, and a color or a highlight never moves it", async ({ page }) => {
  await open(page, { text: 'One <span style="color: #dc4c4c">red words</span> and <mark>marked words</mark>, H<sub>2</sub>O, then **bold words** here' });
  const placeOf = (word: string) => page.evaluate((wanted) => {
    const walker = document.createTreeWalker(document.querySelector(".cm-content")!, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const at = walker.currentNode.textContent!.indexOf(wanted);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(walker.currentNode, at);
      range.setEnd(walker.currentNode, at + wanted.length);
      return Math.round(range.getBoundingClientRect().left);
    }
    return null;
  }, word);
  const selected = () => page.evaluate(() => getSelection()!.toString());
  const end = await placeOf("then");
  const { y } = (await page.locator(".cm-line").boundingBox())!;
  for (const word of ["words", "marked", "2", "bold"]) {
    await page.mouse.move((await placeOf(word))! + 5, y + 12);
    await page.mouse.down();
    await page.waitForTimeout(60);
    // A hand is never perfectly still.
    await page.mouse.move((await placeOf(word))! + 6, y + 12);
    await page.mouse.up();
    await page.waitForTimeout(60);
    expect(await selected(), word).toBe("");
    if (word !== "bold") expect(await placeOf("then"), word).toBe(end);
  }
  // Markdown's own symbols still show around the cursor, once the button is up.
  await expect(page.locator(".cm-content")).toContainText("**bold words**");
});

test("code in a sentence has the app's color, unless it was given one", async ({ page }) => {
  await open(page, { text: 'Run `one` and <span style="color: #dc4c4c">red `two`</span>\n\nLast' });
  const look = (index: number) => page.locator(".fui-mde-code").nth(index).evaluate((code) => getComputedStyle(code).color);
  const colorOf = (selector: string) => page.locator(selector).first().evaluate((part) => getComputedStyle(part).color);
  expect(await look(0)).not.toBe(await colorOf(".cm-content"));
  expect(await look(1)).toBe(await colorOf(".fui-text-color"));
  expect(await look(0)).not.toBe(await look(1));
});

test("a tag around code or a link is drawn too, and its HTML stays hidden", async ({ page }) => {
  await open(page, { text: 'A <mark>mark with `code`</mark>, <span style="color: #dc4c4c">red [link](https://example.com)</span> end\n\nLast' });
  await page.getByText("Last").click();
  await expect(page.locator(".cm-line").first()).toHaveText("A mark with code, red link end");
});
