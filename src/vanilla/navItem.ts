import { resolveNavItemLayout, type NavItemLayout } from "../core/primitives.js";

function makeEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export interface VanillaNavItemOptions {
  label: string;
  iconSvg?: string;
  iconNode?: Node;
  active?: boolean;
  layout?: NavItemLayout;
  collapsed?: boolean;
  badge?: string | number | null;
  href?: string;
  target?: string;
  rel?: string;
  disabled?: boolean;
  tooltip?: string;
  ariaLabel?: string;
  className?: string;
  onClick?: (event: MouseEvent) => void;
}

export interface VanillaNavItemHandle {
  element: HTMLButtonElement | HTMLAnchorElement;
  update: (next: Partial<VanillaNavItemOptions>) => void;
  destroy: () => void;
}

/**
 * Framework-agnostic `DESIGN.md` `3E` navigation item primitive (`sidebar`, `rail`, `topbar`, `bottom-tab`).
 */
export function createNavItem(initial: VanillaNavItemOptions): VanillaNavItemHandle {
  const opts: VanillaNavItemOptions = { ...initial };
  const isLink = opts.href !== undefined;
  const el: HTMLButtonElement | HTMLAnchorElement = isLink
    ? makeEl("a", "fui-nav-item")
    : makeEl("button", "fui-nav-item");
  if (!isLink) {
    (el as HTMLButtonElement).type = "button";
  }

  const sync = () => {
    const effectiveLayout = resolveNavItemLayout(opts.layout, opts.collapsed);
    const isRail = effectiveLayout === "rail";
    el.className = opts.className ? `fui-nav-item ${opts.className}` : "fui-nav-item";
    el.dataset.layout = effectiveLayout;

    if (opts.active) el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");

    const resolvedTooltip = opts.tooltip ?? (isRail ? opts.label : undefined);
    if (resolvedTooltip) el.dataset.tooltip = resolvedTooltip;
    else delete el.dataset.tooltip;

    const resolvedAria = opts.ariaLabel ?? (isRail ? opts.label : undefined);
    if (resolvedAria) el.setAttribute("aria-label", resolvedAria);
    else el.removeAttribute("aria-label");

    if (el instanceof HTMLAnchorElement) {
      if (opts.disabled) {
        el.removeAttribute("href");
        el.setAttribute("aria-disabled", "true");
        el.dataset.disabled = "true";
        el.tabIndex = -1;
      } else {
        if (opts.href !== undefined) el.href = opts.href;
        el.removeAttribute("aria-disabled");
        delete el.dataset.disabled;
        el.removeAttribute("tabindex");
      }
      if (opts.target) el.target = opts.target;
      else el.removeAttribute("target");
      if (opts.rel) el.rel = opts.rel;
      else el.removeAttribute("rel");
    } else {
      el.disabled = Boolean(opts.disabled);
    }

    el.replaceChildren();
    if (opts.iconSvg !== undefined || opts.iconNode !== undefined) {
      const iconWrap = makeEl("span", "fui-nav-item-icon");
      iconWrap.setAttribute("aria-hidden", "true");
      if (opts.iconNode) iconWrap.appendChild(opts.iconNode);
      else if (opts.iconSvg) iconWrap.innerHTML = opts.iconSvg;
      el.appendChild(iconWrap);
    }
    if (!isRail) {
      el.appendChild(makeEl("span", "fui-nav-item-label fui-truncate", opts.label));
    }
    if (opts.badge !== undefined && opts.badge !== null && opts.badge !== "") {
      el.appendChild(makeEl("span", "fui-nav-item-badge", String(opts.badge)));
    }
  };

  const handleClick = (event: Event) => {
    if (opts.disabled) {
      event.preventDefault();
      return;
    }
    opts.onClick?.(event as MouseEvent);
  };

  el.addEventListener("click", handleClick);
  sync();

  return {
    element: el,
    update(next) {
      Object.assign(opts, next);
      sync();
    },
    destroy() {
      el.removeEventListener("click", handleClick);
      el.remove();
    },
  };
}
