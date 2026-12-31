import { expect, test, type Page } from "@playwright/test";

test.setTimeout(15_000);
test.use({ viewport: { width: 390, height: 780 }, hasTouch: true });

const HARNESS = "/tests/browser/sheet-harness.html";

async function openSheet(page: Page, query = "") {
  await page.goto(`${HARNESS}?${query}`);
  await page.getByRole("button", { name: "Open Editor" }).tap();
  const sheet = page.getByRole("dialog", { name: "Edit Entry" });
  await expect(sheet).toBeVisible();
  await page.waitForTimeout(320);
  return sheet;
}

/** Moves one finger as a phone reports it, a step every 16 ms or so. */
async function swipe(page: Page, from: { x: number; y: number }, by: number, options: { stepMs?: number; steps?: number; hold?: boolean } = {}) {
  const session = await page.context().newCDPSession(page);
  const steps = options.steps ?? 10;
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  for (let step = 1; step <= steps; step += 1) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: from.x, y: from.y + (by * step) / steps }],
    });
    if (options.stepMs !== 0) await page.waitForTimeout(options.stepMs ?? 16);
  }
  const lift = () => session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  if (!options.hold) await lift();
  return lift;
}

test("is as tall as its content and sits on the bottom edge", async ({ page }) => {
  const sheet = await openSheet(page);
  const box = (await sheet.boundingBox())!;
  expect(Math.round(box.y + box.height)).toBe(780);
  expect(box.width).toBe(390);
  expect(box.height).toBeLessThan(500);
});

test("stops at 90% of the screen and keeps its buttons in view", async ({ page }) => {
  const sheet = await openSheet(page, "lines=60");
  expect(Math.round((await sheet.boundingBox())!.height)).toBe(702);
  await expect(page.getByRole("button", { name: "Save" })).toBeInViewport({ ratio: 1 });
});

test("closes when pulled down far enough, and follows the finger", async ({ page }) => {
  const sheet = await openSheet(page);
  const box = (await sheet.boundingBox())!;
  const lift = await swipe(page, { x: 195, y: box.y + 20 }, 200, { stepMs: 30, hold: true });
  expect((await sheet.boundingBox())!.y).toBeGreaterThan(box.y + 150);
  await lift();
  await expect(sheet).toBeHidden();
});

test("a short slow pull springs back, a flick closes", async ({ page }) => {
  const sheet = await openSheet(page);
  const box = (await sheet.boundingBox())!;
  await swipe(page, { x: 195, y: box.y + 20 }, 40, { stepMs: 40 });
  await page.waitForTimeout(260);
  expect(Math.round((await sheet.boundingBox())!.y)).toBe(Math.round(box.y));
  await swipe(page, { x: 195, y: box.y + 20 }, 70, { steps: 4, stepMs: 0 });
  await expect(sheet).toBeHidden();
});

test("asks first when something would be lost, and stays when the answer is no", async ({ page }) => {
  const sheet = await openSheet(page);
  await page.getByLabel("Name").fill("Rent");
  const box = (await sheet.boundingBox())!;
  await swipe(page, { x: 195, y: box.y + 20 }, 220);
  await expect(page.getByRole("dialog", { name: "Discard Changes?" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).tap();
  await page.waitForTimeout(300);
  await expect(sheet).toBeVisible();
  expect(Math.round((await sheet.boundingBox())!.y)).toBe(Math.round(box.y));
});

test("scrolled content scrolls instead, and a slider keeps its finger", async ({ page }) => {
  const sheet = await openSheet(page, "lines=60");
  const body = sheet.locator(".fui-modal-body");
  await body.evaluate((node) => node.scrollTo(0, 400));
  await swipe(page, { x: 195, y: 400 }, 200);
  await page.waitForTimeout(250);
  await expect(sheet).toBeVisible();
  expect(await body.evaluate((node) => node.scrollTop)).toBeLessThan(400);

  await body.evaluate((node) => node.scrollTo(0, 0));
  const slider = (await page.getByLabel("Amount").boundingBox())!;
  await swipe(page, { x: 195, y: slider.y + slider.height / 2 }, 250);
  await page.waitForTimeout(250);
  await expect(sheet).toBeVisible();
});

test("turns into a centered dialog above its width, which an app can pick", async ({ page }) => {
  const sheet = await openSheet(page, "below=768");
  await page.setViewportSize({ width: 700, height: 780 });
  await expect(sheet).toHaveAttribute("data-sheet", "true");
  await page.setViewportSize({ width: 768, height: 780 });
  await expect(sheet).not.toHaveAttribute("data-sheet", "true");
  const box = (await sheet.boundingBox())!;
  expect(box.y).toBeGreaterThan(100);
});

test("works the same without React", async ({ page }) => {
  const sheet = await openSheet(page, "renderer=vanilla");
  await expect(sheet).toHaveAttribute("data-sheet", "true");
  const box = (await sheet.boundingBox())!;
  await swipe(page, { x: 195, y: box.y + 20 }, 220);
  await expect(sheet).toBeHidden();
});

test("a tap never leaves a tooltip behind", async ({ page }) => {
  await page.goto(HARNESS);
  await page.getByRole("button", { name: "Open Editor" }).tap();
  await page.waitForTimeout(800);
  await expect(page.locator('.fui-tooltip[data-visible="true"]')).toHaveCount(0);
});
