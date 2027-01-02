import { expect, test } from "@playwright/test";

// A hidden browser draws no scrollbars otherwise.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

const LINES = "A line of text<br>".repeat(40);
const AREAS = [
  ["an area of an app", `<div id="area" class="fui-scroll" style="height:160px;overflow:auto">${LINES}</div>`],
  ["an area under data-fui-scrollbars", `<div data-fui-scrollbars="true"><div id="area" style="height:160px;overflow:auto">${LINES}</div></div>`],
  ["a code block", `<div class="fui-markdown"><pre id="area" style="height:160px;overflow:auto">${LINES}</pre></div>`],
] as const;

for (const [name, html] of AREAS) {
  test(`the scrollbar of ${name} follows the pointer`, async ({ page }) => {
    await page.goto("/tests/browser/markdown-view-harness.html");
    await page.evaluate((content) => {
      document.body.innerHTML = `<div style="padding:40px;width:400px">${content}</div>`;
    }, html);
    const box = (await page.locator("#area").boundingBox())!;
    const clip = { x: box.x + box.width - 12, y: box.y, width: 12, height: box.height };
    const lookAt = async (x: number, y: number) => {
      await page.mouse.move(x, y, { steps: 4 });
      await page.waitForTimeout(150);
      return (await page.screenshot({ clip })).toString("base64");
    };
    const atRest = await lookAt(2, 2);
    const overArea = await lookAt(box.x + 60, box.y + 100);
    const overLine = await lookAt(box.x + box.width - 5, box.y + 12);
    expect(overArea === atRest, "it thickens over the area").toBe(false);
    expect(overLine === overArea, "it thickens again over the line").toBe(false);
    expect((await lookAt(box.x + 60, box.y + 100)) === overArea, "it goes back over the area").toBe(true);
    expect((await lookAt(2, 2)) === atRest, "it is thin once the pointer is gone").toBe(true);
  });
}
