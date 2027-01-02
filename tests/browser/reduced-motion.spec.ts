import { expect, test, type Page } from "@playwright/test";

/** Where every part of the components is once nothing moves any more, and whether it can be seen. */
async function readStates(page: Page) {
  await page.waitForTimeout(900);
  return page.evaluate(() => {
    const states: Record<string, string> = {};
    const counts: Record<string, number> = {};
    for (const element of document.querySelectorAll("#root *")) {
      for (const pseudo of [null, "::before", "::after"]) {
        const style = getComputedStyle(element, pseudo);
        if (pseudo && style.content === "none") continue;
        const name = `${[...element.classList].filter((part) => part.startsWith("fui-")).join(".") || element.tagName}${pseudo ?? ""}`;
        const count = (counts[name] = (counts[name] ?? 0) + 1);
        const isMoved = style.transform !== "none" && style.transform !== "matrix(1, 0, 0, 1, 0, 0)";
        // What can't be seen may wait anywhere.
        states[`${name} ${count}`] = Number(style.opacity) === 0 ? "hidden" : `${isMoved ? style.transform : "in place"}, opacity ${style.opacity}`;
      }
    }
    return states;
  });
}

const HARNESS = "/tests/browser/reduced-motion-harness.html";

test("Reduced Motion ends in the same states as the animations", async ({ page }) => {
  await page.goto(HARNESS);
  const animated = await readStates(page);
  expect(Object.keys(animated).filter((name) => /switch-thumb|wizard-fill|acc-chevron|feature-card::before|note-dot::after/.test(name)).length).toBeGreaterThanOrEqual(9);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  const fromWindows = await readStates(page);
  // A closed version is folded away, so its opacity is never seen.
  for (const states of [animated, fromWindows]) for (const name of Object.keys(states)) if (name.startsWith("fui-acc-panel")) delete states[name];
  expect(fromWindows).toEqual(animated);

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await page.evaluate(() => void (document.documentElement.dataset.fuiReducedMotion = "true"));
  const fromTheApp = await readStates(page);
  for (const name of Object.keys(fromTheApp)) if (name.startsWith("fui-acc-panel")) delete fromTheApp[name];
  expect(fromTheApp).toEqual(animated);
});

test("a switch moves when it is clicked with Reduced Motion on", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(HARNESS);
  const knob = (name: string) => page.getByRole("switch", { name, exact: true }).locator(".fui-switch-thumb").evaluate((node) => node.getBoundingClientRect().left - node.parentElement!.getBoundingClientRect().left);
  expect((await knob("On")) - (await knob("Off"))).toBe(14);
});
