import { ICONS } from "../core/icons.js";

export type VanillaListDensity = "comfortable" | "compact";

export interface VanillaListOptions {
  density?: VanillaListDensity;
  inactive?: boolean;
  role?: string;
  className?: string;
}

export interface VanillaListHandle {
  el: HTMLDivElement;
  update(next: Partial<VanillaListOptions>): void;
  destroy(): void;
}

export function createList(initial: VanillaListOptions = {}): VanillaListHandle {
  const opts: VanillaListOptions = { ...initial };
  const el = document.createElement("div");

  function apply(): void {
    el.className = opts.className ? `fui-list ${opts.className}` : "fui-list";
    el.setAttribute("role", opts.role ?? "listbox");
    if (opts.density) el.dataset.fuiDensity = opts.density;
    else delete el.dataset.fuiDensity;
    if (opts.inactive) el.dataset.fuiListInactive = "true";
    else delete el.dataset.fuiListInactive;
  }

  apply();

  return {
    el,
    update(next) {
      Object.assign(opts, next);
      apply();
    },
    destroy() {
      el.remove();
    },
  };
}

export interface VanillaListRowOptions {
  leading?: Node | string;
  title: Node | string;
  subtitle?: Node | string;
  meta?: Node | string;
  actions?: Node;
  selected?: boolean;
  interactive?: boolean;
  /** The whole row can be dragged: a grip takes the rail's place while it is pointed at, focused or dragged. */
  reorderable?: boolean;
  /** Lifts the row while it is being dragged. */
  dragging?: boolean;
  role?: string;
  onClick?: (event: MouseEvent) => void;
  className?: string;
}

export interface VanillaListRowHandle {
  el: HTMLDivElement;
  update(next: Partial<VanillaListRowOptions>): void;
  destroy(): void;
}

function appendSlot(parent: HTMLElement, className: string, content: Node | string): void {
  const slot = document.createElement("div");
  slot.className = className;
  if (typeof content === "string") slot.textContent = content;
  else slot.appendChild(content);
  parent.appendChild(slot);
}

export function createListRow(initial: VanillaListRowOptions): VanillaListRowHandle {
  const opts: VanillaListRowOptions = { ...initial };
  const el = document.createElement("div");

  let boundClick: ((event: MouseEvent) => void) | null = null;
  let boundKeyDown: ((event: KeyboardEvent) => void) | null = null;

  function clearListeners(): void {
    if (boundClick) {
      el.removeEventListener("click", boundClick);
      boundClick = null;
    }
    if (boundKeyDown) {
      el.removeEventListener("keydown", boundKeyDown);
      boundKeyDown = null;
    }
  }

  function render(): void {
    clearListeners();
    const role = opts.role ?? "option";
    const selected = Boolean(opts.selected);
    const interactive = opts.interactive ?? Boolean(opts.onClick);

    el.className = opts.className ? `fui-list-row ${opts.className}` : "fui-list-row";
    el.setAttribute("role", role);
    if (selected) {
      el.setAttribute("aria-selected", "true");
      el.dataset.selected = "true";
    } else {
      if (role === "option") el.setAttribute("aria-selected", "false");
      else el.removeAttribute("aria-selected");
      delete el.dataset.selected;
    }
    if (interactive) {
      el.dataset.interactive = "true";
      el.tabIndex = 0;
    } else {
      delete el.dataset.interactive;
      el.removeAttribute("tabindex");
    }

    if (opts.reorderable) el.dataset.reorderable = "true";
    else delete el.dataset.reorderable;
    if (opts.dragging) el.dataset.dragging = "true";
    else delete el.dataset.dragging;

    el.replaceChildren();
    if (opts.reorderable) {
      const grip = document.createElement("span");
      grip.className = "fui-list-row-grip";
      grip.setAttribute("aria-hidden", "true");
      grip.innerHTML = ICONS.grip;
      el.appendChild(grip);
    }
    if (opts.leading !== undefined) {
      const lead = document.createElement("span");
      lead.className = "fui-list-row-leading";
      if (typeof opts.leading === "string") lead.textContent = opts.leading;
      else lead.appendChild(opts.leading);
      el.appendChild(lead);
    }

    const main = document.createElement("div");
    main.className = "fui-list-row-main";
    appendSlot(main, "fui-list-row-title fui-truncate", opts.title);
    if (opts.subtitle !== undefined) {
      appendSlot(main, "fui-list-row-sub fui-truncate", opts.subtitle);
    }
    el.appendChild(main);

    if (opts.meta !== undefined) {
      appendSlot(el, "fui-list-row-meta", opts.meta);
    }
    if (opts.actions !== undefined) {
      const act = document.createElement("div");
      act.className = "fui-list-row-actions";
      act.appendChild(opts.actions);
      el.appendChild(act);
    }

    if (opts.onClick) {
      const handler = opts.onClick;
      boundClick = handler;
      boundKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          el.click();
        }
      };
      el.addEventListener("click", boundClick);
      el.addEventListener("keydown", boundKeyDown);
    }
  }

  render();

  return {
    el,
    update(next) {
      Object.assign(opts, next);
      render();
    },
    destroy() {
      clearListeners();
      el.remove();
    },
  };
}
