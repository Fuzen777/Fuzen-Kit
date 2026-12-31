import {
  MENU_AIM_GRACE_MS,
  MENU_ROW_INSET_PX,
  MENU_TYPE_RESET_MS,
  computeContextMenuPosition,
  computeSubmenuPosition,
  createMenuAim,
  findItemByPrefix,
  groupContextMenuEntries,
  splitShortcutKeys,
  type ContextMenuDensity,
  type ContextMenuEntry,
  type ContextMenuItemEntry,
  type ContextMenuPoint,
  type ContextMenuRect,
} from "../core/contextMenu.js";
import { ICONS } from "../core/icons.js";
import { OVERLAY_EXIT_MS, isReducedMotionActive } from "../core/primitives.js";

export type VanillaContextMenuEntry = ContextMenuEntry<string>;

export interface VanillaContextMenuOptions {
  density?: ContextMenuDensity;
  reducedMotion?: boolean;
  ariaLabel?: string;
  portalTarget?: HTMLElement;
}

export interface VanillaContextMenuHandle {
  open: (
    eventOrPoint: MouseEvent | ContextMenuPoint,
    items: readonly VanillaContextMenuEntry[],
    overrides?: Partial<VanillaContextMenuOptions>,
  ) => void;
  close: () => void;
  isOpen: () => boolean;
  destroy: () => void;
}

type VanillaItem = ContextMenuItemEntry<string>;

const hasSubmenu = (item: VanillaItem): boolean => Boolean(item.submenu && item.submenu.length > 0);

function createPart(className: string, content: { html?: string; text?: string }): HTMLSpanElement {
  const part = document.createElement("span");
  part.className = className;
  if (content.html !== undefined) part.innerHTML = content.html;
  if (content.text !== undefined) part.textContent = content.text;
  return part;
}

const hide = (node: HTMLElement): HTMLElement => {
  node.setAttribute("aria-hidden", "true");
  return node;
};

function getViewportSize(): { width: number; height: number } {
  return {
    width: document.documentElement.clientWidth || window.innerWidth,
    height: document.documentElement.clientHeight || window.innerHeight,
  };
}

/**
 * Framework-agnostic context menu renderer sharing `.fui-menu*` classes and its logic with
 * `@fuzen/ui/react`. Quick actions and find fields are React only: `quick` items stay in the list here.
 */
export function createContextMenu(
  options: VanillaContextMenuOptions = {},
): VanillaContextMenuHandle {
  const openMenus: HTMLDivElement[] = [];
  const closingTimers = new Set<ReturnType<typeof setTimeout>>();
  const closingNodes = new Set<HTMLDivElement>();
  let cleanupGlobals: (() => void) | null = null;

  const removeNow = () => {
    for (const timer of closingTimers) clearTimeout(timer);
    closingTimers.clear();
    for (const node of closingNodes) node.remove();
    closingNodes.clear();
    while (openMenus.length > 0) {
      openMenus.pop()?.remove();
    }
    if (cleanupGlobals) {
      cleanupGlobals();
      cleanupGlobals = null;
    }
  };

  const close = (immediate = false) => {
    if (cleanupGlobals) {
      cleanupGlobals();
      cleanupGlobals = null;
    }
    if (immediate) {
      removeNow();
      return;
    }
    while (openMenus.length > 0) {
      const node = openMenus.pop();
      if (!node) continue;
      if (options.reducedMotion || isReducedMotionActive(node)) {
        node.remove();
        continue;
      }
      node.dataset.closing = "true";
      node.setAttribute("aria-hidden", "true");
      node.removeAttribute("role");
      closingNodes.add(node);
      const timer = setTimeout(() => {
        closingTimers.delete(timer);
        closingNodes.delete(node);
        node.remove();
      }, OVERLAY_EXIT_MS);
      closingTimers.add(timer);
    }
  };

  /** On/off choices flipped while this menu is open. */
  let flipped = new Map<string, boolean>();

  const renderLevel = (
    entries: readonly VanillaContextMenuEntry[],
    x: number,
    y: number,
    parentRect: ContextMenuRect | null,
    opts: VanillaContextMenuOptions,
    /** Back to the menu this submenu belongs to, or closes the main menu. */
    leave: () => void,
    onPointerInside: () => void = () => {},
  ): { panel: HTMLDivElement; enter: () => void } => {
    const panel = document.createElement("div");
    panel.className = "fui-menu";
    panel.setAttribute("role", "menu");
    panel.tabIndex = -1;
    panel.dataset.level = parentRect ? "submenu" : "root";
    panel.dataset.fuiMenuDensity = opts.density ?? "compact";
    if (opts.reducedMotion) panel.dataset.fuiReducedMotion = "true";
    if (opts.ariaLabel) panel.setAttribute("aria-label", opts.ariaLabel);
    panel.addEventListener("contextmenu", (event) => event.preventDefault());
    // The keyboard stays with the menu, not with the button that was pressed.
    panel.addEventListener("mousedown", (event) => event.preventDefault());

    const list = document.createElement("div");
    list.className = "fui-menu-list";
    list.setAttribute("role", "presentation");
    panel.appendChild(list);

    const groups = groupContextMenuEntries(entries);
    const items = groups.flatMap((group) => group.items);
    const hasIcons = items.some((item) => item.icon);
    if (hasIcons) panel.dataset.rail = "true";

    const aim = createMenuAim();
    const buttons = new Map<VanillaItem, HTMLButtonElement>();
    let active: VanillaItem | null = null;
    let submenu: { item: VanillaItem; panel: HTMLDivElement; enter: () => void } | null = null;
    let waiting: { item: VanillaItem; timer: ReturnType<typeof setTimeout> } | null = null;
    let typed = { text: "", time: 0 };

    const stopWaiting = () => {
      if (waiting) clearTimeout(waiting.timer);
      waiting = null;
    };

    const refreshActive = () => {
      for (const [item, button] of buttons) {
        if (item === active || item === submenu?.item) button.dataset.active = "true";
        else delete button.dataset.active;
        if (hasSubmenu(item)) button.setAttribute("aria-expanded", String(item === submenu?.item));
      }
    };

    const removeSubmenu = () => {
      if (submenu) {
        const index = openMenus.indexOf(submenu.panel);
        if (index >= 0) openMenus.splice(index).forEach((node) => node.remove());
        else submenu.panel.remove();
      }
      submenu = null;
      refreshActive();
    };

    const focusPanel = () => {
      if (document.activeElement !== panel) panel.focus({ preventScroll: true });
    };

    const setActive = (item: VanillaItem | null) => {
      active = item;
      refreshActive();
    };

    const openSubmenu = (item: VanillaItem) => {
      if (submenu?.item === item) return;
      removeSubmenu();
      const button = buttons.get(item);
      if (!button || !item.submenu) return;
      const row = button.getBoundingClientRect();
      const box = panel.getBoundingClientRect();
      const level = renderLevel(
        item.submenu,
        box.right,
        row.top,
        { left: box.left, right: box.right, width: box.width, top: row.top, bottom: row.bottom, height: row.height },
        { ...opts, ariaLabel: item.label },
        () => {
          removeSubmenu();
          setActive(item);
          focusPanel();
        },
        () => {
          stopWaiting();
          onPointerInside();
        },
      );
      submenu = { item, ...level };
      refreshActive();
    };

    const settleOn = (item: VanillaItem) => {
      stopWaiting();
      setActive(item);
      if (hasSubmenu(item)) openSubmenu(item);
      else removeSubmenu();
    };

    const isHeadingForSubmenu = (event: MouseEvent): boolean =>
      submenu !== null &&
      aim.isHeadingFor({ x: event.clientX, y: event.clientY }, submenu.panel.getBoundingClientRect());

    const waitOn = (item: VanillaItem) => {
      stopWaiting();
      waiting = { item, timer: setTimeout(() => settleOn(item), MENU_AIM_GRACE_MS) };
    };

    panel.addEventListener("mousemove", (event) => {
      aim.track({ x: event.clientX, y: event.clientY }, event.timeStamp);
      if (waiting && isHeadingForSubmenu(event)) waitOn(waiting.item);
    });
    panel.addEventListener("mouseenter", () => {
      onPointerInside();
      focusPanel();
    });
    panel.addEventListener("mouseleave", () => {
      stopWaiting();
      setActive(null);
    });

    const choose = (item: VanillaItem) => {
      if (item.keepOpen) {
        const isOn = !(flipped.get(item.id) ?? item.checked ?? false);
        flipped.set(item.id, isOn);
        showChecked(item, isOn);
      } else close();
      item.onSelect?.();
    };

    const showChecked = (item: VanillaItem, isOn: boolean) => {
      const button = buttons.get(item);
      if (!button) return;
      button.setAttribute("aria-checked", String(isOn));
      button.querySelector(".fui-menu-check")?.remove();
      if (isOn) {
        button.dataset.checked = "true";
        const check = hide(createPart("fui-menu-check", { html: ICONS.check }));
        button.querySelector(".fui-menu-label")?.after(check);
      } else delete button.dataset.checked;
    };

    for (const group of groups) {
      const well = document.createElement("div");
      well.className = "fui-menu-group";
      well.setAttribute("role", "group");
      if (group.heading !== undefined) {
        well.setAttribute("aria-label", group.heading);
        const heading = document.createElement("div");
        heading.className = "fui-menu-heading fui-truncate";
        heading.textContent = group.heading;
        well.appendChild(hide(heading));
      }

      for (const item of group.items) {
        const button = document.createElement("button");
        const isParent = hasSubmenu(item);
        const isChoice = !isParent && (item.keepOpen || item.checked !== undefined);
        button.type = "button";
        button.tabIndex = -1;
        button.className = "fui-menu-item";
        button.setAttribute(
          "role",
          isChoice ? (item.keepOpen ? "menuitemcheckbox" : "menuitemradio") : "menuitem",
        );
        if (item.disabled) button.disabled = true;
        if (item.danger) button.dataset.danger = "true";
        if (isParent) button.setAttribute("aria-haspopup", "menu");
        if (hasIcons) button.appendChild(hide(createPart("fui-menu-icon", { html: item.icon ?? "" })));
        button.appendChild(createPart("fui-menu-label fui-truncate", { text: item.label }));
        if (isParent && item.value) button.appendChild(createPart("fui-menu-value fui-truncate", { text: item.value }));
        if (item.shortcut) {
          const keys = createPart("fui-menu-keys", {});
          for (const key of splitShortcutKeys(item.shortcut)) {
            const cap = document.createElement("kbd");
            cap.className = "fui-kbd";
            cap.textContent = key;
            keys.appendChild(cap);
          }
          button.appendChild(hide(keys));
        }
        if (isParent) button.appendChild(hide(createPart("fui-menu-chevron", { html: ICONS.chevronRight })));

        button.addEventListener("mouseenter", (event) => {
          if (item.disabled) return;
          if (submenu && submenu.item !== item && isHeadingForSubmenu(event)) waitOn(item);
          else settleOn(item);
        });
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          if (item.disabled) return;
          if (isParent) settleOn(item);
          else choose(item);
        });

        buttons.set(item, button);
        well.appendChild(button);
        if (isChoice) showChecked(item, flipped.get(item.id) ?? item.checked ?? false);
      }
      list.appendChild(well);
    }
    refreshActive();

    const enabled = items.filter((item) => !item.disabled);
    const moveTo = (item: VanillaItem | undefined) => {
      if (!item) return;
      removeSubmenu();
      setActive(item);
      buttons.get(item)?.scrollIntoView?.({ block: "nearest" });
    };

    panel.addEventListener("keydown", (event) => {
      const index = active ? enabled.indexOf(active) : -1;
      const handled = () => {
        event.preventDefault();
        event.stopPropagation();
      };
      if (event.key === "Escape" || (event.key === "ArrowLeft" && parentRect)) {
        handled();
        leave();
      } else if (event.key === "Tab") {
        handled();
        close();
      } else if (event.key === "ArrowDown") {
        handled();
        moveTo(enabled[(index + 1) % enabled.length]);
      } else if (event.key === "ArrowUp") {
        handled();
        moveTo(enabled[index <= 0 ? enabled.length - 1 : index - 1]);
      } else if (event.key === "Home") {
        handled();
        moveTo(enabled[0]);
      } else if (event.key === "End") {
        handled();
        moveTo(enabled[enabled.length - 1]);
      } else if (active && hasSubmenu(active) && ["ArrowRight", "Enter", " "].includes(event.key)) {
        handled();
        openSubmenu(active);
        submenu?.enter();
      } else if (active && (event.key === "Enter" || event.key === " ")) {
        handled();
        choose(active);
      } else if (event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.altKey && !event.metaKey) {
        handled();
        const now = event.timeStamp;
        const text = (now - typed.time > MENU_TYPE_RESET_MS ? "" : typed.text) + event.key;
        typed = { text, time: now };
        const from = active ? items.indexOf(active) : -1;
        moveTo(items[findItemByPrefix(items, text, text.length === 1 ? from + 1 : from)]);
      }
    });

    const host = opts.portalTarget ?? document.body;
    panel.style.left = "0px";
    panel.style.top = "0px";
    host.appendChild(panel);
    openMenus.push(panel);

    // Not its rectangle: the opening animation is already shifting that one.
    const box = panel.getBoundingClientRect();
    const size = { width: panel.offsetWidth || box.width, height: panel.offsetHeight || box.height };
    const viewport = getViewportSize();
    if (parentRect) {
      const place = computeSubmenuPosition(parentRect, size, viewport, 8, 4, MENU_ROW_INSET_PX);
      panel.style.left = `${place.left}px`;
      panel.style.top = `${place.top}px`;
      panel.dataset.side = place.side;
    } else {
      const place = computeContextMenuPosition({ x, y }, size, viewport);
      panel.style.left = `${place.left}px`;
      panel.style.top = `${place.top}px`;
      panel.dataset.side = place.top < y ? "above" : "below";
      focusPanel();
    }

    return {
      panel,
      enter: () => {
        focusPanel();
        setActive(enabled[0] ?? null);
      },
    };
  };

  const open: VanillaContextMenuHandle["open"] = (eventOrPoint, items, overrides) => {
    removeNow();
    flipped = new Map();
    const merged: VanillaContextMenuOptions = { ...options, ...overrides };
    let x: number;
    let y: number;
    if ("clientX" in eventOrPoint && "clientY" in eventOrPoint) {
      eventOrPoint.preventDefault();
      eventOrPoint.stopPropagation();
      x = eventOrPoint.clientX;
      y = eventOrPoint.clientY;
    } else {
      x = eventOrPoint.x;
      y = eventOrPoint.y;
    }

    const isInside = (target: EventTarget | null) =>
      target instanceof Node && openMenus.some((el) => el.contains(target));

    const onPointerDown = (event: PointerEvent) => {
      if (!isInside(event.target)) close();
    };
    const onScroll = (event: Event) => {
      if (!isInside(event.target)) close();
    };
    const onBlur = () => close();
    const onResize = () => close();

    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("resize", onResize);

    cleanupGlobals = () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("resize", onResize);
    };

    renderLevel(items, x, y, null, merged, () => close());
  };

  return {
    open,
    close: () => close(false),
    isOpen: () => openMenus.length > 0,
    destroy: () => close(true),
  };
}

/** Opens a one-shot vanilla context menu and returns its handle. */
export function openContextMenu(
  eventOrPoint: MouseEvent | ContextMenuPoint,
  items: readonly VanillaContextMenuEntry[],
  options: VanillaContextMenuOptions = {},
): VanillaContextMenuHandle {
  const handle = createContextMenu(options);
  handle.open(eventOrPoint, items);
  return handle;
}
