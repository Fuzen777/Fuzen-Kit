import { useMemo, useState } from "react";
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
import { SvgIcon } from "./ReleaseBody.js";

export interface FileAssociationsPickerProps {
  /** Human-readable app name shown in owner badges and tooltips (e.g. `"Hodoku"`). */
  appName: string;
  selectedIds: readonly string[];
  status: FileAssociationsStatus;
  /** Optional group metadata. When omitted, renders a compact flat checklist for small apps. */
  groups?: readonly AssociationGroupConfig[];
  /** Optional quick presets (`Common`, `Extended`, `All`, `None`, etc.). */
  presets?: readonly AssociationPresetConfig[];
  onChangeSelected: (nextIds: string[]) => void;
  onRefreshStatus: () => void;
  onOpenDefaultApps: () => void;
  className?: string;
}

/**
 * Adaptive Windows file-extension and URL-protocol associations picker:
 * renders a compact flat checklist for small apps (2–5 entries) or grouped sections with presets,
 * collapsible `More Formats`, `Needs Windows` filter, owned-elsewhere warning, and
 * `Open Windows Default Apps` for large apps.
 */
export function FileAssociationsPicker({
  appName,
  selectedIds,
  status,
  groups,
  presets,
  onChangeSelected,
  onRefreshStatus,
  onOpenDefaultApps,
  className,
}: FileAssociationsPickerProps) {
  const [filterPending, setFilterPending] = useState(false);
  const [showMore, setShowMore] = useState(false);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const isRegistered = status.registered && selectedIds.length > 0;
  const summary = useMemo(
    () => summarizeFileAssociations(status.entries, selectedSet, isRegistered),
    [status.entries, selectedSet, isRegistered],
  );
  const effectiveFilterPending = filterPending && summary.needsWindowsCount > 0;

  const { primaryEntries, collapsibleGroups, hasGroups } = useMemo(() => {
    if (!groups || groups.length === 0) {
      return {
        primaryEntries: status.entries,
        collapsibleGroups: [] as { group: AssociationGroupConfig; items: AssociationEntryStatus[] }[],
        hasGroups: false,
      };
    }
    const primaryGroupIds = new Set(groups.filter((g) => !g.collapsible).map((g) => g.id));
    const primary = status.entries.filter(
      (entry) => !entry.group || primaryGroupIds.has(entry.group),
    );
    const extra = groups
      .filter((g) => g.collapsible)
      .map((group) => ({
        group,
        items: status.entries.filter((entry) => entry.group === group.id),
      }))
      .filter((bucket) => bucket.items.length > 0);
    return { primaryEntries: primary, collapsibleGroups: extra, hasGroups: true };
  }, [groups, status.entries]);

  const extraCount = useMemo(
    () => collapsibleGroups.reduce((total, bucket) => total + bucket.items.length, 0),
    [collapsibleGroups],
  );

  const extraSelectedCount = useMemo(
    () =>
      collapsibleGroups.reduce(
        (total, bucket) =>
          total + bucket.items.filter((item) => selectedSet.has(item.id)).length,
        0,
      ),
    [collapsibleGroups, selectedSet],
  );

  const toggleId = (id: string) => {
    const next = new Set(selectedSet);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChangeSelected(Array.from(next).sort());
  };

  const toggleGroup = (ids: readonly string[], selectAll: boolean) => {
    const next = new Set(selectedSet);
    for (const id of ids) {
      if (selectAll) next.add(id);
      else next.delete(id);
    }
    onChangeSelected(Array.from(next).sort());
  };

  const renderRow = (entry: AssociationEntryStatus) => {
    const checked = selectedSet.has(entry.id);
    if (effectiveFilterPending && !isAssociationNeedsWindows(entry, checked, isRegistered)) {
      return null;
    }
    const badge = resolveAssociationBadge(entry, checked, isRegistered, appName);
    return (
      <label
        key={entry.id}
        className={checked ? "fui-fa-row fui-fa-row--checked" : "fui-fa-row"}
        data-tooltip={badge.tooltip}
      >
        <span className="fui-fa-row-left">
          <input
            type="checkbox"
            className="fui-fa-checkbox"
            checked={checked}
            onChange={() => toggleId(entry.id)}
          />
          <span className="fui-fa-ext fui-mono">{entry.label}</span>
        </span>
        {badge.isActiveBadge ? (
          <span
            className={
              badge.isAmber
                ? "fui-fa-badge fui-fa-badge--warning"
                : "fui-fa-badge fui-fa-badge--success"
            }
          >
            {badge.showCheck && <SvgIcon svg={ICONS.check} className="fui-fa-badge-icon" />}
            <span className="fui-fa-badge-text">{badge.label}</span>
          </span>
        ) : (
          <span className="fui-fa-owner-muted">{badge.label}</span>
        )}
      </label>
    );
  };

  const visiblePrimary = primaryEntries.map(renderRow).filter(Boolean);
  const openDefaultAppsDisabled = !status.registered || selectedIds.length === 0;

  const footerText = openDefaultAppsDisabled
    ? `Select at least one format to register ${appName} in Windows Default Apps.`
    : summary.needsWindowsCount > 0
      ? `${selectedIds.length} selected · ${summary.needsWindowsCount} need confirmation in Windows Default Apps.`
      : `All ${selectedIds.length} selected ${selectedIds.length === 1 ? "format is" : "formats are"} active for ${appName}.`;

  const rootClass = className ? `fui-fa ${className}` : "fui-fa";

  return (
    <div className={rootClass}>
      {status.registered && !status.ownedByThisCopy && status.holderPath && (
        <div className="fui-fa-owned-banner" role="alert">
          Currently registered to another copy: <span className="fui-mono">{status.holderPath}</span>
        </div>
      )}

      <div className="fui-fa-toolbar">
        {!isRegistered ? (
          <span className="fui-fa-hint">
            Not registered in Windows Default Apps yet.
          </span>
        ) : (
          <span className="fui-fa-pills fui-tabular">
            <span
              className="fui-fa-pill fui-fa-pill--success"
              data-tooltip={`${summary.activeCount} active (${summary.instantCount} claimed directly)`}
            >
              {summary.activeCount} Active
            </span>
            {summary.needsWindowsCount > 0 && (
              <span
                className="fui-fa-pill fui-fa-pill--warning"
                data-tooltip="Windows protects UserChoice defaults — confirm these in Default Apps."
              >
                {summary.needsWindowsCount} Needs Windows
              </span>
            )}
          </span>
        )}

        <div className="fui-fa-controls">
          {summary.needsWindowsCount > 0 && (
            <button
              type="button"
              className="fui-fa-preset"
              aria-pressed={effectiveFilterPending}
              data-tooltip="Show only entries that still need Windows Default Apps"
              onClick={() => setFilterPending((prev) => !prev)}
            >
              Needs Windows ({summary.needsWindowsCount})
            </button>
          )}
          {presets?.map((preset) => {
            const active = sameIdSet(selectedSet, preset.ids);
            return (
              <button
                key={preset.id}
                type="button"
                className="fui-fa-preset"
                aria-pressed={active}
                data-tooltip={preset.tooltip}
                onClick={() => onChangeSelected([...preset.ids].sort())}
              >
                {preset.label}
              </button>
            );
          })}
          <button
            type="button"
            className="fui-fa-refresh"
            aria-label="Refresh Association Status"
            data-tooltip="Refresh Association Status"
            onClick={onRefreshStatus}
          >
            <SvgIcon svg={ICONS.refreshCw} />
          </button>
        </div>
      </div>

      <div className="fui-fa-grid">
        {visiblePrimary.length > 0 ? (
          visiblePrimary
        ) : (
          <p className="fui-fa-empty">No formats in this group need Windows confirmation.</p>
        )}
      </div>

      {hasGroups && collapsibleGroups.length > 0 && (
        !effectiveFilterPending ? (
          <>
            <button
              type="button"
              className="fui-fa-more-toggle"
              aria-expanded={showMore}
              onClick={() => setShowMore((prev) => !prev)}
            >
              <SvgIcon
                svg={ICONS.chevronRight}
                className={showMore ? "fui-fa-chevron fui-fa-chevron--open" : "fui-fa-chevron"}
              />
              <span>More Formats ({extraCount})</span>
              {extraSelectedCount > 0 && (
                <span className="fui-fa-more-count fui-tabular">{extraSelectedCount} Selected</span>
              )}
            </button>
            {showMore && (
              <div className="fui-fa-extra-groups">
                {collapsibleGroups.map(({ group, items }) => {
                  const rows = items.map(renderRow).filter(Boolean);
                  if (rows.length === 0) return null;
                  const ids = items.map((item) => item.id);
                  const allSelected = ids.length > 0 && ids.every((id) => selectedSet.has(id));
                  return (
                    <div key={group.id} className="fui-fa-group">
                      <div className="fui-fa-group-head">
                        <span className="fui-fa-group-label">{group.label}</span>
                        <button
                          type="button"
                          className="fui-fa-group-action"
                          aria-label={`${allSelected ? "Clear" : "Select All"} ${group.label}`}
                          onClick={() => toggleGroup(ids, !allSelected)}
                        >
                          {allSelected ? "Clear" : "Select All"}
                        </button>
                      </div>
                      <div className="fui-fa-grid">{rows}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <div className="fui-fa-extra-groups">
            {collapsibleGroups.map(({ group, items }) => {
              const rows = items.map(renderRow).filter(Boolean);
              if (rows.length === 0) return null;
              return (
                <div key={group.id} className="fui-fa-group">
                  <div className="fui-fa-group-head">
                    <span className="fui-fa-group-label">{group.label}</span>
                  </div>
                  <div className="fui-fa-grid">{rows}</div>
                </div>
              );
            })}
          </div>
        )
      )}

      <div className="fui-fa-footer">
        <span className="fui-fa-footer-text">{footerText}</span>
        <span
          className="fui-fa-footer-btn-wrap"
          data-tooltip={
            openDefaultAppsDisabled
              ? `Enable at least one format to open ${appName} in Windows Default Apps.`
              : undefined
          }
        >
          <button
            type="button"
            className="fui-btn fui-btn-secondary fui-btn-sm"
            disabled={openDefaultAppsDisabled}
            onClick={onOpenDefaultApps}
          >
            <SvgIcon svg={ICONS.external} />
            <span>Open Windows Default Apps</span>
          </button>
        </span>
      </div>
    </div>
  );
}
