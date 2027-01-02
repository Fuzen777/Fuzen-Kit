import { expect, test, type Page } from "@playwright/test";

const HARNESS = "/tests/browser/moving-parts-harness.html";
type Harness = { setNumber: (value: number) => void; confirmInWindows: () => void };
const setNumber = (page: Page, value: number) => page.evaluate((next) => (window as unknown as Harness).setNumber(next), value);

/** Stops every animation at a moment, counted from its start. */
const seek = (page: Page, ms: number) =>
  page.evaluate((time) => {
    for (const animation of document.getAnimations()) {
      animation.pause();
      animation.currentTime = time;
    }
  }, ms);
const digits = (page: Page) =>
  page.locator("#grouped [data-rolling]").evaluateAll((columns) => columns.map((column) => [...column.querySelectorAll("[data-digit]")].map((each) => each.getAttribute("data-digit")).join("")));

test.beforeEach(async ({ page }) => {
  await page.goto(HARNESS);
  await page.locator("#below").waitFor();
});

test("digits roll through those in between, and land exactly where the number rests", async ({ page }) => {
  await setNumber(page, 1296);
  expect(await digits(page)).toEqual(["789", "90123456"]);
  const number = page.locator("#grouped");
  await seek(page, 200);
  const rolling = await number.screenshot();
  await seek(page, 759);
  const landed = await number.screenshot();
  await page.evaluate(() => document.getAnimations().forEach((animation) => animation.finish()));
  await expect(page.locator("#grouped [data-rolling]")).toHaveCount(0);
  await expect(number).toHaveText("1,296 Works");
  expect(rolling.equals(landed)).toBe(false);
  await expect(page.locator("#size")).toHaveText("13.0 GB");
});

test("a digit that changes again goes on from where it is", async ({ page }) => {
  await setNumber(page, 1275);
  await seek(page, 250);
  const top = () => page.locator("#grouped .fui-animated-digit-strip").last().evaluate((strip) => {
    const first = strip.querySelector("[data-digit]")!;
    const window = strip.parentElement!.getBoundingClientRect();
    // The digit in the middle of the window, as a number with decimals.
    return Number(first.getAttribute("data-digit")) + (window.top + window.height / 2 - first.getBoundingClientRect().top) / first.getBoundingClientRect().height - 0.5;
  });
  const before = await top();
  expect(before).toBeGreaterThan(5);
  expect(before).toBeLessThan(9);
  const after = await page.evaluate(() => {
    (window as unknown as Harness).setNumber(1272);
    for (const animation of document.getAnimations()) {
      animation.pause();
      animation.currentTime = 0;
    }
  }).then(top);
  expect(Math.abs(after - before)).toBeLessThan(0.05);
});

test("the room for a digit opens and closes smoothly", async ({ page }) => {
  const left = () => page.locator("#beside").evaluate((node) => node.getBoundingClientRect().left);
  for (const value of [12790, 1279]) {
    const before = await left();
    await setNumber(page, value);
    await seek(page, 0);
    expect(Math.abs((await left()) - before)).toBeLessThan(1);
    await page.evaluate(() => document.getAnimations().forEach((animation) => animation.finish()));
    expect(Math.abs((await left()) - before)).toBeGreaterThan(15);
  }
});

test("the steps for Windows unfold and fold, and can turn around halfway", async ({ page }) => {
  const top = () => page.locator("#below").evaluate((node) => node.getBoundingClientRect().top);
  const settle = () => page.evaluate(() => document.getAnimations().forEach((animation) => animation.finish()));
  const closed = await top();
  const zip = page.getByRole("checkbox", { name: /zip/ });
  await zip.click();
  await seek(page, 0);
  expect(Math.abs((await top()) - closed)).toBeLessThan(1);
  await seek(page, 185);
  const halfway = await top();
  expect(halfway).toBeGreaterThan(closed + 20);
  await zip.click();
  await seek(page, 0);
  expect(Math.abs((await top()) - halfway)).toBeLessThan(1);
  await settle();
  await expect(page.locator(".fui-fa-guide")).toHaveCount(0);
  expect(await top()).toBe(closed);
});

test("All goes through the formats in turn, and ends with one badge each", async ({ page }) => {
  await page.getByRole("button", { name: /More Formats/ }).click();
  await page.getByRole("button", { name: "All", exact: true }).click();
  const delays = await page.locator(".fui-fa-row").evaluateAll((rows) => rows.map((row) => (row as HTMLElement).style.getPropertyValue("--fui-fa-delay")));
  expect(delays).toEqual(["0ms", "40ms", "80ms", "120ms"]);
  await page.waitForTimeout(1200);
  await expect(page.locator(".fui-fa-swap > span")).toHaveCount(4);
  await page.evaluate(() => (window as unknown as Harness).confirmInWindows());
  await page.waitForTimeout(1000);
  await expect(page.locator(".fui-fa-badge--success")).toHaveCount(4);
});

for (const from of ["Windows", "the app"]) {
  test(`Reduced Motion from ${from} shows everything at once`, async ({ page }) => {
    if (from === "Windows") await page.emulateMedia({ reducedMotion: "reduce" });
    else await page.evaluate(() => void (document.documentElement.dataset.fuiReducedMotion = "true"));
    await setNumber(page, 99_999);
    await page.getByRole("button", { name: "All", exact: true }).click();
    const parts = page.locator(":is(.fui-animated-number, .fui-fa-row, .fui-fa-guide, .fui-fa-footer-text)");
    const moving = await parts.evaluateAll((nodes) => nodes.flatMap((node) => node.getAnimations({ subtree: true })).map((animation) => ((animation.effect as KeyframeEffect).target as Element).className));
    expect(moving).toEqual([]);
    await expect(page.locator("#grouped")).toHaveText("99,999 Works");
    await expect(page.locator(".fui-fa-swap > span")).toHaveCount(3);
  });
}
