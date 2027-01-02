export interface BottomDrawerState<Id> {
  selectedId: Id | null;
  open: boolean;
}

/** A click on a list row over a bottom drawer: another row opens it there, the same row again collapses or reopens it. */
export function nextBottomDrawerState<Id>(state: BottomDrawerState<Id>, clickedId: Id): BottomDrawerState<Id> {
  return { selectedId: clickedId, open: state.selectedId === clickedId ? !state.open : true };
}

/** Whether a side drawer has to cover the list, because the room left for it would be too narrow. */
export function isSideDrawerOverlay(containerWidth: number, drawerWidth: number, minListWidth: number): boolean {
  return containerWidth > 0 && containerWidth - drawerWidth < minListWidth;
}

/** Put on the app's page, next to its title bar: what a focus drawer blurs, and a transparent one cuts. */
export const DRAWER_PAGE_CLASS = "fui-drawer-page";

export function findDrawerPage(): HTMLElement | null {
  return typeof document === "undefined" ? null : document.querySelector<HTMLElement>(`.${DRAWER_PAGE_CLASS}`);
}

export interface DrawerPageCut {
  /** For a transparent drawer: width of the page that the drawer takes, in pixels. */
  setWidth: (width: number) => void;
  setClosing: (closing: boolean) => void;
  /** Gives the page back whole. */
  release: () => void;
}

/** The drawer each page is behind. The newest wins, so one that is still closing can't undo what the next one did. */
const cutOwners = new WeakMap<HTMLElement, symbol>();

/** Blurs `page` while a drawer is open, and cuts it where the drawer is when that one is `transparent`. */
export function cutDrawerPage(page: HTMLElement, transparent = true): DrawerPageCut {
  const owner = Symbol("drawer");
  const state = transparent ? "data-cut" : "data-blurred";
  page.removeAttribute(transparent ? "data-blurred" : "data-cut");
  cutOwners.set(page, owner);
  const whileOwner = (change: () => void) => {
    if (cutOwners.get(page) === owner) change();
  };
  return {
    setWidth: (width) => whileOwner(() => page.style.setProperty("--fui-drawer-cut", `${width}px`)),
    setClosing: (closing) => whileOwner(() => page.setAttribute(state, closing ? "closing" : "open")),
    release: () =>
      whileOwner(() => {
        cutOwners.delete(page);
        page.removeAttribute(state);
        page.style.removeProperty("--fui-drawer-cut");
      }),
  };
}

/** Marks what has scrolled under `names`, and by how much, so it can fade out there instead of showing through. */
export function markUnderNames(names: HTMLElement): void {
  const edge = names.getBoundingClientRect().bottom;
  const parts: { part: HTMLElement; under: number }[] = [];
  for (let part = names.nextElementSibling; part; part = part.nextElementSibling) {
    if (part instanceof HTMLElement) parts.push({ part, under: edge - part.getBoundingClientRect().top });
  }
  for (const { part, under } of parts) {
    if (under > 0) {
      part.setAttribute("data-under-names", "true");
      part.style.setProperty("--fui-jump-cut", `${under}px`);
    } else if (part.hasAttribute("data-under-names")) {
      part.removeAttribute("data-under-names");
      part.style.removeProperty("--fui-jump-cut");
    }
  }
}

/** The part being read: the last heading at or above the line, or the last part once scrolled to the end. */
export function findCurrentSection(tops: readonly number[], line: number, atEnd: boolean): number {
  if (tops.length === 0) return -1;
  if (atEnd) return tops.length - 1;
  let current = 0;
  tops.forEach((top, index) => {
    if (top <= line) current = index;
  });
  return current;
}
