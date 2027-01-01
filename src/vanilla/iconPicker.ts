import { computePopoverPosition } from "../core/color.js";
import {
  createIconSectionScroller,
  DEFAULT_ICON_PICKER_LABELS,
  filterIconOptions,
  getIconCellTooltip,
  getIconSections,
  moveInIconCategories,
  revealIconCategory,
  type IconPickerSection,
  type IconPickerLabels,
  type IconPickerOption,
} from "../core/iconPicker.js";
import { ICONS } from "../core/icons.js";
import { OVERLAY_EXIT_MS, isReducedMotionActive } from "../core/primitives.js";
import { attachTooltipHost } from "../core/tooltip.js";

export interface VanillaIconPickerOptions {
  anchor: HTMLElement;
  open?: boolean;
  options: readonly IconPickerOption[];
  value: string | null | undefined;
  onSelect: (id: string) => void;
  onClose: () => void;
  container?: HTMLElement;
  renderIcon?: (option: IconPickerOption, selected: boolean) => HTMLElement | string;
  /** Icon of a category, in the bar and in its heading. Its first icon unless given. */
  renderGroupIcon?: (group: string) => HTMLElement | string | null;
  /** Ids of the icons used last, newest first. The app remembers them, with `addRecentIcon`. */
  recent?: readonly string[];
  columns?: number;
  searchable?: boolean;
  closeOnSelect?: boolean;
  allowClear?: boolean;
  isCleared?: boolean;
  onClear?: () => void;
  resetValue?: string;
  footer?: HTMLElement;
  reducedMotion?: boolean;
  manageTooltips?: boolean;
  labels?: Partial<IconPickerLabels>;
  className?: string;
}

export interface VanillaIconPickerHandle {
  element: HTMLDivElement;
  update: (partial: Partial<VanillaIconPickerOptions>) => void;
  destroy: () => void;
}

/**
 * Creates and mounts a vanilla DOM `IconPickerPopover` sharing the exact `@fuzen/ui/core`
 * filtering/grouping/positioning logic, CSS classes, keyboard navigation, and tooltip host.
 */
export function mountIconPickerPopover(
  initialOptions: VanillaIconPickerOptions,
): VanillaIconPickerHandle {
  let opts: VanillaIconPickerOptions = { ...initialOptions };
  const ownerDoc = opts.anchor.ownerDocument ?? document;
  const host = opts.container ?? ownerDoc.body;
  let query = "";
  let closeTimer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;

  const text = (): IconPickerLabels => ({ ...DEFAULT_ICON_PICKER_LABELS, ...opts.labels });

  const panel = ownerDoc.createElement("div");
  panel.setAttribute("role", "dialog");
  panel.style.visibility = "hidden";

  const searchWrap = ownerDoc.createElement("div");
  searchWrap.className = "fui-ip-search-wrap";
  const searchField = ownerDoc.createElement("div");
  searchField.className = "fui-ip-search-field fui-remove-host";
  const searchIcon = ownerDoc.createElement("span");
  searchIcon.className = "fui-ip-search-icon";
  searchIcon.setAttribute("aria-hidden", "true");
  searchIcon.innerHTML = ICONS.search;

  const searchInput = ownerDoc.createElement("input");
  searchInput.type = "search";
  searchInput.className = "fui-ip-search-input";

  const clearBtn = ownerDoc.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "fui-remove fui-ip-search-clear";
  clearBtn.innerHTML = ICONS.close;
  searchField.append(searchIcon, searchInput, clearBtn);
  searchWrap.append(searchField);

  const body = ownerDoc.createElement("div");
  body.className = "fui-ip-body";
  body.setAttribute("role", "group");
  const main = ownerDoc.createElement("div");
  main.className = "fui-ip-main";
  const categories = ownerDoc.createElement("div");
  categories.className = "fui-ip-categories fui-scroll";
  categories.setAttribute("role", "toolbar");
  categories.setAttribute("aria-orientation", "vertical");
  main.append(body);
  const preview = ownerDoc.createElement("div");
  preview.className = "fui-ip-preview";
  preview.setAttribute("aria-hidden", "true");
  let sections: IconPickerSection[] = [];
  let activeKey: string | null = null;

  const footerEl = ownerDoc.createElement("div");
  footerEl.className = "fui-ip-footer";

  const position = () => {
    if (destroyed) return;
    const next = computePopoverPosition(
      opts.anchor.getBoundingClientRect(),
      { width: panel.offsetWidth || 276, height: panel.offsetHeight || 280 },
      { width: window.innerWidth, height: window.innerHeight },
    );
    panel.style.left = `${next.left}px`;
    panel.style.top = `${next.top}px`;
    panel.dataset.side = next.side;
    panel.style.visibility = "visible";
  };

  const fill = (host: HTMLElement, content: HTMLElement | string | null | undefined) => {
    if (typeof content === "string") host.innerHTML = content;
    else if (content) host.append(content);
    return host;
  };
  const drawIcon = (option: IconPickerOption, selected: boolean) =>
    opts.renderIcon ? opts.renderIcon(option, selected) : option.svg;
  const drawSectionIcon = ({ key, items, isRecent }: IconPickerSection) => {
    if (isRecent) return ICONS.history;
    const group = key.startsWith("group:") ? key.slice("group:".length) : null;
    return (group !== null && opts.renderGroupIcon?.(group)) || drawIcon(items[0]!, false);
  };

  const showName = (option: IconPickerOption | undefined) => {
    const shown = option ?? (opts.isCleared ? undefined : opts.options.find(({ id }) => id === opts.value));
    const tile = ownerDoc.createElement("span");
    tile.className = "fui-ip-preview-tile";
    if (shown) fill(tile, drawIcon(shown, false));
    const names = ownerDoc.createElement("span");
    names.className = "fui-ip-preview-text";
    const name = ownerDoc.createElement("span");
    name.className = "fui-ip-preview-name fui-truncate";
    name.textContent = shown?.label ?? text().clearIcon;
    names.append(name);
    if (shown?.group) {
      const group = ownerDoc.createElement("span");
      group.className = "fui-ip-preview-group fui-truncate";
      group.textContent = shown.group;
      names.append(group);
    }
    preview.replaceChildren(tile, names);
  };

  const markActive = (key: string | null) => {
    activeKey = key;
    const current = sections.some((section) => section.key === key) ? key : sections[0]?.key;
    for (const button of categories.querySelectorAll<HTMLButtonElement>("button")) {
      const isCurrent = button.dataset.section === current;
      button.tabIndex = isCurrent ? 0 : -1;
      if (isCurrent) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    }
    revealIconCategory(categories);
  };
  const scroller = createIconSectionScroller(body, markActive, {
    isReducedMotion: () => Boolean(opts.reducedMotion) || isReducedMotionActive(body),
  });

  const renderCategories = () => {
    const hasCategories = sections.some(({ label }) => label !== null) && (sections.length > 1 || query.trim() !== "");
    categories.setAttribute("aria-label", text().categories);
    categories.replaceChildren(
      ...sections.map((section) => {
        const button = ownerDoc.createElement("button");
        button.type = "button";
        button.className = "fui-ip-category";
        button.dataset.section = section.key;
        if (section.label !== null) {
          button.setAttribute("aria-label", section.label);
          button.dataset.tooltip = section.label;
        }
        button.addEventListener("click", () => scroller.jumpTo(section.key));
        fill(button, drawSectionIcon(section));
        return button;
      }),
    );
    if (hasCategories) main.prepend(categories);
    else categories.remove();
    markActive(activeKey);
  };

  const search = (next: string) => {
    if (!query.trim() && next.trim()) body.style.minHeight = `${body.offsetHeight}px`;
    else if (!next.trim()) body.style.minHeight = "";
    query = next;
    activeKey = null;
    clearBtn.hidden = query.length === 0;
    renderCells();
    showName(undefined);
    body.scrollTop = 0;
    position();
  };

  const renderCells = () => {
    const labels = text();
    const cols = Math.max(1, Math.floor(opts.columns ?? 5));
    sections = getIconSections(opts.options, query, opts.recent, labels);

    body.setAttribute("aria-label", labels.gridLabel);
    body.replaceChildren();
    renderCategories();

    if (sections.length === 0) {
      const empty = ownerDoc.createElement("div");
      empty.className = "fui-ip-empty";
      empty.textContent = labels.noMatches;
      body.append(empty);
      return;
    }

    for (const listed of sections) {
      const section = ownerDoc.createElement("div");
      section.className = "fui-ip-section";
      section.dataset.section = listed.key;
      if (listed.label !== null) {
        const heading = ownerDoc.createElement("div");
        heading.className = "fui-ip-heading";
        const headingIcon = ownerDoc.createElement("span");
        headingIcon.className = "fui-ip-heading-icon";
        headingIcon.setAttribute("aria-hidden", "true");
        const headingText = ownerDoc.createElement("span");
        headingText.className = "fui-truncate";
        headingText.textContent = listed.label;
        heading.append(fill(headingIcon, drawSectionIcon(listed)), headingText);
        section.append(heading);
      }

      const grid = ownerDoc.createElement("div");
      grid.className = "fui-ip-grid";
      grid.style.setProperty("--fui-ip-cols", String(cols));

      for (const opt of listed.items) {
        const selected = !opts.isCleared && opts.value === opt.id;
        const btn = ownerDoc.createElement("button");
        btn.type = "button";
        btn.className = "fui-ip-cell";
        btn.setAttribute("aria-pressed", String(selected));
        btn.setAttribute("aria-label", opt.label);
        const tooltip = getIconCellTooltip(opt);
        if (tooltip) btn.dataset.tooltip = tooltip;
        btn.dataset.iconId = opt.id;

        const glyph = ownerDoc.createElement("span");
        glyph.className = "fui-ip-glyph";
        btn.append(fill(glyph, drawIcon(opt, selected)));
        btn.addEventListener("pointerenter", () => showName(opt));
        btn.addEventListener("focus", () => showName(opt));
        btn.addEventListener("click", () => {
          opts.onSelect(opt.id);
          if (opts.closeOnSelect !== false) opts.onClose();
        });
        grid.append(btn);
      }

      section.append(grid);
      body.append(section);
    }
  };

  const renderFooter = () => {
    const labels = text();
    const showReset = Boolean(opts.resetValue && opts.resetValue !== opts.value);
    const hasFooter = Boolean(opts.allowClear || showReset || opts.footer);
    footerEl.hidden = !hasFooter;
    footerEl.replaceChildren();
    if (!hasFooter) return;

    const actions = ownerDoc.createElement("div");
    actions.className = "fui-ip-footer-actions";
    if (opts.allowClear) {
      const btn = ownerDoc.createElement("button");
      btn.type = "button";
      btn.className = "fui-ip-footer-btn";
      btn.setAttribute("aria-pressed", String(Boolean(opts.isCleared)));
      btn.textContent = labels.clearIcon;
      btn.addEventListener("click", () => {
        opts.onClear?.();
        if (opts.closeOnSelect !== false) opts.onClose();
      });
      actions.append(btn);
    }
    if (showReset && opts.resetValue) {
      const resetId = opts.resetValue;
      const btn = ownerDoc.createElement("button");
      btn.type = "button";
      btn.className = "fui-ip-footer-btn";
      btn.textContent = labels.reset;
      btn.addEventListener("click", () => {
        opts.onSelect(resetId);
        if (opts.closeOnSelect !== false) opts.onClose();
      });
      actions.append(btn);
    }
    footerEl.append(actions);
    if (opts.footer) footerEl.append(opts.footer);
  };

  const syncAll = () => {
    const labels = text();
    panel.className = opts.className ? `fui-icon-picker ${opts.className}` : "fui-icon-picker";
    panel.setAttribute("aria-label", labels.dialog);
    if (opts.reducedMotion) panel.dataset.fuiReducedMotion = "true";
    else delete panel.dataset.fuiReducedMotion;

    const searchable = opts.searchable !== false;
    searchWrap.hidden = !searchable;
    searchInput.setAttribute("aria-label", labels.searchAriaLabel);
    searchInput.placeholder = labels.searchPlaceholder;
    clearBtn.setAttribute("aria-label", labels.clearSearch);
    clearBtn.dataset.tooltip = labels.clearSearch;
    clearBtn.hidden = query.length === 0;

    renderCells();
    showName(undefined);
    renderFooter();
    position();
  };

  searchInput.addEventListener("input", () => search(searchInput.value));

  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      const matches = filterIconOptions(opts.options, query);
      if (matches.length === 1) {
        event.preventDefault();
        opts.onSelect(matches[0].id);
        if (opts.closeOnSelect !== false) opts.onClose();
      }
    } else if (event.key === "ArrowDown") {
      const first = body.querySelector<HTMLButtonElement>(".fui-ip-cell");
      if (first) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  clearBtn.addEventListener("click", () => {
    searchInput.value = "";
    search("");
    searchInput.focus();
  });

  body.addEventListener("keydown", (event) => {
    const target = event.target as HTMLElement | null;
    if (!target || !target.matches(".fui-ip-cell")) return;
    const cells = Array.from(body.querySelectorAll<HTMLButtonElement>(".fui-ip-cell"));
    const idx = cells.indexOf(target as HTMLButtonElement);
    if (idx === -1) return;
    const cols = Math.max(1, Math.floor(opts.columns ?? 5));
    let nextIdx: number | null = null;
    if (event.key === "ArrowRight") nextIdx = Math.min(cells.length - 1, idx + 1);
    else if (event.key === "ArrowLeft") nextIdx = Math.max(0, idx - 1);
    else if (event.key === "ArrowDown") nextIdx = Math.min(cells.length - 1, idx + cols);
    else if (event.key === "ArrowUp") nextIdx = Math.max(0, idx - cols);
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = cells.length - 1;
    if (nextIdx === null) return;
    event.preventDefault();
    event.stopPropagation();
    cells[nextIdx]?.focus();
  });

  const onOutsideClick = (event: MouseEvent) => {
    const target = event.target as Node;
    if (panel.contains(target) || opts.anchor.contains(target)) return;
    opts.onClose();
  };
  const onEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    opts.onClose();
  };

  body.addEventListener("pointerleave", () => showName(undefined));
  categories.addEventListener("keydown", (event) =>
    moveInIconCategories(event, Array.from(categories.querySelectorAll<HTMLElement>("button"))),
  );

  panel.append(searchWrap, main, preview, footerEl);
  host.append(panel);

  const detachTooltips = opts.manageTooltips === false ? () => {} : attachTooltipHost(panel);
  ownerDoc.addEventListener("mousedown", onOutsideClick);
  ownerDoc.addEventListener("keydown", onEscape, true);
  window.addEventListener("resize", position);
  window.addEventListener("scroll", position, true);

  const syncOpenState = (nextOpen: boolean) => {
    if (nextOpen) {
      if (closeTimer !== null) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
      delete panel.dataset.closing;
      panel.removeAttribute("aria-hidden");
      panel.setAttribute("role", "dialog");
      if (!panel.parentNode) host.append(panel);
      syncAll();
      if (opts.searchable !== false) searchInput.focus();
      return;
    }
    if (!panel.parentNode) return;
    if (opts.reducedMotion || isReducedMotionActive(panel)) {
      panel.remove();
      return;
    }
    panel.dataset.closing = "true";
    panel.setAttribute("aria-hidden", "true");
    panel.removeAttribute("role");
    if (closeTimer !== null) clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      closeTimer = null;
      if (!destroyed && opts.open === false) panel.remove();
    }, OVERLAY_EXIT_MS);
  };

  syncAll();
  if (opts.open === false) panel.remove();
  else if (opts.searchable !== false) searchInput.focus();

  return {
    element: panel,
    update(partial) {
      if (destroyed) return;
      const prevOpen = opts.open;
      opts = { ...opts, ...partial };
      if (partial.open !== undefined && partial.open !== prevOpen) {
        syncOpenState(partial.open);
      }
      if (opts.open !== false) syncAll();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (closeTimer !== null) clearTimeout(closeTimer);
      detachTooltips();
      scroller.destroy();
      ownerDoc.removeEventListener("mousedown", onOutsideClick);
      ownerDoc.removeEventListener("keydown", onEscape, true);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      panel.remove();
    },
  };
}

export const createIconPickerPopover = mountIconPickerPopover;
