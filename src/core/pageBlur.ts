/**
 * Blur behind what opens over the page. In a see-through window, a blur over the page leaves its letters sharp under a
 * halo, so what is behind is blurred itself. Apps mark it once: `data-fui-recede-root` on the whole app, and
 * `fui-drawer-page` on its page, beside the title bar.
 */

/** Put on the app's page, next to its title bar: what is blurred below the title bar, and cut by a transparent drawer. */
export const DRAWER_PAGE_CLASS = "fui-drawer-page";

export type BlurStrength = "strong" | "soft";

/** The app with its title bar, or only what is under it: the page, with any drawer open over it. */
export type BlurScope = "app" | "page";

const SCOPES: Record<BlurScope, string> = {
  app: "[data-fui-recede-root]",
  page: `.${DRAWER_PAGE_CLASS}, .fui-drawer-layer`,
};

/** What is open over each element. It has the strongest blur any of them asks for, never the sum. */
const blurs = new WeakMap<HTMLElement, BlurStrength[]>();

function showBlur(element: HTMLElement): void {
  const open = blurs.get(element) ?? [];
  // "off" stays, so the blur goes as gradually as it came.
  element.setAttribute("data-blurred", open.includes("strong") ? "strong" : open.length > 0 ? "soft" : "off");
}

/** Blurs `elements` until the function it returns is called. Only drawn in a see-through window. */
export function blurElements(elements: readonly HTMLElement[], strength: BlurStrength = "strong"): () => void {
  for (const element of elements) {
    blurs.set(element, [...(blurs.get(element) ?? []), strength]);
    showBlur(element);
  }
  let isReleased = false;
  return () => {
    if (isReleased) return;
    isReleased = true;
    for (const element of elements) {
      const open = [...(blurs.get(element) ?? [])];
      open.splice(open.indexOf(strength), 1);
      blurs.set(element, open);
      showBlur(element);
    }
  };
}

/** Dialogs, files and pictures now open outside of the app's own element, which aren't blurred with it. */
let openOutside = 0;

export interface BehindBlur {
  /** Nothing else is between it and what is blurred, so its dark layer needs no blur of its own. */
  coversAll: boolean;
  release: () => void;
}

/** Blurs what is behind `overlay`, which isn't blurred itself when it is inside of what the app marked. */
export function blurBehind(overlay: Element | null, scope: BlurScope, strength: BlurStrength = "strong"): BehindBlur {
  const elements = [...document.querySelectorAll<HTMLElement>(SCOPES[scope])].filter((element) => !element.contains(overlay));
  const hasPage = elements.some((element) => scope === "app" || element.classList.contains(DRAWER_PAGE_CLASS));
  const isOutside = overlay !== null && !overlay.closest(SCOPES.app);
  const coversAll = hasPage && openOutside === 0;
  const releaseBlur = blurElements(hasPage ? elements : [], strength);
  if (isOutside) openOutside += 1;
  let isReleased = false;
  return {
    coversAll,
    release: () => {
      if (isReleased) return;
      isReleased = true;
      if (isOutside) openOutside -= 1;
      releaseBlur();
    },
  };
}
