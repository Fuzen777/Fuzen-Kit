import { expect, test, type Page } from "@playwright/test";

const LONG = "x".repeat(140);
const TEXT = `Before the code\n\n\`\`\`ts\nconst one = 1;\n\n  two("${LONG}");\n\`\`\`\n\n- [ ] Task\n\n\`\`\`\nalone\n\`\`\``;

async function open(page: Page, params: Record<string, string> = {}) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`/tests/browser/markdown-view-harness.html?${new URLSearchParams({ text: TEXT, ...params })}`);
  await page.locator(".fui-code").first().waitFor();
}
const clipboard = (page: Page) => page.evaluate(async () => (await navigator.clipboard.readText()).replaceAll("\r\n", "\n"));

test("the bar names the language, and copies the code without its numbers", async ({ page }) => {
  await open(page, { numbers: "1" });
  const code = `const one = 1;\n\n  two("${LONG}");`;
  const bar = page.locator(".fui-code-bar");
  await expect(bar).toHaveCount(0);
  const below = () => page.getByLabel("After").evaluate((field) => field.getBoundingClientRect().top);
  const before = await below();
  await page.locator(".fui-code").first().hover();
  await expect(bar).toContainText("TypeScript");
  expect(await below()).toBe(before);
  await bar.getByRole("button", { name: "Copy Code" }).click();
  await expect(bar.locator("button[data-copied]")).toBeVisible();
  expect(await clipboard(page)).toBe(code);
  // Selecting the code by hand gives the same.
  await page.locator(".fui-code").first().evaluate((block) => getSelection()!.selectAllChildren(block));
  await page.keyboard.press("Control+c");
  expect((await clipboard(page)).trimEnd()).toBe(code);
});

test("the bar stays while the pointer goes to it from any corner, and goes away elsewhere", async ({ page }) => {
  await open(page);
  const block = (await page.locator(".fui-code").first().boundingBox())!;
  const bar = page.locator(".fui-code-bar");
  const go = async (from: [number, number], to: [number, number]) => {
    for (let step = 0; step <= 30; step += 1) await page.mouse.move(from[0] + ((to[0] - from[0]) * step) / 30, from[1] + ((to[1] - from[1]) * step) / 30);
  };
  for (const corner of [[block.x + 4, block.y + block.height - 4], [block.x + block.width - 4, block.y + 4]] as [number, number][]) {
    await page.mouse.move(...corner);
    const box = (await bar.boundingBox())!;
    await go(corner, [box.x + box.width / 2, box.y + box.height / 2]);
    await expect(bar).toBeVisible();
  }
  await page.mouse.move(block.x + 10, block.y + 10);
  await go([block.x + 10, block.y + 10], [block.x + 10, block.y - 70]);
  await expect(bar).toHaveCount(0);
});

test("lines wrap until the bar says otherwise, and a click on a task keeps that", async ({ page }) => {
  await open(page);
  const first = page.locator(".fui-code").first();
  const pre = first.locator("pre");
  const overflow = () => pre.evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(await overflow()).toBe(0);
  await first.hover();
  await page.getByRole("button", { name: "Scroll Long Lines" }).click();
  await page.getByRole("button", { name: "Line Numbers" }).click();
  expect(await overflow()).toBeGreaterThan(100);
  await page.getByRole("checkbox").click();
  await expect(page.getByRole("checkbox")).toBeChecked();
  expect(await overflow()).toBeGreaterThan(100);
  await expect(first).toHaveAttribute("data-numbers", "");
  // One line needs no number.
  await page.locator(".fui-code").last().hover();
  await expect(page.locator(".fui-code-bar")).toContainText("Plain Text");
  await expect(page.getByRole("button", { name: "Line Numbers" })).toHaveCount(0);
});

test("the keyboard reaches the bar and comes back", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Tab");
  await expect(page.locator(".fui-code-bar")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Line Numbers" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".fui-code pre").first()).toBeFocused();
});
