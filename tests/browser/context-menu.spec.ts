import { expect, test, type Locator, type Page } from "@playwright/test";

test.setTimeout(12_000);

const HARNESS = "/tests/browser/context-menu-harness.html";

async function openMenu(page: Page, query = "", at = { x: 80, y: 60 }): Promise<Locator> {
  await page.goto(`${HARNESS}?${query}`);
  await page.getByTestId("area").click({ button: "right", position: at });
  const menu = page.locator('.fui-menu[data-level="root"]');
  await expect(menu).toBeVisible();
  await page.waitForTimeout(220);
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

for (const renderer of ["react", "vanilla"]) {
  for (const durationMs of [200, 1600]) {
    test(`${renderer}: a ${durationMs} ms diagonal move keeps the submenu open`, async ({ page }) => {
      const menu = await openMenu(page, renderer === "vanilla" ? "vanilla" : "");
      await row(menu, "Move To").hover({ position: { x: 110, y: 15 } });
      const last = row(page.locator('.fui-menu[data-level="submenu"]'), "Parked");
      await expect(last).toBeVisible();
      await page.waitForTimeout(220);
      await moveDiagonally(page, row(menu, "Move To"), last, durationMs);
      await expect(last).toHaveAttribute("data-active", "true");
    });
  }

  test(`${renderer}: moving down the menu switches rows at once`, async ({ page }) => {
    const menu = await openMenu(page, renderer === "vanilla" ? "vanilla" : "");
    await row(menu, "Move To").hover({ position: { x: 60, y: 15 } });
    await expect(page.locator('.fui-menu[data-level="submenu"]')).toHaveCount(1);
    await row(menu, "Pin to Top").hover({ position: { x: 60, y: 15 } });
    await expect(page.locator('.fui-menu[data-level="submenu"]')).toHaveCount(0);
  });
}

test("a submenu's first row lines up with the row that opened it", async ({ page }) => {
  const menu = await openMenu(page);
  await row(menu, "Move To").hover();
  await page.waitForTimeout(260);
  const parent = (await row(menu, "Move To").boundingBox())!;
  const first = (await row(page.locator('.fui-menu[data-level="submenu"]'), "Triage").boundingBox())!;
  expect(Math.abs(parent.y - first.y)).toBeLessThanOrEqual(1);
});

test("menus stay inside the window at every corner, with a long submenu", async ({ page }) => {
  for (const at of [{ x: 5, y: 5 }, { x: 1019, y: 5 }, { x: 5, y: 715 }, { x: 1019, y: 715 }]) {
    const menu = await openMenu(page, "many&find", at);
    await row(menu, "Labels").hover();
    await page.waitForTimeout(260);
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
