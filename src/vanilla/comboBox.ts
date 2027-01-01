import { ICONS } from "../core/icons.js";
import {
  CHIP_EXIT_MS,
  COMBOBOX_PLUS_SVG,
  OVERLAY_EXIT_MS,
  SELECT_CHECK_SVG,
  SELECT_CHEVRON_SVG,
  addUniqueComboValue,
  canCreateCustomComboValue,
  computeSelectMenuPosition,
  filterComboBoxOptions,
  findComboBoxGhostMatch,
  getEdgeEnabledIndex,
  getNextEnabledIndex,
  isReducedMotionActive,
  resolveComboBoxDisplayLabel,
  triggerElementShake,
  type ComboBoxChipPlacement,
  type ComboBoxOption,
  type ControlSize,
} from "../core/primitives.js";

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

let nextComboId = 0;

function isCaretAtEnd(input: HTMLInputElement): boolean {
  return input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
}

/* -------------------------------------------------------------------------
   Single-Value ComboBox (1D Soft Inset Pill Chevron + 2D Ghost Autocomplete)
   ------------------------------------------------------------------------- */
export interface VanillaComboBoxOptions<T extends string = string> {
  options: readonly ComboBoxOption<T>[];
  value: T | null | undefined;
  onChange: (next: T) => void;
  onClear?: () => void;
  placeholder?: string;
  size?: ControlSize;
  allowCustom?: boolean;
  customActionLabel?: string;
  clearable?: boolean;
  emptyMessage?: string;
  disabled?: boolean;
  invalid?: boolean;
  ariaLabel?: string;
  tooltip?: string;
  className?: string;
}

export interface VanillaComboBoxHandle<T extends string = string> {
  element: HTMLDivElement;
  getValue: () => T | null | undefined;
  setValue: (next: T | null | undefined) => void;
  open: () => void;
  close: () => void;
  focus: () => void;
  shake: () => void;
  update: (next: Partial<Omit<VanillaComboBoxOptions<T>, "onChange">>) => void;
  destroy: () => void;
}

export function createComboBox<T extends string = string>(
  initial: VanillaComboBoxOptions<T>,
): VanillaComboBoxHandle<T> {
  const opts: VanillaComboBoxOptions<T> = { ...initial };
  let currentValue = opts.value;
  let isOpen = false;
  let editingText: string | null = null;
  let isFiltering = false;
  let activeIndex = -1;
  let menuEl: HTMLDivElement | null = null;
  let listEl: HTMLDivElement | null = null;
  let closeTimer: ReturnType<typeof setTimeout> | null = null;

  const removeMenuNow = () => {
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    menuEl?.remove();
    menuEl = null;
    listEl = null;
  };

  const listboxId = `fui-combobox-list-${++nextComboId}`;
  const root = makeEl("div", opts.className ? `fui-combobox ${opts.className}` : "fui-combobox");
  const well = makeEl("div", "fui-combobox-well fui-remove-host");
  const inputArea = makeEl("div", "fui-combobox-input-area");

  const ghostEl = makeEl("div", "fui-combobox-ghost");
  ghostEl.setAttribute("aria-hidden", "true");
  const ghostTyped = makeEl("span", "fui-combobox-ghost-typed");
  const ghostRest = makeEl("span", "fui-combobox-ghost-rest");
  const ghostTab = makeEl("span", "fui-combobox-ghost-tab", "Tab");
  ghostEl.append(ghostTyped, ghostRest, ghostTab);

  const input = makeEl("input", "fui-combobox-input");
  input.type = "text";
  input.autocomplete = "off";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-haspopup", "listbox");
  input.setAttribute("aria-autocomplete", "both");

  inputArea.append(ghostEl, input);

  const clearBtn = makeEl("button", "fui-remove fui-combobox-clear");
  clearBtn.type = "button";
  clearBtn.tabIndex = -1;
  clearBtn.setAttribute("aria-label", "Clear Value");
  clearBtn.dataset.tooltip = "Clear Value";
  clearBtn.innerHTML = ICONS.close;

  const toggleBtn = makeEl("button", "fui-combobox-toggle");
  toggleBtn.type = "button";
  toggleBtn.tabIndex = -1;
  const chevron = makeEl("span", "fui-combobox-chevron");
  chevron.setAttribute("aria-hidden", "true");
  chevron.innerHTML = SELECT_CHEVRON_SVG;
  toggleBtn.appendChild(chevron);

  well.append(inputArea, clearBtn, toggleBtn);
  root.appendChild(well);

  const getInputText = () =>
    editingText ?? resolveComboBoxDisplayLabel(opts.options, currentValue);

  const getFiltered = () =>
    filterComboBoxOptions(opts.options, getInputText(), isFiltering);

  const getGhost = () =>
    findComboBoxGhostMatch(opts.options, getInputText(), isFiltering);

  const getCanCreate = () =>
    canCreateCustomComboValue(opts.options, getInputText(), Boolean(opts.allowCustom));

  const syncWell = () => {
    const text = getInputText();
    root.className = opts.className ? `fui-combobox ${opts.className}` : "fui-combobox";
    well.dataset.size = opts.size ?? "md";
    if (isOpen) well.dataset.open = "true";
    else delete well.dataset.open;
    if (opts.invalid) well.dataset.invalid = "true";
    else delete well.dataset.invalid;
    if (opts.disabled) well.dataset.disabled = "true";
    else delete well.dataset.disabled;
    if (opts.tooltip) well.dataset.tooltip = opts.tooltip;
    else delete well.dataset.tooltip;

    if (input.value !== text) input.value = text;
    input.placeholder = opts.placeholder ?? "Type or select…";
    input.disabled = Boolean(opts.disabled);
    input.setAttribute("aria-expanded", String(isOpen));
    if (isOpen) input.setAttribute("aria-controls", listboxId);
    else input.removeAttribute("aria-controls");
    if (opts.ariaLabel) input.setAttribute("aria-label", opts.ariaLabel);
    else input.removeAttribute("aria-label");
    if (opts.invalid) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");

    const ghost = getGhost();
    if (ghost) {
      ghostEl.hidden = false;
      ghostTyped.textContent = text;
      ghostRest.textContent = ghost.rest;
    } else {
      ghostEl.hidden = true;
    }

    const showClear = (opts.clearable ?? true) && text.length > 0 && !opts.disabled;
    clearBtn.hidden = !showClear;
    toggleBtn.disabled = Boolean(opts.disabled);
    const toggleLabel = isOpen ? "Close Presets" : "Show Presets";
    toggleBtn.setAttribute("aria-label", toggleLabel);
    toggleBtn.dataset.tooltip = toggleLabel;
  };

  const positionMenu = () => {
    if (!menuEl) return;
    const rect = well.getBoundingClientRect();
    const preferred = Math.max(menuEl.scrollHeight, 80);
    const pos = computeSelectMenuPosition(rect, preferred, {
      width: window.innerWidth || document.documentElement.clientWidth || 1280,
      height: window.innerHeight || document.documentElement.clientHeight || 720,
    });
    menuEl.dataset.side = pos.side;
    menuEl.style.left = `${pos.left}px`;
    menuEl.style.top = `${pos.top}px`;
    menuEl.style.width = `${pos.width}px`;
    menuEl.style.maxHeight = `${pos.maxHeight}px`;
  };

  const commitTextOnExit = (text: string | null) => {
    if (text === null || !opts.allowCustom) return;
    const trimmed = text.trim();
    if (!trimmed) {
      if ((opts.clearable ?? true) && currentValue) {
        currentValue = "" as T;
        if (opts.onClear) opts.onClear();
        else opts.onChange("" as T);
      }
      return;
    }
    const exact = opts.options.find(
      (opt) =>
        !opt.disabled &&
        (opt.label.toLowerCase() === trimmed.toLowerCase() ||
          opt.value.toLowerCase() === trimmed.toLowerCase()),
    );
    if (exact) {
      if (exact.value !== currentValue) {
        currentValue = exact.value;
        opts.onChange(exact.value);
      }
    } else if (trimmed !== currentValue) {
      currentValue = trimmed as T;
      opts.onChange(trimmed as T);
    }
  };

  const selectOption = (opt: ComboBoxOption<T>) => {
    if (opt.disabled) return;
    currentValue = opt.value;
    editingText = null;
    isFiltering = false;
    closeMenu("silent");
    opts.onChange(opt.value);
    input.focus();
  };

  const commitCustom = () => {
    if (!getCanCreate()) return;
    const trimmed = getInputText().trim() as T;
    currentValue = trimmed;
    editingText = null;
    isFiltering = false;
    closeMenu("silent");
    opts.onChange(trimmed);
    input.focus();
  };

  const renderMenu = () => {
    if (!menuEl || !listEl) return;
    const filtered = getFiltered();
    const canCreate = getCanCreate();
    listEl.replaceChildren();
    menuEl.querySelectorAll(".fui-combobox-divider--create, .fui-combobox-create").forEach((n) => n.remove());

    if (filtered.length === 0) {
      if (!canCreate) {
        listEl.appendChild(makeEl("div", "fui-select-empty", opts.emptyMessage ?? "No matching options"));
      }
    } else {
      let lastGroup: string | undefined;
      filtered.forEach((opt, idx) => {
        if (opt.group && opt.group !== lastGroup) {
          if (lastGroup !== undefined) {
            listEl?.appendChild(makeEl("div", "fui-combobox-divider"));
          }
          listEl?.appendChild(makeEl("div", "fui-combobox-group", opt.group));
          lastGroup = opt.group;
        }
        const btn = makeEl("button", "fui-select-option");
        btn.id = `${listboxId}-opt-${idx}`;
        btn.type = "button";
        btn.setAttribute("role", "option");
        const isSelected = opt.value === currentValue;
        btn.setAttribute("aria-selected", String(isSelected));
        btn.disabled = Boolean(opt.disabled);
        if (idx === activeIndex) btn.dataset.active = "true";

        const copy = makeEl("span", "fui-select-option-copy");
        copy.appendChild(makeEl("span", "fui-select-option-label", opt.label));
        if (opt.description) {
          copy.appendChild(makeEl("span", "fui-select-option-desc", opt.description));
        }
        btn.appendChild(copy);
        if (isSelected) {
          const check = makeEl("span", "fui-select-check");
          check.innerHTML = SELECT_CHECK_SVG;
          btn.appendChild(check);
        }
        btn.addEventListener("mousedown", (event) => event.preventDefault());
        btn.addEventListener("mouseenter", () => {
          if (!opt.disabled) {
            activeIndex = idx;
            renderMenu();
          }
        });
        btn.addEventListener("click", () => selectOption(opt));
        listEl?.appendChild(btn);
      });
    }

    if (canCreate) {
      if (filtered.length > 0) {
        menuEl.appendChild(makeEl("div", "fui-combobox-divider fui-combobox-divider--create"));
      }
      const createBtn = makeEl("button", "fui-combobox-create");
      createBtn.type = "button";
      if (filtered.length === 0) createBtn.dataset.active = "true";
      const main = makeEl("span", "fui-combobox-create-main");
      const plus = makeEl("span", "fui-combobox-create-plus");
      plus.setAttribute("aria-hidden", "true");
      plus.innerHTML = COMBOBOX_PLUS_SVG;
      const label = makeEl("span", undefined, opts.customActionLabel ?? "Use custom");
      const val = makeEl("span", "fui-combobox-create-value", `“${getInputText().trim()}”`);
      main.append(plus, label, val);
      createBtn.append(main, makeEl("span", "fui-combobox-kbd", "Enter"));
      createBtn.addEventListener("mousedown", (event) => event.preventDefault());
      createBtn.addEventListener("click", commitCustom);
      menuEl.appendChild(createBtn);
    }

    if (isOpen && activeIndex >= 0 && activeIndex < filtered.length) {
      input.setAttribute("aria-activedescendant", `${listboxId}-opt-${activeIndex}`);
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  };

  const onOutsidePointer = (event: PointerEvent) => {
    const target = event.target as Node | null;
    if (!target) return;
    if (well.contains(target) || menuEl?.contains(target)) return;
    closeMenu("commit");
  };

  const onReposition = () => positionMenu();

  const closeMenu = (mode: "commit" | "revert" | "silent" = "commit", immediate = false) => {
    if (mode === "commit") {
      commitTextOnExit(editingText);
    }
    editingText = null;
    isFiltering = false;
    activeIndex = -1;
    if (isOpen) {
      isOpen = false;
      document.removeEventListener("pointerdown", onOutsidePointer, true);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
      if (immediate || isReducedMotionActive(well) || !menuEl) {
        removeMenuNow();
      } else {
        const closingEl = menuEl;
        closingEl.dataset.closing = "true";
        closingEl.setAttribute("aria-hidden", "true");
        listEl?.removeAttribute("role");
        if (closeTimer !== null) clearTimeout(closeTimer);
        closeTimer = setTimeout(() => {
          closeTimer = null;
          if (menuEl === closingEl) removeMenuNow();
        }, OVERLAY_EXIT_MS);
      }
    }
    input.removeAttribute("aria-activedescendant");
    syncWell();
  };

  const openMenu = () => {
    if (opts.disabled || isOpen) return;
    removeMenuNow();
    isOpen = true;
    const filtered = getFiltered();
    const curIdx = filtered.findIndex((o) => o.value === currentValue && !o.disabled);
    activeIndex = curIdx >= 0 ? curIdx : getEdgeEnabledIndex(filtered, "first");

    menuEl = makeEl("div", "fui-select-menu");
    listEl = makeEl("div", "fui-select-list");
    listEl.id = listboxId;
    listEl.setAttribute("role", "listbox");
    if (opts.ariaLabel) listEl.setAttribute("aria-label", opts.ariaLabel);
    menuEl.appendChild(listEl);
    document.body.appendChild(menuEl);

    renderMenu();
    positionMenu();
    syncWell();

    document.addEventListener("pointerdown", onOutsidePointer, true);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
  };

  input.addEventListener("focus", () => {
    if (!isOpen) {
      isFiltering = false;
      openMenu();
    }
  });

  input.addEventListener("blur", (event) => {
    const related = event.relatedTarget as Node | null;
    if (related && (well.contains(related) || menuEl?.contains(related))) return;
    closeMenu("commit");
  });

  input.addEventListener("input", () => {
    editingText = input.value;
    isFiltering = true;
    if (!isOpen) openMenu();
    activeIndex = getEdgeEnabledIndex(getFiltered(), "first");
    syncWell();
    renderMenu();
    positionMenu();
  });

  input.addEventListener("keydown", (event) => {
    if (opts.disabled) return;
    const filtered = getFiltered();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!isOpen) {
        isFiltering = false;
        openMenu();
      } else {
        activeIndex = getNextEnabledIndex(filtered, activeIndex, 1);
        renderMenu();
      }
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!isOpen) {
        isFiltering = false;
        openMenu();
      } else {
        activeIndex = getNextEnabledIndex(filtered, activeIndex, -1);
        renderMenu();
      }
      return;
    }
    const ghost = getGhost();
    if ((event.key === "Tab" || (event.key === "ArrowRight" && isCaretAtEnd(input))) && ghost) {
      event.preventDefault();
      editingText = ghost.option.label;
      isFiltering = true;
      const nextFiltered = getFiltered();
      const hitIdx = nextFiltered.findIndex((o) => o.value === ghost.option.value);
      activeIndex = hitIdx >= 0 ? hitIdx : getEdgeEnabledIndex(nextFiltered, "first");
      syncWell();
      renderMenu();
      positionMenu();
      return;
    }
    if (event.key === "Tab" && isOpen) {
      closeMenu("commit");
      return;
    }
    if (event.key === "Escape") {
      if (isOpen || editingText !== null) {
        event.preventDefault();
        closeMenu("revert");
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (!isOpen) {
        isFiltering = false;
        openMenu();
        return;
      }
      if (activeIndex >= 0 && activeIndex < filtered.length && !filtered[activeIndex].disabled) {
        selectOption(filtered[activeIndex]);
      } else if (getCanCreate()) {
        commitCustom();
      } else {
        closeMenu("commit");
      }
    }
  });

  clearBtn.addEventListener("mousedown", (event) => event.preventDefault());
  clearBtn.addEventListener("click", () => {
    editingText = null;
    isFiltering = false;
    currentValue = "" as T;
    if (opts.onClear) opts.onClear();
    else opts.onChange("" as T);
    if (!isOpen) openMenu();
    else {
      activeIndex = getEdgeEnabledIndex(getFiltered(), "first");
      syncWell();
      renderMenu();
      positionMenu();
    }
    input.focus();
  });

  toggleBtn.addEventListener("mousedown", (event) => event.preventDefault());
  toggleBtn.addEventListener("click", () => {
    if (isOpen) {
      closeMenu("commit");
    } else {
      isFiltering = false;
      openMenu();
      input.focus();
    }
  });

  syncWell();

  return {
    element: root,
    getValue: () => currentValue,
    setValue(next) {
      currentValue = next;
      editingText = null;
      isFiltering = false;
      syncWell();
      if (isOpen) renderMenu();
    },
    open: () => {
      isFiltering = false;
      openMenu();
    },
    close: () => closeMenu("silent"),
    focus: () => input.focus(),
    shake: () => triggerElementShake(well),
    update(next) {
      Object.assign(opts, next);
      if ("value" in next) {
        currentValue = next.value;
        editingText = null;
      }
      syncWell();
      if (isOpen) {
        renderMenu();
        positionMenu();
      }
    },
    destroy() {
      closeMenu("silent", true);
      removeMenuNow();
      root.remove();
    },
  };
}

/* -------------------------------------------------------------------------
   Multi-Value ComboBox (3C Chip Tray Below + Opt-In 3A Inline Chips)
   ------------------------------------------------------------------------- */
export interface VanillaMultiComboBoxOptions {
  options: readonly ComboBoxOption<string>[];
  values: readonly string[];
  onChange: (next: string[]) => void;
  chipPlacement?: ComboBoxChipPlacement;
  placeholder?: string;
  size?: ControlSize;
  allowCustom?: boolean;
  customActionLabel?: string;
  clearable?: boolean;
  emptyMessage?: string;
  disabled?: boolean;
  invalid?: boolean;
  ariaLabel?: string;
  tooltip?: string;
  className?: string;
}

export interface VanillaMultiComboBoxHandle {
  element: HTMLDivElement;
  getValues: () => readonly string[];
  setValues: (next: readonly string[]) => void;
  open: () => void;
  close: () => void;
  focus: () => void;
  shake: () => void;
  update: (next: Partial<Omit<VanillaMultiComboBoxOptions, "onChange">>) => void;
  destroy: () => void;
}

export function createMultiComboBox(
  initial: VanillaMultiComboBoxOptions,
): VanillaMultiComboBoxHandle {
  const opts: VanillaMultiComboBoxOptions = { ...initial };
  let currentValues = [...opts.values];
  const staticChipValues = new Set<string>(currentValues);
  let query = "";
  let isOpen = false;
  let activeIndex = -1;
  let menuEl: HTMLDivElement | null = null;
  let listEl: HTMLDivElement | null = null;
  let closeTimer: ReturnType<typeof setTimeout> | null = null;
  const leavingChips = new Set<string>();
  const chipExitTimers = new Map<string, ReturnType<typeof setTimeout>>();

  const removeMenuNow = () => {
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    menuEl?.remove();
    menuEl = null;
    listEl = null;
  };

  const trackRemovedValues = (previous: readonly string[], next: readonly string[]) => {
    const nextSet = new Set(next);
    for (const val of next) {
      leavingChips.delete(val);
      const t = chipExitTimers.get(val);
      if (t !== undefined) {
        clearTimeout(t);
        chipExitTimers.delete(val);
      }
    }
    if (isReducedMotionActive(well)) return;
    for (const val of previous) {
      if (nextSet.has(val) || leavingChips.has(val)) continue;
      leavingChips.add(val);
      const t = setTimeout(() => {
        chipExitTimers.delete(val);
        leavingChips.delete(val);
        syncWell();
      }, CHIP_EXIT_MS);
      chipExitTimers.set(val, t);
    }
  };

  const listboxId = `fui-multicombobox-list-${++nextComboId}`;
  const root = makeEl("div", opts.className ? `fui-combobox ${opts.className}` : "fui-combobox");
  const well = makeEl("div", "fui-combobox-well fui-remove-host");
  const contentHost = makeEl("div", "fui-combobox-input-area");
  const inputWrap = makeEl("div", "fui-combobox-chip-input-wrap");

  const ghostEl = makeEl("div", "fui-combobox-ghost");
  ghostEl.setAttribute("aria-hidden", "true");
  const ghostTyped = makeEl("span", "fui-combobox-ghost-typed");
  const ghostRest = makeEl("span", "fui-combobox-ghost-rest");
  const ghostTab = makeEl("span", "fui-combobox-ghost-tab", "Tab");
  ghostEl.append(ghostTyped, ghostRest, ghostTab);

  const input = makeEl("input", "fui-combobox-input");
  input.type = "text";
  input.autocomplete = "off";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-haspopup", "listbox");
  input.setAttribute("aria-autocomplete", "both");

  const clearBtn = makeEl("button", "fui-remove fui-combobox-clear");
  clearBtn.type = "button";
  clearBtn.tabIndex = -1;
  clearBtn.setAttribute("aria-label", "Clear All");
  clearBtn.dataset.tooltip = "Clear All";
  clearBtn.innerHTML = ICONS.close;

  const toggleBtn = makeEl("button", "fui-combobox-toggle");
  toggleBtn.type = "button";
  toggleBtn.tabIndex = -1;
  const chevron = makeEl("span", "fui-combobox-chevron");
  chevron.setAttribute("aria-hidden", "true");
  chevron.innerHTML = SELECT_CHEVRON_SVG;
  toggleBtn.appendChild(chevron);

  const chipTray = makeEl("div", "fui-combobox-chip-tray");
  chipTray.setAttribute("aria-label", "Selected Values");

  well.append(contentHost, clearBtn, toggleBtn);
  root.append(well, chipTray);

  const getPlacement = (): ComboBoxChipPlacement => opts.chipPlacement ?? "below";

  const getFiltered = () =>
    filterComboBoxOptions(opts.options, query, query.trim().length > 0);

  const getGhost = () =>
    findComboBoxGhostMatch(opts.options, query, query.trim().length > 0, currentValues);

  const getCanCreate = () =>
    canCreateCustomComboValue(opts.options, query, Boolean(opts.allowCustom), currentValues);

  let keepClosed = false;
  const getRemoveButtons = () => [...root.querySelectorAll<HTMLButtonElement>(".fui-combobox-chip-remove:enabled")];

  const buildChipEl = (val: string, leaving = false, isInitial = false) => {
    const label = resolveComboBoxDisplayLabel(opts.options, val);
    const slot = makeEl("span", "fui-chip-slot");
    if (leaving) {
      slot.dataset.leaving = "true";
      slot.setAttribute("aria-hidden", "true");
    } else if (isInitial) {
      slot.dataset.initial = "true";
    }
    const inner = makeEl("span", "fui-chip-slot-inner");
    const chip = makeEl("span", "fui-combobox-chip fui-remove-host");
    chip.appendChild(makeEl("span", "fui-combobox-chip-text fui-truncate", label));
    if (!opts.disabled) {
      const rm = makeEl("button", "fui-remove fui-combobox-chip-remove");
      rm.type = "button";
      rm.setAttribute("aria-label", `Remove ${label}`);
      rm.dataset.tooltip = `Remove ${label}\nOr middle-click it`;
      rm.innerHTML = ICONS.close;
      rm.disabled = leaving;
      rm.addEventListener("mousedown", (event) => event.preventDefault());
      const removeChip = () => {
        const prev = currentValues;
        currentValues = currentValues.filter((item) => item !== val);
        trackRemovedValues(prev, currentValues);
        opts.onChange([...currentValues]);
        syncWell();
        if (isOpen) {
          renderMenu();
          positionMenu();
        }
      };
      rm.addEventListener("click", (event) => {
        event.stopPropagation();
        // With the keyboard, the focus would be lost with the chip. A click never moves it, so the list stays as it was.
        const index = event.detail === 0 ? getRemoveButtons().indexOf(rm) : -1;
        removeChip();
        if (index < 0) return;
        const buttons = getRemoveButtons();
        const next = buttons[Math.min(index, buttons.length - 1)];
        if (next) {
          next.focus();
          return;
        }
        keepClosed = true;
        input.focus();
        keepClosed = false;
      });
      if (!leaving) {
        chip.addEventListener("mousedown", (event) => {
          // Else the middle button starts scrolling the page.
          if (event.button === 1) event.preventDefault();
        });
        chip.addEventListener("auxclick", (event) => {
          if (event.button !== 1) return;
          event.preventDefault();
          event.stopPropagation();
          removeChip();
        });
      }
      chip.appendChild(rm);
    }
    inner.appendChild(chip);
    slot.appendChild(inner);
    return slot;
  };

  const syncWell = () => {
    const placement = getPlacement();
    root.className = opts.className ? `fui-combobox ${opts.className}` : "fui-combobox";
    well.dataset.size = opts.size ?? "md";
    if (isOpen) well.dataset.open = "true";
    else delete well.dataset.open;
    if (opts.invalid) well.dataset.invalid = "true";
    else delete well.dataset.invalid;
    if (opts.disabled) well.dataset.disabled = "true";
    else delete well.dataset.disabled;
    if (opts.tooltip) well.dataset.tooltip = opts.tooltip;
    else delete well.dataset.tooltip;

    // Rebuild chips in the active container without recreating the focused input node
    contentHost.className =
      placement === "inline" ? "fui-combobox-chip-well" : "fui-combobox-input-area";
    input.className = placement === "inline" ? "fui-combobox-chip-input" : "fui-combobox-input";

    contentHost.querySelectorAll(".fui-chip-slot, .fui-combobox-chip").forEach((n) => n.remove());
    for (const existing of [...staticChipValues]) {
      if (!currentValues.includes(existing)) {
        staticChipValues.delete(existing);
      }
    }
    const combinedValues: Array<{ value: string; leaving: boolean }> = [
      ...currentValues.map((value) => ({ value, leaving: false })),
      ...[...leavingChips]
        .filter((value) => !currentValues.includes(value))
        .map((value) => ({ value, leaving: true })),
    ];
    if (placement === "inline") {
      if (inputWrap.parentNode !== contentHost) {
        contentHost.replaceChildren();
        inputWrap.replaceChildren(ghostEl, input);
        contentHost.appendChild(inputWrap);
      }
      for (const item of combinedValues) {
        const isInitial = !item.leaving && staticChipValues.has(item.value);
        contentHost.insertBefore(buildChipEl(item.value, item.leaving, isInitial), inputWrap);
        if (!item.leaving) staticChipValues.add(item.value);
      }
      chipTray.replaceChildren();
      chipTray.hidden = true;
    } else {
      if (input.parentNode !== contentHost) {
        contentHost.replaceChildren(ghostEl, input);
      }
      chipTray.replaceChildren();
      for (const item of combinedValues) {
        const isInitial = !item.leaving && staticChipValues.has(item.value);
        chipTray.appendChild(buildChipEl(item.value, item.leaving, isInitial));
        if (!item.leaving) staticChipValues.add(item.value);
      }
      chipTray.hidden = combinedValues.length === 0;
    }

    if (input.value !== query) input.value = query;
    input.placeholder =
      placement === "inline" && currentValues.length > 0
        ? "Add…"
        : (opts.placeholder ?? "Filter or add tags…");
    input.disabled = Boolean(opts.disabled);
    input.setAttribute("aria-expanded", String(isOpen));
    if (isOpen) input.setAttribute("aria-controls", listboxId);
    else input.removeAttribute("aria-controls");
    if (opts.ariaLabel) input.setAttribute("aria-label", opts.ariaLabel);
    else input.removeAttribute("aria-label");
    if (opts.invalid) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");

    const ghost = getGhost();
    if (ghost) {
      ghostEl.hidden = false;
      ghostTyped.textContent = query;
      ghostRest.textContent = ghost.rest;
    } else {
      ghostEl.hidden = true;
    }

    const showClear =
      (opts.clearable ?? true) && (currentValues.length > 0 || query.length > 0) && !opts.disabled;
    clearBtn.hidden = !showClear;
    toggleBtn.disabled = Boolean(opts.disabled);
    const toggleLabel = isOpen ? "Close Options" : "Show Options";
    toggleBtn.setAttribute("aria-label", toggleLabel);
    toggleBtn.dataset.tooltip = toggleLabel;
  };

  const positionMenu = () => {
    if (!menuEl) return;
    const rect = well.getBoundingClientRect();
    const preferred = Math.max(menuEl.scrollHeight, 80);
    const pos = computeSelectMenuPosition(rect, preferred, {
      width: window.innerWidth || document.documentElement.clientWidth || 1280,
      height: window.innerHeight || document.documentElement.clientHeight || 720,
    });
    menuEl.dataset.side = pos.side;
    menuEl.style.left = `${pos.left}px`;
    menuEl.style.top = `${pos.top}px`;
    menuEl.style.width = `${pos.width}px`;
    menuEl.style.maxHeight = `${pos.maxHeight}px`;
  };

  const toggleVal = (val: string) => {
    const prev = currentValues;
    if (currentValues.includes(val)) {
      currentValues = currentValues.filter((item) => item !== val);
    } else {
      currentValues = [...currentValues, val];
    }
    trackRemovedValues(prev, currentValues);
    query = "";
    activeIndex = getEdgeEnabledIndex(opts.options, "first");
    opts.onChange([...currentValues]);
    syncWell();
    if (isOpen) {
      renderMenu();
      positionMenu();
    }
    input.focus();
  };

  const addCustomTag = () => {
    if (!getCanCreate()) return;
    const next = addUniqueComboValue(currentValues, query);
    query = "";
    activeIndex = getEdgeEnabledIndex(opts.options, "first");
    if (next.length !== currentValues.length) {
      currentValues = next;
      opts.onChange([...currentValues]);
    }
    syncWell();
    if (isOpen) {
      renderMenu();
      positionMenu();
    }
    input.focus();
  };

  const renderMenu = () => {
    if (!menuEl || !listEl) return;
    const filtered = getFiltered();
    const canCreate = getCanCreate();
    const selectedSet = new Set(currentValues);
    listEl.replaceChildren();
    menuEl.querySelectorAll(".fui-combobox-divider--create, .fui-combobox-create").forEach((n) => n.remove());

    if (filtered.length === 0) {
      if (!canCreate) {
        listEl.appendChild(makeEl("div", "fui-select-empty", opts.emptyMessage ?? "No matching options"));
      }
    } else {
      let lastGroup: string | undefined;
      filtered.forEach((opt, idx) => {
        if (opt.group && opt.group !== lastGroup) {
          if (lastGroup !== undefined) {
            listEl?.appendChild(makeEl("div", "fui-combobox-divider"));
          }
          listEl?.appendChild(makeEl("div", "fui-combobox-group", opt.group));
          lastGroup = opt.group;
        }
        const btn = makeEl("button", "fui-select-option");
        btn.id = `${listboxId}-opt-${idx}`;
        btn.type = "button";
        btn.setAttribute("role", "option");
        const isSelected = selectedSet.has(opt.value);
        btn.setAttribute("aria-selected", String(isSelected));
        btn.disabled = Boolean(opt.disabled);
        if (idx === activeIndex) btn.dataset.active = "true";

        const left = makeEl("span", "fui-combobox-option-left");
        const cb = makeEl("input", "fui-combobox-checkbox");
        cb.type = "checkbox";
        cb.checked = isSelected;
        cb.tabIndex = -1;
        cb.readOnly = true;
        cb.setAttribute("aria-hidden", "true");

        const copy = makeEl("span", "fui-select-option-copy");
        copy.appendChild(makeEl("span", "fui-select-option-label", opt.label));
        if (opt.description) {
          copy.appendChild(makeEl("span", "fui-select-option-desc", opt.description));
        }
        left.append(cb, copy);
        btn.appendChild(left);

        btn.addEventListener("mousedown", (event) => event.preventDefault());
        btn.addEventListener("mouseenter", () => {
          if (!opt.disabled) {
            activeIndex = idx;
            renderMenu();
          }
        });
        btn.addEventListener("click", () => {
          if (!opt.disabled) toggleVal(opt.value);
        });
        listEl?.appendChild(btn);
      });
    }

    if (canCreate) {
      if (filtered.length > 0) {
        menuEl.appendChild(makeEl("div", "fui-combobox-divider fui-combobox-divider--create"));
      }
      const createBtn = makeEl("button", "fui-combobox-create");
      createBtn.type = "button";
      if (filtered.length === 0) createBtn.dataset.active = "true";
      const main = makeEl("span", "fui-combobox-create-main");
      const plus = makeEl("span", "fui-combobox-create-plus");
      plus.setAttribute("aria-hidden", "true");
      plus.innerHTML = COMBOBOX_PLUS_SVG;
      const label = makeEl("span", undefined, opts.customActionLabel ?? "Create tag");
      const val = makeEl("span", "fui-combobox-create-value", `“${query.trim()}”`);
      main.append(plus, label, val);
      createBtn.append(main, makeEl("span", "fui-combobox-kbd", "Enter"));
      createBtn.addEventListener("mousedown", (event) => event.preventDefault());
      createBtn.addEventListener("click", addCustomTag);
      menuEl.appendChild(createBtn);
    }

    if (isOpen && activeIndex >= 0 && activeIndex < filtered.length) {
      input.setAttribute("aria-activedescendant", `${listboxId}-opt-${activeIndex}`);
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  };

  const onOutsidePointer = (event: PointerEvent) => {
    const target = event.target as Node | null;
    if (!target) return;
    if (well.contains(target) || menuEl?.contains(target)) return;
    closeMenu(false);
  };

  const onReposition = () => positionMenu();

  const closeMenu = (clearQueryOnClose: boolean, immediate = false) => {
    if (clearQueryOnClose || !opts.allowCustom) {
      query = "";
    }
    activeIndex = -1;
    if (isOpen) {
      isOpen = false;
      document.removeEventListener("pointerdown", onOutsidePointer, true);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
      if (immediate || isReducedMotionActive(well) || !menuEl) {
        removeMenuNow();
      } else {
        const closingEl = menuEl;
        closingEl.dataset.closing = "true";
        closingEl.setAttribute("aria-hidden", "true");
        listEl?.removeAttribute("role");
        listEl?.removeAttribute("aria-multiselectable");
        if (closeTimer !== null) clearTimeout(closeTimer);
        closeTimer = setTimeout(() => {
          closeTimer = null;
          if (menuEl === closingEl) removeMenuNow();
        }, OVERLAY_EXIT_MS);
      }
    }
    input.removeAttribute("aria-activedescendant");
    syncWell();
  };

  const openMenu = () => {
    if (opts.disabled || isOpen) return;
    removeMenuNow();
    isOpen = true;
    activeIndex = getEdgeEnabledIndex(getFiltered(), "first");

    menuEl = makeEl("div", "fui-select-menu");
    listEl = makeEl("div", "fui-select-list");
    listEl.id = listboxId;
    listEl.setAttribute("role", "listbox");
    listEl.setAttribute("aria-multiselectable", "true");
    if (opts.ariaLabel) listEl.setAttribute("aria-label", opts.ariaLabel);
    menuEl.appendChild(listEl);
    document.body.appendChild(menuEl);

    renderMenu();
    positionMenu();
    syncWell();

    document.addEventListener("pointerdown", onOutsidePointer, true);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
  };

  well.addEventListener("click", () => {
    if (!opts.disabled) input.focus();
  });

  input.addEventListener("focus", () => {
    if (!isOpen && !keepClosed) openMenu();
  });

  input.addEventListener("blur", (event) => {
    const related = event.relatedTarget as Node | null;
    if (related && (well.contains(related) || menuEl?.contains(related))) return;
    closeMenu(false);
  });

  input.addEventListener("input", () => {
    query = input.value;
    if (!isOpen) openMenu();
    activeIndex = getEdgeEnabledIndex(getFiltered(), "first");
    syncWell();
    renderMenu();
    positionMenu();
  });

  input.addEventListener("keydown", (event) => {
    if (opts.disabled) return;
    const filtered = getFiltered();
    if (event.key === "Backspace" && getPlacement() === "inline" && query === "" && currentValues.length > 0) {
      event.preventDefault();
      currentValues = currentValues.slice(0, -1);
      opts.onChange([...currentValues]);
      syncWell();
      if (isOpen) {
        renderMenu();
        positionMenu();
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!isOpen) openMenu();
      else {
        activeIndex = getNextEnabledIndex(filtered, activeIndex, 1);
        renderMenu();
      }
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!isOpen) openMenu();
      else {
        activeIndex = getNextEnabledIndex(filtered, activeIndex, -1);
        renderMenu();
      }
      return;
    }
    const ghost = getGhost();
    if ((event.key === "Tab" || (event.key === "ArrowRight" && isCaretAtEnd(input))) && ghost) {
      event.preventDefault();
      query = ghost.option.label;
      const nextFiltered = getFiltered();
      const hitIdx = nextFiltered.findIndex((o) => o.value === ghost.option.value);
      activeIndex = hitIdx >= 0 ? hitIdx : getEdgeEnabledIndex(nextFiltered, "first");
      syncWell();
      renderMenu();
      positionMenu();
      return;
    }
    if (event.key === "Tab" && isOpen) {
      closeMenu(false);
      return;
    }
    if (event.key === "Escape") {
      if (isOpen || query.length > 0) {
        event.preventDefault();
        closeMenu(true);
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (!isOpen) {
        openMenu();
        return;
      }
      if (activeIndex >= 0 && activeIndex < filtered.length && !filtered[activeIndex].disabled) {
        toggleVal(filtered[activeIndex].value);
      } else if (getCanCreate()) {
        addCustomTag();
      }
    }
  });

  clearBtn.addEventListener("mousedown", (event) => event.preventDefault());
  clearBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    query = "";
    if (currentValues.length > 0) {
      currentValues = [];
      opts.onChange([]);
    }
    syncWell();
    if (isOpen) {
      renderMenu();
      positionMenu();
    }
    input.focus();
  });

  toggleBtn.addEventListener("mousedown", (event) => event.preventDefault());
  toggleBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    if (isOpen) closeMenu(false);
    else {
      openMenu();
      input.focus();
    }
  });

  syncWell();

  return {
    element: root,
    getValues: () => [...currentValues],
    setValues(next) {
      const prev = currentValues;
      currentValues = [...next];
      trackRemovedValues(prev, currentValues);
      syncWell();
      if (isOpen) {
        renderMenu();
        positionMenu();
      }
    },
    open: openMenu,
    close: () => closeMenu(false),
    focus: () => input.focus(),
    shake: () => triggerElementShake(well),
    update(next) {
      const prev = currentValues;
      Object.assign(opts, next);
      if ("values" in next && next.values) {
        currentValues = [...next.values];
        trackRemovedValues(prev, currentValues);
      }
      syncWell();
      if (isOpen) {
        renderMenu();
        positionMenu();
      }
    },
    destroy() {
      for (const timer of chipExitTimers.values()) clearTimeout(timer);
      chipExitTimers.clear();
      leavingChips.clear();
      closeMenu(true, true);
      removeMenuNow();
      root.remove();
    },
  };
}
