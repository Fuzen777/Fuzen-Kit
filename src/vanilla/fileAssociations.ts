import {
  ASSOCIATION_CLAIM_LABELS,
  buildFileAssociationsView,
  getAssociationGuideSteps,
  isAssociationNeedsWindows,
  resolveAssociationBadge,
  sameIdSet,
  splitMountedAssociations,
  watchFileAssociations,
  type AssociationClaim,
  type AssociationEntryStatus,
  type AssociationGroupConfig,
  type AssociationPresetConfig,
  type FileAssociationsStatus,
} from "../core/fileAssociations.js";
import { ICONS, ITEM_ICONS } from "../core/icons.js";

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

function button(className: string, label: string, onClick: () => void): HTMLButtonElement {
  const node = el("button", className, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function claimIcon(claim: AssociationClaim): HTMLSpanElement {
  return svgSpan(
    claim === "instant" ? ITEM_ICONS.zap : ICONS.external,
    `fui-fa-claim fui-fa-claim--${claim}`,
  );
}

export interface VanillaFileAssociationsOptions {
  appName: string;
  selectedIds: readonly string[];
  status: FileAssociationsStatus;
  groups?: readonly AssociationGroupConfig[];
  presets?: readonly AssociationPresetConfig[];
  onChangeSelected: (nextIds: string[]) => void;
  /** Also called every 1.5 s while the user confirms formats in Windows. */
  onRefreshStatus: () => void;
  onOpenDefaultApps: () => void;
  /** Applies the current selection again. Defaults to `onChangeSelected` with the same formats. */
  onReapply?: () => void;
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
  let guidedIds: readonly string[] = [];
  let askedMountedIds: readonly string[] = [];
  let stopWatching: (() => void) | undefined;

  const endWatch = () => {
    stopWatching?.();
    stopWatching = undefined;
  };

  const requestSelection = (nextIds: readonly string[]) => {
    const selectedSet = new Set(opts.selectedIds);
    const { ids, mountedIds } = splitMountedAssociations(opts.status.entries, selectedSet, nextIds);
    askedMountedIds = mountedIds;
    render();
    if (mountedIds.length === 0 || !sameIdSet(selectedSet, ids)) opts.onChangeSelected(ids);
  };

  const reapply = () => {
    if (opts.onReapply) opts.onReapply();
    else opts.onChangeSelected([...opts.selectedIds]);
  };

  const root = el("div", opts.className ? `fui-fa ${opts.className}` : "fui-fa");

  const render = () => {
    root.className = opts.className ? `fui-fa ${opts.className}` : "fui-fa";
    root.replaceChildren();

    const selectedSet = new Set(opts.selectedIds);
    const view = buildFileAssociationsView({ ...opts, guidedIds });
    const { isRegistered, summary } = view;
    if (summary.needsWindowsCount === 0) endWatch();
    const effectiveFilterPending = filterPending && summary.needsWindowsCount > 0;

    if (view.otherCopyPath) {
      const banner = el("div", "fui-fa-notice");
      banner.setAttribute("role", "alert");
      const text = el("span", "fui-fa-notice-text", "Currently registered to another copy: ");
      text.appendChild(el("span", "fui-mono", view.otherCopyPath));
      banner.appendChild(text);
      if (opts.selectedIds.length > 0) {
        const useBtn = button("fui-btn fui-btn-sm fui-btn-fix", "Use This Copy", reapply);
        useBtn.dataset.tone = "warning";
        const actions = el("span", "fui-fa-notice-actions");
        actions.appendChild(useBtn);
        banner.appendChild(actions);
      }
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
          "Windows has the last word on these, so you confirm them in Default Apps.";
        pills.appendChild(warnPill);
      }
      if (summary.reclaimCount > 0 && !view.otherCopyPath) {
        const reclaimBtn = button(
          "fui-fa-pill fui-fa-pill--warning fui-fa-pill--action",
          view.reclaimLabel,
          reapply,
        );
        reclaimBtn.dataset.tooltip = `Something else opens these now. Open them with ${opts.appName} again.`;
        pills.appendChild(reclaimBtn);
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
    const presets = [...(opts.presets ?? []), ...(view.instantPreset ? [view.instantPreset] : [])];
    for (const preset of presets) {
      const presetBtn = button("fui-fa-preset", preset.label, () => requestSelection(preset.ids));
      presetBtn.setAttribute("aria-pressed", String(sameIdSet(selectedSet, preset.ids)));
      if (preset.tooltip) presetBtn.dataset.tooltip = preset.tooltip;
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
        requestSelection(Array.from(next));
      });
      left.append(cb, el("span", "fui-fa-ext fui-mono fui-truncate", entry.label));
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
        const owner = el("span", "fui-fa-owner-muted");
        if (badge.claim) owner.appendChild(claimIcon(badge.claim));
        owner.appendChild(el("span", "fui-fa-badge-text", badge.label));
        row.appendChild(owner);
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

    const mountedToConfirm = opts.status.entries.filter(
      (entry) =>
        entry.mountedByWindows && askedMountedIds.includes(entry.id) && !selectedSet.has(entry.id),
    );
    if (mountedToConfirm.length > 0) {
      const notice = el("div", "fui-fa-notice");
      notice.setAttribute("role", "status");
      const text = el("span", "fui-fa-notice-text", "Windows opens ");
      text.append(
        el("span", "fui-mono", mountedToConfirm.map((entry) => entry.label).join(", ")),
        ` files as a drive. Open them with ${opts.appName} instead?`,
      );
      const actions = el("span", "fui-fa-notice-actions");
      const replaceBtn = button("fui-btn fui-btn-sm fui-btn-fix", "Replace", () => {
        askedMountedIds = [];
        const mountedIds = mountedToConfirm.map((entry) => entry.id);
        opts.onChangeSelected([...opts.selectedIds, ...mountedIds].sort());
      });
      replaceBtn.dataset.tone = "warning";
      actions.append(
        button("fui-btn fui-btn-sm fui-btn-boxless", "Keep Windows", () => {
          askedMountedIds = [];
          render();
        }),
        replaceBtn,
      );
      notice.append(text, actions);
      root.appendChild(notice);
    }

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
              requestSelection(Array.from(next));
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

    if (!effectiveFilterPending && view.legend.length > 0) {
      const legend = el("div", "fui-fa-legend");
      for (const claim of view.legend) {
        const item = el("span", "fui-fa-legend-item");
        item.append(claimIcon(claim), ASSOCIATION_CLAIM_LABELS[claim]);
        legend.appendChild(item);
      }
      root.appendChild(legend);
    }

    if (view.guideItems.length > 0) {
      const guide = el("div", "fui-fa-guide");
      guide.dataset.done = String(view.isGuideDone);
      const head = el("div", "fui-fa-guide-head");
      const doneCount = view.guideItems.filter((item) => item.isDone).length;
      const count = el("span", "fui-fa-guide-count fui-tabular");
      count.setAttribute("role", "status");
      if (stopWatching) count.appendChild(svgSpan(ICONS.loader, "fui-spin"));
      count.append(`${doneCount} of ${view.guideItems.length} Done`);
      head.append(
        el(
          "span",
          "fui-fa-guide-title",
          view.isGuideDone ? "All Set in Windows" : "Finish in Windows",
        ),
        count,
      );
      guide.appendChild(head);
      if (!view.isGuideDone) {
        const steps = el("ol", "fui-fa-guide-steps");
        steps.append(...getAssociationGuideSteps(opts.appName).map((step) => el("li", undefined, step)));
        guide.appendChild(steps);
      }
      const items = el("ul", "fui-fa-guide-items");
      for (const item of view.guideItems) {
        const chip = el(
          "li",
          item.isDone ? "fui-fa-guide-item fui-fa-guide-item--done" : "fui-fa-guide-item",
        );
        if (item.isDone) chip.appendChild(svgSpan(ICONS.check, "fui-fa-badge-icon"));
        chip.appendChild(el("span", "fui-mono", item.label));
        items.appendChild(chip);
      }
      guide.appendChild(items);
      root.appendChild(guide);
    }

    const footer = el("div", "fui-fa-footer");
    footer.appendChild(el("span", "fui-fa-footer-text", view.footerText));
    const wrap = el("span", "fui-fa-footer-btn-wrap");
    if (!view.canOpenDefaultApps) {
      wrap.dataset.tooltip = `Enable at least one format to open ${opts.appName} in Windows Default Apps.`;
    }
    const openBtn = el("button", "fui-btn fui-btn-secondary fui-btn-sm");
    openBtn.type = "button";
    openBtn.disabled = !view.canOpenDefaultApps;
    openBtn.append(svgSpan(ICONS.external), el("span", undefined, "Open Windows Default Apps"));
    openBtn.addEventListener("click", () => {
      guidedIds = view.guideItems.map((item) => item.id);
      endWatch();
      if (summary.needsWindowsCount > 0) {
        stopWatching = watchFileAssociations(
          () => opts.onRefreshStatus(),
          () => {
            stopWatching = undefined;
            render();
          },
        );
      }
      render();
      opts.onOpenDefaultApps();
    });
    wrap.appendChild(openBtn);
    footer.appendChild(wrap);
    root.appendChild(footer);
  };

  render();

  return {
    element: root,
    update(next) {
      const previous = opts;
      opts = { ...opts, ...next };
      // The status is refreshed often while the user is in Windows: redraw only when it changed, so
      // the focus stays where it is.
      const isUnchanged = (Object.keys(opts) as (keyof VanillaFileAssociationsOptions)[]).every(
        (key) => key.startsWith("on") || JSON.stringify(opts[key]) === JSON.stringify(previous[key]),
      );
      if (!isUnchanged) render();
    },
    destroy() {
      endWatch();
      root.remove();
    },
  };
}
