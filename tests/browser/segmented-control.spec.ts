import { expect, test, type Locator, type Page } from "@playwright/test";

async function waitForSettledPill(page: Page, selector: string) {
  await page.waitForTimeout(320);
  await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  return page.locator(selector);
}

async function expectAligned(
  indicator: Locator,
  active: Locator,
  frame?: Locator,
) {
  await expect(indicator).toBeVisible();
  const indBox = await indicator.boundingBox();
  const activeBox = await active.boundingBox();
  expect(indBox).not.toBeNull();
  expect(activeBox).not.toBeNull();
  expect(Math.abs(indBox!.x - activeBox!.x)).toBeLessThanOrEqual(1.0);
  expect(Math.abs(indBox!.width - activeBox!.width)).toBeLessThanOrEqual(1.0);

  if (frame) {
    const frameBox = await frame.boundingBox();
    expect(frameBox).not.toBeNull();
    expect(indBox!.x).toBeGreaterThanOrEqual(frameBox!.x - 0.5);
    expect(indBox!.x + indBox!.width).toBeLessThanOrEqual(frameBox!.x + frameBox!.width + 0.5);
  }
}

for (const renderer of ["react", "vanilla"] as const) {
  test(`SegmentedControl pill and Tabs indicator align accurately (${renderer})`, async ({ page }) => {
    await page.goto(`/tests/browser/segmented-harness.html?renderer=${renderer}`);

    // 1. 4-option md SegmentedControl
    const mdRoot = page.locator('[data-testid="seg-md"] .fui-segmented');
    const mdPill = mdRoot.locator(".fui-segmented-pill");
    const mdButtons = mdRoot.locator('[role="radio"]');
    await expect(mdRoot).toHaveAttribute("data-pill-ready", "true");

    if (renderer === "vanilla") {
      await mdPill.evaluate((el) => {
        (window as unknown as { __mdPill?: Element }).__mdPill = el;
      });
    }

    for (let i = 0; i < 4; i += 1) {
      await mdButtons.nth(i).click();
      await waitForSettledPill(page, '[data-testid="seg-md"] .fui-segmented-pill');
      await expectAligned(mdPill, mdButtons.nth(i), mdRoot);
      if (i > 0) {
        await expect(mdPill).toHaveAttribute("data-animate", "true");
      }
      if (renderer === "vanilla" && i > 0) {
        const sameNode = await mdPill.evaluate(
          (el) => el === (window as unknown as { __mdPill?: Element }).__mdPill,
        );
        expect(sameNode).toBe(true);
      }
    }

    // 2. Compact sm 3-option SegmentedControl
    const smRoot = page.locator('[data-testid="seg-sm"] .fui-segmented');
    const smPill = smRoot.locator(".fui-segmented-pill");
    const smButtons = smRoot.locator('[role="radio"]');
    for (let i = 0; i < 3; i += 1) {
      await smButtons.nth(i).click();
      await waitForSettledPill(page, '[data-testid="seg-sm"] .fui-segmented-pill');
      await expectAligned(smPill, smButtons.nth(i), smRoot);
    }

    // 3. Full-width SegmentedControl resized from 360px to 520px
    const fullRoot = page.locator('[data-testid="seg-full"] .fui-segmented');
    const fullPill = fullRoot.locator(".fui-segmented-pill");
    const fullActive = fullRoot.locator('[role="radio"][aria-checked="true"]');
    await waitForSettledPill(page, '[data-testid="seg-full"] .fui-segmented-pill');
    await expectAligned(fullPill, fullActive, fullRoot);

    await page.getByTestId("resize-btn").click();
    await expect
      .poll(async () => {
        const box = await fullPill.boundingBox();
        const active = await fullActive.boundingBox();
        if (!box || !active) return 999;
        return Math.max(Math.abs(box.x - active.x), Math.abs(box.width - active.width));
      })
      .toBeLessThanOrEqual(1.0);
    await expectAligned(fullPill, fullActive, fullRoot);

    // 4. Initially hidden SegmentedControl revealed after mount
    const hiddenRoot = page.locator('[data-testid="seg-hidden"] .fui-segmented');
    const hiddenPill = hiddenRoot.locator(".fui-segmented-pill");
    const hiddenActive = hiddenRoot.locator('[role="radio"][aria-checked="true"]');
    await page.getByTestId("reveal-btn").click();
    await expect(hiddenRoot).toHaveAttribute("data-pill-ready", "true");
    await expect
      .poll(async () => {
        const box = await hiddenPill.boundingBox();
        const active = await hiddenActive.boundingBox();
        if (!box || !active) return 999;
        return Math.max(Math.abs(box.x - active.x), Math.abs(box.width - active.width));
      })
      .toBeLessThanOrEqual(1.0);
    await expectAligned(hiddenPill, hiddenActive, hiddenRoot);

    // 5. Reduced Motion never sets data-stretch="true"
    const reducedRoot = page.locator('[data-testid="seg-reduced"] .fui-segmented');
    const reducedPill = reducedRoot.locator(".fui-segmented-pill");
    const reducedButtons = reducedRoot.locator('[role="radio"]');
    await reducedButtons.nth(2).click();
    await expect(reducedButtons.nth(2)).toHaveAttribute("aria-checked", "true");
    await waitForSettledPill(page, '[data-testid="seg-reduced"] .fui-segmented-pill');
    await expect(reducedPill).not.toHaveAttribute("data-stretch", "true");
    await expect(reducedPill).toHaveAttribute("data-animate", "false");
    await expectAligned(reducedPill, reducedButtons.nth(2), reducedRoot);

    // 6. Tabs indicator aligns across all tabs
    const tabsRoot = page.locator('[data-testid="tabs-bar"] .fui-tabs');
    const tabsIndicator = tabsRoot.locator(".fui-tabs-indicator");
    const tabButtons = tabsRoot.locator('[role="tab"]');
    await expect(tabsRoot).toHaveAttribute("data-ready", "true");

    if (renderer === "vanilla") {
      await tabsIndicator.evaluate((el) => {
        (window as unknown as { __tabIndicator?: Element }).__tabIndicator = el;
      });
    }

    for (let i = 0; i < 3; i += 1) {
      await tabButtons.nth(i).click();
      await waitForSettledPill(page, '[data-testid="tabs-bar"] .fui-tabs-indicator');
      await expectAligned(tabsIndicator, tabButtons.nth(i));
      if (renderer === "vanilla" && i > 0) {
        const sameNode = await tabsIndicator.evaluate(
          (el) => el === (window as unknown as { __tabIndicator?: Element }).__tabIndicator,
        );
        expect(sameNode).toBe(true);
        await expect(tabsIndicator).toHaveAttribute("data-animate", "true");
      }
    }
  });
}
