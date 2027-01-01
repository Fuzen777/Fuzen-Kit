import { expect, test, type Locator, type Page } from "@playwright/test";

// The first one also waits for Vite to prepare the page, which takes over 10 s on GitHub.
test.setTimeout(30_000);

const HARNESS = "/tests/browser/context-menu-harness.html";

async function openMenu(page: Page, query = "", at = { x: 80, y: 60 }): Promise<Locator> {
  await page.goto(`${HARNESS}?${query}`);
  await page.getByTestId("area").click({ button: "right", position: at });
  const menu = page.locator('.fui-menu[data-level="root"]');
  await expect(menu).toBeVisible();
  await page.waitForTimeout(380);
  return menu;
}

const row = (scope: Locator, label: string) =>
  scope.locator(".fui-menu-item").filter({ hasText: new RegExp(`^${label}`) });

async function isInsideWindow(page: Page): Promise<boolean> {
  return page.evaluate(() =>
    [...document.querySelectorAll(".fui-menu")].every((node) => {
      const box = node.getBoundingClientRect();
      return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
    }),
  );
}

/** From a row to the last choice of its submenu, in a straight line. */
async function moveDiagonally(page: Page, from: Locator, to: Locator, durationMs: number) {
  const start = (await from.boundingBox())!;
  const end = (await to.boundingBox())!;
  const a = { x: start.x + 110, y: start.y + start.height / 2 };
  const b = { x: end.x + 40, y: end.y + end.height / 2 };
  const steps = 20;
  for (let step = 1; step <= steps; step += 1) {
    await page.mouse.move(a.x + ((b.x - a.x) * step) / steps, a.y + ((b.y - a.y) * step) / steps);
    await page.waitForTimeout(durationMs / steps);
  }
  await page.waitForTimeout(320);
}

for (const durationMs of [200, 1600]) {
  test(`a ${durationMs} ms diagonal move keeps the submenu open`, async ({ page }) => {
    const menu = await openMenu(page);
    await row(menu, "Move To").hover({ position: { x: 110, y: 15 } });
    const last = row(page.locator('.fui-menu[data-level="submenu"]'), "Parked");
    await expect(last).toBeVisible();
    await page.waitForTimeout(380);
    await moveDiagonally(page, row(menu, "Move To"), last, durationMs);
    await expect(last).toHaveAttribute("data-active", "true");
  });
}

test("moving down the menu switches rows at once", async ({ page }) => {
  const menu = await openMenu(page);
  await row(menu, "Move To").hover({ position: { x: 60, y: 15 } });
  await expect(page.locator('.fui-menu[data-level="submenu"]')).toHaveCount(1);
  await row(menu, "Pin to Top").hover({ position: { x: 60, y: 15 } });
  await expect(page.locator('.fui-menu[data-level="submenu"]')).toHaveCount(0);
});

test("a submenu's first row lines up with the row that opened it", async ({ page }) => {
  const menu = await openMenu(page);
  await row(menu, "Move To").hover();
  await page.waitForTimeout(380);
  const parent = (await row(menu, "Move To").boundingBox())!;
  const first = (await row(page.locator('.fui-menu[data-level="submenu"]'), "Triage").boundingBox())!;
  expect(Math.abs(parent.y - first.y)).toBeLessThanOrEqual(1);
});

test("menus stay inside the window at every corner, with a long submenu", async ({ page }) => {
  for (const at of [{ x: 5, y: 5 }, { x: 1019, y: 5 }, { x: 5, y: 715 }, { x: 1019, y: 715 }]) {
    const menu = await openMenu(page, "many&find", at);
    await row(menu, "Labels").hover();
    await page.waitForTimeout(380);
    expect(await isInsideWindow(page)).toBe(true);
  }
  await expect(page.locator('.fui-menu[data-level="submenu"]')).toHaveAttribute("data-side", "left");
});

test("the closing animation plays, then the menu goes", async ({ page }) => {
  const menu = await openMenu(page);
  await page.keyboard.press("Escape");
  const name = await menu.evaluate((node) => node.getAnimations().map((animation) => (animation as CSSAnimation).animationName));
  expect(name).toContain("fui-overlay-out");
  await expect(menu).toHaveCount(0);
});

test("on/off choices keep the menu and the find field's focus", async ({ page }) => {
  const menu = await openMenu(page, "find");
  await row(menu, "Labels").hover();
  const labels = page.locator('.fui-menu[data-level="submenu"]');
  await row(labels, "quick-win").click();
  await expect(row(labels, "quick-win")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("textbox", { name: "Find in Labels" })).toBeFocused();
  await page.keyboard.type("wait");
  await expect(labels.locator(".fui-menu-item")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("picked")).toHaveText("waiting-for-upstream-release-notes");
  await expect(menu).toBeVisible();
});

test("rows scrolling under a resting pointer don't take the highlight from the keyboard", async ({ page }) => {
  const menu = await openMenu(page, "many");
  await row(menu, "Open Task").hover();
  await page.keyboard.press("End");
  await page.waitForTimeout(150);
  await expect(row(menu, "More 40")).toHaveAttribute("data-active", "true");
  await expect(row(menu, "More 40")).toBeInViewport();
});

test("a disabled item can't be picked", async ({ page }) => {
  const menu = await openMenu(page);
  const box = (await row(menu, "Not Available").boundingBox())!;
  await page.mouse.click(box.x + 60, box.y + 12);
  await expect(page.getByTestId("picked")).toHaveText("");
});

test("reduced motion closes the menu at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const menu = await openMenu(page);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0, { timeout: 60 });
});

const submenuOf = (page: Page) => page.locator('.fui-menu[data-level="submenu"]');
const labelsField = (page: Page) => page.getByRole("textbox", { name: "Find in Labels" });

test("a long submenu shows eight and a half rows, with its field level with its row", async ({ page }) => {
  const menu = await openMenu(page, "many&find");
  await row(menu, "Labels").hover();
  await page.waitForTimeout(380);
  const list = await submenuOf(page).locator(".fui-menu-results").boundingBox();
  expect(list!.height).toBe(8.5 * 30);
  const field = (await labelsField(page).boundingBox())!;
  const parent = (await row(menu, "Labels").boundingBox())!;
  expect(Math.abs(field.y + field.height / 2 - parent.y - parent.height / 2)).toBeLessThanOrEqual(1.5);
  expect(await submenuOf(page).locator(".fui-menu-item").count()).toBeGreaterThan(60);
});

test("each menu can set its own limit, and 0 shows as many as fit", async ({ page }) => {
  let menu = await openMenu(page, "many&find&limit=5");
  await row(menu, "Labels").hover();
  expect((await submenuOf(page).locator(".fui-menu-results").boundingBox())!.height).toBe(5.5 * 30);
  menu = await openMenu(page, "many&find&limit=0");
  await row(menu, "Labels").hover();
  await page.waitForTimeout(380);
  expect((await submenuOf(page).boundingBox())!.height).toBeGreaterThan(600);
});

test("near the bottom the results go above the field, which stays level with its row and never moves", async ({ page }) => {
  const menu = await openMenu(page, "labels&find&create", { x: 80, y: 700 });
  await row(menu, "Labels").hover();
  await page.waitForTimeout(380);
  await expect(submenuOf(page)).toHaveAttribute("data-flipped", "true");
  const before = (await labelsField(page).boundingBox())!;
  const parent = (await row(menu, "Labels").boundingBox())!;
  expect(Math.abs(before.y + before.height / 2 - parent.y - parent.height / 2)).toBeLessThanOrEqual(1.5);
  expect((await submenuOf(page).locator(".fui-menu-results").boundingBox())!.height).toBe(8.5 * 30);
  for (const text of ["label-1", "zzz"]) {
    await page.keyboard.type(text);
    await page.waitForTimeout(80);
    expect((await labelsField(page).boundingBox())!.y).toBe(before.y);
    expect(await isInsideWindow(page)).toBe(true);
    await page.keyboard.press("Escape");
  }
});

test("typing works as soon as a submenu opens under the pointer", async ({ page }) => {
  const menu = await openMenu(page, "find&create&mainFind");
  await expect(page.getByRole("textbox", { name: "Find an Action" })).toBeFocused();
  await row(menu, "Labels").hover();
  await expect(labelsField(page)).toBeFocused();
  await page.keyboard.type("quick");
  await expect(submenuOf(page).locator(".fui-menu-item").first()).toHaveText(/quick-win/);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("picked")).toHaveText("quick-win");
  await expect(labelsField(page)).toHaveValue("");
  await expect(labelsField(page)).toBeFocused();
});

test("passing over a submenu's row gives the keyboard back to the main menu", async ({ page }) => {
  const menu = await openMenu(page, "find&mainFind");
  const mainField = page.getByRole("textbox", { name: "Find an Action" });
  await row(menu, "Labels").hover({ position: { x: 60, y: 15 } });
  await expect(labelsField(page)).toBeFocused();
  await row(menu, "Copy").hover({ position: { x: 60, y: 15 } });
  await expect(submenuOf(page)).toHaveCount(0);
  await expect(mainField).toBeFocused();
  await page.keyboard.type("rev");
  await expect(row(menu, "Move To › Review")).toBeVisible();
  // The rows that come back under a pointer that rests don't open anything.
  await page.keyboard.press("Escape");
  await expect(mainField).toBeFocused();
  await expect(mainField).toHaveValue("");
});

test("Escape and Left leave a submenu the pointer opened, and arrows then move in the main menu", async ({ page }) => {
  for (const key of ["ArrowLeft", "Escape"]) {
    const menu = await openMenu(page, "find");
    await row(menu, "Labels").hover();
    await expect(labelsField(page)).toBeFocused();
    await page.keyboard.type("x");
    await page.keyboard.press("Backspace");
    await page.keyboard.press(key);
    await expect(submenuOf(page)).toHaveCount(0);
    await expect(row(menu, "Labels")).toHaveAttribute("data-active", "true");
    await page.keyboard.press("ArrowUp");
    await expect(row(menu, "Move To")).toHaveAttribute("data-active", "true");
  }
});

test("typing in the main field is kept when rows come under a resting pointer", async ({ page }) => {
  const menu = await openMenu(page, "find&mainFind");
  const box = (await row(menu, "Labels").boundingBox())!;
  await page.keyboard.type("copy");
  await page.mouse.move(box.x + 60, box.y + 12);
  for (let index = 0; index < 4; index += 1) await page.keyboard.press("Backspace");
  await page.waitForTimeout(200);
  await expect(page.getByRole("textbox", { name: "Find an Action" })).toBeFocused();
  await expect(submenuOf(page)).toHaveCount(0);
});

test("a new label is created, shown on, and ready for the next one", async ({ page }) => {
  const menu = await openMenu(page, "find&create");
  await row(menu, "Labels").hover();
  await page.keyboard.type("urgent");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("picked")).toHaveText("created urgent");
  const added = submenuOf(page).locator(".fui-menu-item").filter({ hasText: "urgent" });
  await expect(added).toHaveAttribute("aria-checked", "true");
  await expect(labelsField(page)).toHaveValue("");
});

test("in a narrow window, Escape leaves a submenu that covers its own row", async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 720 });
  const menu = await openMenu(page, "find&mainFind");
  const box = (await row(menu, "Labels").boundingBox())!;
  await page.mouse.move(box.x + 120, box.y + 15);
  await expect(labelsField(page)).toBeFocused();
  await page.waitForTimeout(380);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  await expect(submenuOf(page)).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Find an Action" })).toBeFocused();
});
