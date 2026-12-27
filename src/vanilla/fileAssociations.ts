import {
  isAssociationNeedsWindows,
  resolveAssociationBadge,
  sameIdSet,
  summarizeFileAssociations,
  type AssociationEntryStatus,
  type AssociationGroupConfig,
  type AssociationPresetConfig,
  type FileAssociationsStatus,
} from "../core/fileAssociations.js";
import { ICONS } from "../core/icons.js";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgSpan(svg: string, className?: string): HTMLSpanElement {
  const span = el("span", className);
  span.setAttribute("aria-hidden", "true");
  span.style.display = "inline-flex";
  span.innerHTML = svg;
  return span;
}

export interface VanillaFileAssociationsOptions {
  appName: string;
  selectedIds: readonly string[];
  status: FileAssociationsStatus;
  groups?: readonly AssociationGroupConfig[];
  presets?: readonly AssociationPresetConfig[];
  onChangeSelected: (nextIds: string[]) => void;
  onRefreshStatus: () => void;
  onOpenDefaultApps: () => void;
  className?: string;
}

export interface VanillaFileAssociationsHandle {
  element: HTMLDivElement;
  update: (next: Partial<VanillaFileAssociationsOptions>) => void;
  destroy: () => void;
}

/**
 * Vanilla DOM counterpart of `<FileAssociationsPicker />` for non-React Fuzen apps.
 */
export function createFileAssociationsPicker(
  initial: VanillaFileAssociationsOptions,
): VanillaFileAssociationsHandle {
  let opts: VanillaFileAssociationsOptions = { ...initial };
  let filterPending = false;
  let showMore = false;

  const root = el("div", opts.className ? `fui-fa ${opts.className}` : "fui-fa");

  const render = () => {
    root.className = opts.className ? `fui-fa ${opts.className}` : "fui-fa";
    root.replaceChildren();

    const selectedSet = new Set(opts.selectedIds);
    const isRegistered = opts.status.registered && opts.selectedIds.length > 0;
    const summary = summarizeFileAssociations(opts.status.entries, selectedSet, isRegistered);
    const effectiveFilterPending = filterPending && summary.needsWindowsCount > 0;

    if (opts.status.registered && !opts.status.ownedByThisCopy && opts.status.holderPath) {
      const banner = el("div", "fui-fa-owned-banner");
      banner.setAttribute("role", "alert");
      banner.appendChild(document.createTextNode("Currently registered to another copy: "));
      banner.appendChild(el("span", "fui-mono", opts.status.holderPath));
      root.appendChild(banner);
    }

    const toolbar = el("div", "fui-fa-toolbar");
    if (!isRegistered) {
      toolbar.appendChild(
        el("span", "fui-fa-hint", "Not registered in Windows Default Apps yet."),
      );
    } else {
      const pills = el("span", "fui-fa-pills fui-tabular");
      const activePill = el("span", "fui-fa-pill fui-fa-pill--success", `${summary.activeCount} Active`);
      activePill.dataset.tooltip = `${summary.activeCount} active (${summary.instantCount} claimed directly)`;
      pills.appendChild(activePill);
      if (summary.needsWindowsCount > 0) {
        const warnPill = el(
          "span",
          "fui-fa-pill fui-fa-pill--warning",
          `${summary.needsWindowsCount} Needs Windows`,
        );
        warnPill.dataset.tooltip =
          "Windows protects UserChoice defaults — confirm these in Default Apps.";
        pills.appendChild(warnPill);
      }
      toolbar.appendChild(pills);
    }

    const controls = el("div", "fui-fa-controls");
    if (summary.needsWindowsCount > 0) {
      const filterBtn = el("button", "fui-fa-preset", `Needs Windows (${summary.needsWindowsCount})`);
      filterBtn.type = "button";
      filterBtn.setAttribute("aria-pressed", String(effectiveFilterPending));
      filterBtn.dataset.tooltip = "Show only entries that still need Windows Default Apps";
      filterBtn.addEventListener("click", () => {
        filterPending = !filterPending;
        render();
      });
      controls.appendChild(filterBtn);
    }
    for (const preset of opts.presets ?? []) {
      const presetBtn = el("button", "fui-fa-preset", preset.label);
      presetBtn.type = "button";
      presetBtn.setAttribute("aria-pressed", String(sameIdSet(selectedSet, preset.ids)));
      if (preset.tooltip) presetBtn.dataset.tooltip = preset.tooltip;
      presetBtn.addEventListener("click", () => opts.onChangeSelected([...preset.ids].sort()));
      controls.appendChild(presetBtn);
    }
    const refreshBtn = el("button", "fui-fa-refresh");
    refreshBtn.type = "button";
    refreshBtn.setAttribute("aria-label", "Refresh Association Status");
    refreshBtn.dataset.tooltip = "Refresh Association Status";
    refreshBtn.appendChild(svgSpan(ICONS.refreshCw));
    refreshBtn.addEventListener("click", () => opts.onRefreshStatus());
    controls.appendChild(refreshBtn);
    toolbar.appendChild(controls);
    root.appendChild(toolbar);

    const buildRow = (entry: AssociationEntryStatus): HTMLLabelElement | null => {
      const checked = selectedSet.has(entry.id);
      if (effectiveFilterPending && !isAssociationNeedsWindows(entry, checked, isRegistered)) {
        return null;
      }
      const badge = resolveAssociationBadge(entry, checked, isRegistered, opts.appName);
      const row = el("label", checked ? "fui-fa-row fui-fa-row--checked" : "fui-fa-row");
      row.dataset.tooltip = badge.tooltip;

      const left = el("span", "fui-fa-row-left");
      const cb = el("input", "fui-fa-checkbox");
      cb.type = "checkbox";
      cb.checked = checked;
      cb.addEventListener("change", () => {
        const next = new Set(selectedSet);
        if (next.has(entry.id)) next.delete(entry.id);
        else next.add(entry.id);
        opts.onChangeSelected(Array.from(next).sort());
      });
      left.append(cb, el("span", "fui-fa-ext fui-mono", entry.label));
      row.appendChild(left);

      if (badge.isActiveBadge) {
        const pill = el(
          "span",
          badge.isAmber
            ? "fui-fa-badge fui-fa-badge--warning"
            : "fui-fa-badge fui-fa-badge--success",
        );
        if (badge.showCheck) pill.appendChild(svgSpan(ICONS.check, "fui-fa-badge-icon"));
        pill.appendChild(el("span", "fui-fa-badge-text", badge.label));
        row.appendChild(pill);
      } else {
        row.appendChild(el("span", "fui-fa-owner-muted", badge.label));
      }
      return row;
    };

    const groups = opts.groups ?? [];
    const hasGroups = groups.length > 0;
    const primaryGroupIds = new Set(groups.filter((g) => !g.collapsible).map((g) => g.id));
    const primaryEntries = hasGroups
      ? opts.status.entries.filter((e) => !e.group || primaryGroupIds.has(e.group))
      : opts.status.entries;
    const collapsibleGroups = hasGroups
      ? groups
          .filter((g) => g.collapsible)
          .map((group) => ({
            group,
            items: opts.status.entries.filter((e) => e.group === group.id),
          }))
          .filter((b) => b.items.length > 0)
      : [];

    const grid = el("div", "fui-fa-grid");
    const primaryRows = primaryEntries.map(buildRow).filter((r): r is HTMLLabelElement => r !== null);
    if (primaryRows.length > 0) {
      grid.append(...primaryRows);
    } else {
      grid.appendChild(
        el("p", "fui-fa-empty", "No formats in this group need Windows confirmation."),
      );
    }
    root.appendChild(grid);

    if (collapsibleGroups.length > 0) {
      const renderExtras = (withActions: boolean) => {
        const wrap = el("div", "fui-fa-extra-groups");
        for (const { group, items } of collapsibleGroups) {
          const rows = items.map(buildRow).filter((r): r is HTMLLabelElement => r !== null);
          if (rows.length === 0) continue;
          const bucket = el("div", "fui-fa-group");
          const head = el("div", "fui-fa-group-head");
          head.appendChild(el("span", "fui-fa-group-label", group.label));
          if (withActions) {
            const ids = items.map((i) => i.id);
            const allSelected = ids.length > 0 && ids.every((id) => selectedSet.has(id));
            const label = allSelected ? "Clear" : "Select All";
            const actionBtn = el("button", "fui-fa-group-action", label);
            actionBtn.type = "button";
            actionBtn.setAttribute("aria-label", `${label} ${group.label}`);
            actionBtn.addEventListener("click", () => {
              const next = new Set(selectedSet);
              for (const id of ids) {
                if (allSelected) next.delete(id);
                else next.add(id);
              }
              opts.onChangeSelected(Array.from(next).sort());
            });
            head.appendChild(actionBtn);
          }
          const subGrid = el("div", "fui-fa-grid");
          subGrid.append(...rows);
          bucket.append(head, subGrid);
          wrap.appendChild(bucket);
        }
        return wrap;
      };

      if (!effectiveFilterPending) {
        const extraCount = collapsibleGroups.reduce((t, b) => t + b.items.length, 0);
        const extraSelected = collapsibleGroups.reduce(
          (t, b) => t + b.items.filter((i) => selectedSet.has(i.id)).length,
          0,
        );
        const toggleBtn = el("button", "fui-fa-more-toggle");
        toggleBtn.type = "button";
        toggleBtn.setAttribute("aria-expanded", String(showMore));
        toggleBtn.append(
          svgSpan(
            ICONS.chevronRight,
            showMore ? "fui-fa-chevron fui-fa-chevron--open" : "fui-fa-chevron",
          ),
          el("span", undefined, `More Formats (${extraCount})`),
        );
        if (extraSelected > 0) {
          toggleBtn.appendChild(el("span", "fui-fa-more-count fui-tabular", `${extraSelected} Selected`));
        }
        toggleBtn.addEventListener("click", () => {
          showMore = !showMore;
          render();
        });
        root.appendChild(toggleBtn);
        if (showMore) root.appendChild(renderExtras(true));
      } else {
        root.appendChild(renderExtras(false));
      }
    }

    const openDisabled = !opts.status.registered || opts.selectedIds.length === 0;
    const footerText = openDisabled
      ? `Select at least one format to register ${opts.appName} in Windows Default Apps.`
      : summary.needsWindowsCount > 0
        ? `${opts.selectedIds.length} selected · ${summary.needsWindowsCount} need confirmation in Windows Default Apps.`
        : `All ${opts.selectedIds.length} selected ${opts.selectedIds.length === 1 ? "format is" : "formats are"} active for ${opts.appName}.`;

    const footer = el("div", "fui-fa-footer");
    footer.appendChild(el("span", "fui-fa-footer-text", footerText));
    const wrap = el("span", "fui-fa-footer-btn-wrap");
    if (openDisabled) {
      wrap.dataset.tooltip = `Enable at least one format to open ${opts.appName} in Windows Default Apps.`;
    }
    const openBtn = el("button", "fui-btn fui-btn-secondary fui-btn-sm");
    openBtn.type = "button";
    openBtn.disabled = openDisabled;
    openBtn.append(svgSpan(ICONS.external), el("span", undefined, "Open Windows Default Apps"));
    openBtn.addEventListener("click", () => opts.onOpenDefaultApps());
    wrap.appendChild(openBtn);
    footer.appendChild(wrap);
    root.appendChild(footer);
  };

  render();

  return {
    element: root,
    update(next) {
      opts = { ...opts, ...next };
      render();
    },
    destroy() {
      root.remove();
    },
  };
}
