import { useEffect, useMemo, useRef, useState } from "react";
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
  /** Also called every 1.5 s while the user confirms formats in Windows. */
  onRefreshStatus: () => void;
  onOpenDefaultApps: () => void;
  /** Applies the current selection again. Defaults to `onChangeSelected` with the same formats. */
  onReapply?: () => void;
  className?: string;
}

/**
 * Adaptive Windows file-extension and URL-protocol associations picker:
 * renders a compact flat checklist for small apps (2–5 entries) or grouped sections with presets,
 * collapsible `More Formats`, and a `Needs Windows` filter for large apps. Each format says whether
 * ticking it is enough, and those that aren't get steps to follow in Windows, ticked off live.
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
  onReapply,
  className,
}: FileAssociationsPickerProps) {
  const [filterPending, setFilterPending] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [guidedIds, setGuidedIds] = useState<readonly string[]>([]);
  const [isWatchRequested, setIsWatchRequested] = useState(false);
  const [askedMountedIds, setAskedMountedIds] = useState<readonly string[]>([]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const view = useMemo(
    () => buildFileAssociationsView({ appName, selectedIds, status, presets, guidedIds }),
    [appName, selectedIds, status, presets, guidedIds],
  );
  const { isRegistered, summary } = view;
  const isWatching = isWatchRequested && summary.needsWindowsCount > 0;
  const mountedToConfirm = status.entries.filter(
    (entry) =>
      entry.mountedByWindows && askedMountedIds.includes(entry.id) && !selectedSet.has(entry.id),
  );

  const refreshRef = useRef(onRefreshStatus);
  useEffect(() => {
    refreshRef.current = onRefreshStatus;
  }, [onRefreshStatus]);
  useEffect(() => {
    if (!isWatching) return undefined;
    return watchFileAssociations(
      () => refreshRef.current(),
      () => setIsWatchRequested(false),
    );
  }, [isWatching]);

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

  const requestSelection = (nextIds: readonly string[]) => {
    const { ids, mountedIds } = splitMountedAssociations(status.entries, selectedSet, nextIds);
    setAskedMountedIds(mountedIds);
    if (mountedIds.length === 0 || !sameIdSet(selectedSet, ids)) onChangeSelected(ids);
  };

  const reapply = () => {
    if (onReapply) onReapply();
    else onChangeSelected([...selectedIds]);
  };

  const openDefaultApps = () => {
    setGuidedIds(view.guideItems.map((item) => item.id));
    setIsWatchRequested(true);
    onOpenDefaultApps();
  };

  const toggleId = (id: string) => {
    const next = new Set(selectedSet);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    requestSelection(Array.from(next));
  };

  const toggleGroup = (ids: readonly string[], selectAll: boolean) => {
    const next = new Set(selectedSet);
    for (const id of ids) {
      if (selectAll) next.add(id);
      else next.delete(id);
    }
    requestSelection(Array.from(next));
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
          <span className="fui-fa-ext fui-mono fui-truncate">{entry.label}</span>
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
          <span className="fui-fa-owner-muted">
            {badge.claim && <ClaimIcon claim={badge.claim} />}
            <span className="fui-fa-badge-text">{badge.label}</span>
          </span>
        )}
      </label>
    );
  };

  const visiblePrimary = primaryEntries.map(renderRow).filter(Boolean);
  const presetButtons = view.instantPreset
    ? [...(presets ?? []), view.instantPreset]
    : (presets ?? []);
  const rootClass = className ? `fui-fa ${className}` : "fui-fa";

  return (
    <div className={rootClass}>
      {view.otherCopyPath && (
        <div className="fui-fa-notice" role="alert">
          <span className="fui-fa-notice-text">
            Currently registered to another copy:{" "}
            <span className="fui-mono">{view.otherCopyPath}</span>
          </span>
          {selectedIds.length > 0 && (
            <span className="fui-fa-notice-actions">
              <button
                type="button"
                className="fui-btn fui-btn-sm fui-btn-fix"
                data-tone="warning"
                onClick={reapply}
              >
                Use This Copy
              </button>
            </span>
          )}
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
                data-tooltip="Windows has the last word on these, so you confirm them in Default Apps."
              >
                {summary.needsWindowsCount} Needs Windows
              </span>
            )}
            {summary.reclaimCount > 0 && !view.otherCopyPath && (
              <button
                type="button"
                className="fui-fa-pill fui-fa-pill--warning fui-fa-pill--action"
                data-tooltip={`Something else opens these now. Open them with ${appName} again.`}
                onClick={reapply}
              >
                {view.reclaimLabel}
              </button>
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
          {presetButtons.map((preset) => {
            const active = sameIdSet(selectedSet, preset.ids);
            return (
              <button
                key={preset.id}
                type="button"
                className="fui-fa-preset"
                aria-pressed={active}
                data-tooltip={preset.tooltip}
                onClick={() => requestSelection(preset.ids)}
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

      {mountedToConfirm.length > 0 && (
        <div className="fui-fa-notice" role="status">
          <span className="fui-fa-notice-text">
            Windows opens{" "}
            <span className="fui-mono">
              {mountedToConfirm.map((entry) => entry.label).join(", ")}
            </span>{" "}
            files as a drive. Open them with {appName} instead?
          </span>
          <span className="fui-fa-notice-actions">
            <button
              type="button"
              className="fui-btn fui-btn-sm fui-btn-boxless"
              onClick={() => setAskedMountedIds([])}
            >
              Keep Windows
            </button>
            <button
              type="button"
              className="fui-btn fui-btn-sm fui-btn-fix"
              data-tone="warning"
              onClick={() => {
                const mountedIds = mountedToConfirm.map((entry) => entry.id);
                setAskedMountedIds([]);
                onChangeSelected([...selectedIds, ...mountedIds].sort());
              }}
            >
              Replace
            </button>
          </span>
        </div>
      )}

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

      {!effectiveFilterPending && view.legend.length > 0 && (
        <div className="fui-fa-legend">
          {view.legend.map((claim) => (
            <span key={claim} className="fui-fa-legend-item">
              <ClaimIcon claim={claim} />
              {ASSOCIATION_CLAIM_LABELS[claim]}
            </span>
          ))}
        </div>
      )}

      {view.guideItems.length > 0 && (
        <div className="fui-fa-guide" data-done={view.isGuideDone}>
          <div className="fui-fa-guide-head">
            <span className="fui-fa-guide-title">
              {view.isGuideDone ? "All Set in Windows" : "Finish in Windows"}
            </span>
            <span className="fui-fa-guide-count fui-tabular" role="status">
              {isWatching && <SvgIcon svg={ICONS.loader} className="fui-spin" />}
              {view.guideItems.filter((item) => item.isDone).length} of {view.guideItems.length} Done
            </span>
          </div>
          {!view.isGuideDone && (
            <ol className="fui-fa-guide-steps">
              {getAssociationGuideSteps(appName).map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          )}
          <ul className="fui-fa-guide-items">
            {view.guideItems.map((item) => (
              <li
                key={item.id}
                className={
                  item.isDone ? "fui-fa-guide-item fui-fa-guide-item--done" : "fui-fa-guide-item"
                }
              >
                {item.isDone && <SvgIcon svg={ICONS.check} className="fui-fa-badge-icon" />}
                <span className="fui-mono">{item.label}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="fui-fa-footer">
        <span className="fui-fa-footer-text">{view.footerText}</span>
        <span
          className="fui-fa-footer-btn-wrap"
          data-tooltip={
            view.canOpenDefaultApps
              ? undefined
              : `Enable at least one format to open ${appName} in Windows Default Apps.`
          }
        >
          <button
            type="button"
            className="fui-btn fui-btn-secondary fui-btn-sm"
            disabled={!view.canOpenDefaultApps}
            onClick={openDefaultApps}
          >
            <SvgIcon svg={ICONS.external} />
            <span>Open Windows Default Apps</span>
          </button>
        </span>
      </div>
    </div>
  );
}

function ClaimIcon({ claim }: { claim: AssociationClaim }) {
  return (
    <SvgIcon
      svg={claim === "instant" ? ITEM_ICONS.zap : ICONS.external}
      className={`fui-fa-claim fui-fa-claim--${claim}`}
    />
  );
}
