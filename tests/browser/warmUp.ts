import { chromium, type FullConfig } from "@playwright/test";

/** Opens the largest pages once. Vite prepares their packages on the first visit, which the first test would otherwise wait for. */
export default async function warmUp(config: FullConfig) {
  const { baseURL, channel } = config.projects[0].use;
  const browser = await chromium.launch({ channel });
  const page = await browser.newPage();
  for (const [name, part] of [["markdown-editor", ".cm-content"], ["markdown-view", ".fui-markdown"]]) {
    await page.goto(`${baseURL}/tests/browser/${name}-harness.html?text=Ready`, { timeout: 60_000 });
    await page.locator(part).first().waitFor({ timeout: 60_000 });
  }
  await browser.close();
}
