import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { ICONS, KIND_ICONS } from "../core/icons.js";
import { acquireModalRecede } from "../core/modal.js";
import { useModalLayer } from "./useModalLayer.js";
import { useSheet } from "./useSheet.js";
import { DEFAULT_SHEET_BELOW_PX } from "../core/sheet.js";
import {
  filterReleases,
  formatBytes,
  summarizeKinds,
} from "../core/parser.js";
import { attachTooltipHost } from "../core/tooltip.js";
import {
  KIND_LABELS,
  type ChangeKind,
  type ChangelogRelease,
  type UpdateOfferState,
  type WhatsNewCallbacks,
  type WhatsNewMode,
} from "../core/types.js";
import { FilterChip } from "./Chips.js";
import { KindPill, ReleaseBody, SvgIcon, type IconResolver } from "./ReleaseBody.js";
import { VersionAccordion } from "./VersionAccordion.js";

export interface WhatsNewModalProps extends WhatsNewCallbacks {
  open?: boolean;
  mode: WhatsNewMode;
  appName: string;
  /** 40×40 icon element (ReactNode or inline SVG string). */
  appIcon?: ReactNode;
  repoUrl?: string;
  currentVersion: string;
  previousVersion?: string | null;
  releases: readonly ChangelogRelease[];
  offer?: UpdateOfferState;
  /** How narrow the window has to be for it to open as a bottom sheet, in pixels (default `640`). */
  sheetBelow?: number;
  reducedMotion?: boolean;
  /** Attaches the built-in `DESIGN.md` tooltip host to the modal container (default: `true`). */
  manageTooltips?: boolean;
  /** Optional map of Lucide icon names to SVG strings (for example from `virtual:fuzen-changelog-icons`). */
  icons?: Readonly<Record<string, string>>;
  /** Optional custom resolver for per-item icons. */
  resolveIcon?: IconResolver;
}

function renderIconSlot(icon: ReactNode) {
  if (typeof icon === "string") {
    return <span className="fui-modal-icon" dangerouslySetInnerHTML={{ __html: icon }} />;
  }
  if (!icon) return null;
  return <span className="fui-modal-icon">{icon}</span>;
}

function VersionTiles({
  fromLabel,
  fromVersion,
  toLabel,
  toVersion,
}: {
  fromLabel: string;
  fromVersion: string;
  toLabel: string;
  toVersion: string;
}) {
  return (
    <div className="fui-version-tiles fui-rise" style={{ ["--fui-rise-order" as string]: 0 }}>
      <div className="fui-version-tile">
        <div className="fui-version-tile-label">{fromLabel}</div>
        <div className="fui-version-tile-value">v{fromVersion}</div>
      </div>
      <SvgIcon svg={ICONS.arrowRight} className="fui-version-arrow" />
      <div className="fui-version-tile fui-version-tile--next">
        <div className="fui-version-tile-label">{toLabel}</div>
        <div className="fui-version-tile-value">v{toVersion}</div>
      </div>
    </div>
  );
}

export function WhatsNewModal({
  open = true,
  mode,
  appName,
  appIcon,
  repoUrl,
  currentVersion,
  previousVersion,
  releases,
  offer,
  sheetBelow = DEFAULT_SHEET_BELOW_PX,
  reducedMotion = false,
  manageTooltips = true,
  icons,
  resolveIcon,
  onClose,
  onOpenHistory,
  onOpenExternal,
  onInstallUpdate,
  onCancelDownload,
  onRetryUpdate,
}: WhatsNewModalProps) {
  const titleId = useId();
  const backdropRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const primaryBtnRef = useRef<HTMLButtonElement>(null);

  const [historyFilter, setHistoryFilter] = useState<ChangeKind | "all">("all");
  const [historyQuery, setHistoryQuery] = useState("");
  const newestVersion = releases[0]?.version ?? "";
  const resetKey = `${open ? 1 : 0}:${mode}:${newestVersion}`;
  const [lastResetKey, setLastResetKey] = useState(resetKey);
  const [openVersions, setOpenVersions] = useState<Set<string>>(() =>
    newestVersion ? new Set([newestVersion]) : new Set(),
  );

  // Reset default open version whenever modal opens on a new mode or release list.
  if (lastResetKey !== resetKey) {
    setLastResetKey(resetKey);
    if (open) {
      setOpenVersions(newestVersion ? new Set([newestVersion]) : new Set());
    }
  }

  const layerRef = useModalLayer(open);
  const isSheet = useSheet({
    enabled: true,
    belowPx: sheetBelow,
    open,
    onSwipeAway: onClose,
    backdropRef,
    sheetRef: dialogRef,
  });

  useEffect(() => {
    if (!open || !manageTooltips) return;
    const node = backdropRef.current;
    if (!node) return;
    return attachTooltipHost(node);
  }, [open, manageTooltips]);

  useEffect(() => {
    if (!open) return;
    const releaseRecede = acquireModalRecede();
    primaryBtnRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !layerRef.current?.isTop() || event.defaultPrevented) return;
      if (event.target instanceof HTMLInputElement && event.target.value.length > 0) {
        return;
      }
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      releaseRecede();
    };
  }, [open, onClose, layerRef]);

  const summary = useMemo(() => summarizeKinds(releases), [releases]);
  const filterOptions: readonly (ChangeKind | "all")[] = useMemo(
    () => ["all", ...summary.map((entry) => entry.kind)],
    [summary],
  );
  const activeHistoryFilter: ChangeKind | "all" = filterOptions.includes(historyFilter)
    ? historyFilter
    : "all";

  const filteredHistory = useMemo(
    () => (mode === "history" ? filterReleases(releases, activeHistoryFilter, historyQuery) : []),
    [mode, releases, activeHistoryFilter, historyQuery],
  );

  if (!open) return null;

  const openExternal = (url: string) => {
    if (onOpenExternal) {
      onOpenExternal(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const toggleVersion = (version: string) => {
    setOpenVersions((prev) => {
      const next = new Set(prev);
      if (next.has(version)) next.delete(version);
      else next.add(version);
      return next;
    });
  };

  const toggleAllVersions = (list: readonly ChangelogRelease[]) => {
    const allOpen = list.length > 0 && list.every((r) => openVersions.has(r.version));
    setOpenVersions(() => {
      if (allOpen) return new Set();
      return new Set(list.map((r) => r.version));
    });
  };

  const singleRelease = releases.length === 1 ? releases[0] : null;
  const isMultiPatch = mode === "post-update" && releases.length > 1;
  const activeOffer = mode === "offer" ? offer : undefined;

  let headingTitle = `What's New in ${appName}`;
  let headingSubtitle = "";

  if (mode === "history") {
    headingTitle = `${appName} Changelog`;
    headingSubtitle = `${releases.length} ${releases.length === 1 ? "release" : "releases"} · Running v${currentVersion}`;
  } else if (mode === "offer" && activeOffer) {
    const offerTitles: Record<UpdateOfferState["phase"], string> = {
      available: `Update Available — ${appName}`,
      downloading: `Downloading ${appName} v${activeOffer.targetVersion}…`,
      ready: `Ready to Install v${activeOffer.targetVersion}`,
      portable: "Update Available (Portable)",
      failed: "Update Failed",
    };
    headingTitle = offerTitles[activeOffer.phase];
    const channel = activeOffer.channel ?? "Stable";
    headingSubtitle = activeOffer.releaseDate
      ? `${channel} · Released ${activeOffer.releaseDate}`
      : channel;
  } else if (singleRelease) {
    headingSubtitle = singleRelease.date
      ? `Version ${singleRelease.version} · Released ${singleRelease.date}`
      : `Version ${singleRelease.version}`;
  } else if (releases.length > 1) {
    headingSubtitle = previousVersion
      ? `${releases.length} releases since v${previousVersion}`
      : `${releases.length} releases`;
  }

  const allAccordionOpen = (list: readonly ChangelogRelease[]) =>
    list.length > 0 && list.every((r) => openVersions.has(r.version));

  const renderProgress = () => {
    if (!activeOffer || activeOffer.phase !== "downloading") return null;
    const total = activeOffer.sizeBytes ?? null;
    const received = activeOffer.downloadedBytes ?? 0;
    const hasTotal = total !== null && total > 0;
    const pct = hasTotal ? Math.min(100, Math.round((received / total) * 100)) : null;

    return (
      <div className="fui-progress-wrap fui-rise" style={{ ["--fui-rise-order" as string]: 2 }}>
        <div className="fui-progress-track">
          <div
            className={pct === null ? "fui-progress-fill fui-progress-fill--indeterminate" : "fui-progress-fill"}
            style={pct !== null ? { width: `${pct}%` } : undefined}
          />
        </div>
        <div className="fui-progress-meta">
          <span>Downloading package…</span>
          <span>
            {hasTotal
              ? `${formatBytes(received)} / ${formatBytes(total)} (${pct}%)`
              : formatBytes(received)}
          </span>
        </div>
      </div>
    );
  };

  const renderOfferFooterRight = () => {
    if (!activeOffer) {
      return (
        <button ref={primaryBtnRef} type="button" className="fui-btn fui-btn-primary" onClick={onClose}>
          Close
        </button>
      );
    }

    switch (activeOffer.phase) {
      case "available":
        return (
          <>
            <button type="button" className="fui-btn fui-btn-boxless" onClick={onClose}>
              Later
            </button>
            <button
              ref={primaryBtnRef}
              type="button"
              className="fui-btn fui-btn-primary"
              onClick={onInstallUpdate}
            >
              Install &amp; Restart
            </button>
          </>
        );
      case "downloading":
        return (
          <button
            ref={primaryBtnRef}
            type="button"
            className="fui-btn fui-btn-secondary"
            onClick={onCancelDownload ?? onClose}
          >
            Cancel
          </button>
        );
      case "ready":
        return (
          <>
            <button type="button" className="fui-btn fui-btn-boxless" onClick={onClose}>
              Later
            </button>
            <button
              ref={primaryBtnRef}
              type="button"
              className="fui-btn fui-btn-primary"
              onClick={onInstallUpdate}
            >
              Restart &amp; Install
            </button>
          </>
        );
      case "portable":
        return (
          <>
            <button type="button" className="fui-btn fui-btn-boxless" onClick={onClose}>
              Later
            </button>
            <button
              ref={primaryBtnRef}
              type="button"
              className="fui-btn fui-btn-primary"
              data-tooltip="Opens the GitHub release asset page"
              onClick={() => {
                if (repoUrl) {
                  openExternal(`${repoUrl.replace(/\/$/, "")}/releases/tag/v${activeOffer.targetVersion}`);
                } else if (onInstallUpdate) {
                  onInstallUpdate();
                }
              }}
            >
              <SvgIcon svg={ICONS.external} />
              <span>Download Release</span>
            </button>
          </>
        );
      case "failed":
        return (
          <>
            <button type="button" className="fui-btn fui-btn-boxless" onClick={onClose}>
              Close
            </button>
            <button
              ref={primaryBtnRef}
              type="button"
              className="fui-btn fui-btn-primary"
              onClick={onRetryUpdate ?? onInstallUpdate}
            >
              Retry
            </button>
          </>
        );
    }
  };

  return (
    <div
      ref={backdropRef}
      className="fui-backdrop"
      data-mobile-sheet="true"
      data-sheet={isSheet ? "true" : undefined}
      data-fui-reduced-motion={reducedMotion ? "true" : undefined}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="fui-modal"
        data-mobile-sheet="true"
        data-sheet={isSheet ? "true" : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="fui-modal-grab" aria-hidden="true" />
        <div className="fui-modal-head">
          {renderIconSlot(appIcon)}
          <div className="fui-modal-titles">
            <h2 id={titleId} className="fui-modal-title">
              {headingTitle}
            </h2>
            {headingSubtitle && <p className="fui-modal-subtitle">{headingSubtitle}</p>}
          </div>
          <button
            type="button"
            className="fui-btn fui-btn-ghost fui-btn-icon"
            aria-label="Close"
            data-tooltip="Close (Esc)"
            onClick={onClose}
          >
            <SvgIcon svg={ICONS.close} />
          </button>
        </div>

        {mode === "history" && (
          <div className="fui-modal-toolbar">
            <div className="fui-modal-toolbar-row">
              <div className="fui-search-wrap">
                <SvgIcon svg={ICONS.search} className="fui-search-icon" />
                <input
                  type="search"
                  className="fui-search-input"
                  value={historyQuery}
                  onChange={(event) => setHistoryQuery(event.target.value)}
                  placeholder="Search Versions or Changes…"
                  aria-label="Search Versions or Changes"
                />
              </div>
              <button
                type="button"
                className="fui-btn fui-btn-ghost fui-btn-sm"
                disabled={filteredHistory.length === 0}
                onClick={() => toggleAllVersions(filteredHistory)}
              >
                <SvgIcon svg={allAccordionOpen(filteredHistory) ? ICONS.collapseAll : ICONS.expandAll} />
                <span>{allAccordionOpen(filteredHistory) ? "Collapse All" : "Expand All"}</span>
              </button>
            </div>
            <div className="fui-filter-row" role="group" aria-label="Filter by Category">
              {filterOptions.map((option) => (
                <FilterChip
                  key={option}
                  pressed={activeHistoryFilter === option}
                  className={option === "all" ? undefined : `fui-kind-${option}`}
                  icon={option !== "all" ? <SvgIcon svg={KIND_ICONS[option]} /> : undefined}
                  label={option === "all" ? "All" : KIND_LABELS[option]}
                  onClick={() => setHistoryFilter(option)}
                />
              ))}
            </div>
          </div>
        )}

        <div className="fui-modal-body">
          {mode === "post-update" && (
            <>
              {previousVersion && (
                <VersionTiles
                  fromLabel="Previous"
                  fromVersion={previousVersion}
                  toLabel="Current"
                  toVersion={currentVersion}
                />
              )}

              {releases.length === 0 ? (
                <div className="fui-empty">
                  <SvgIcon svg={ICONS.history} className="fui-empty-icon" />
                  <p className="fui-empty-title">No Release Notes Yet</p>
                  <p className="fui-empty-desc">
                    This build does not have changelog entries to display.
                  </p>
                </div>
              ) : isMultiPatch ? (
                <>
                  <div className="fui-summary-bar fui-rise" style={{ ["--fui-rise-order" as string]: 1 }}>
                    <div className="fui-pill-list">
                      {summary.map((entry) => (
                        <KindPill
                          key={entry.kind}
                          kind={entry.kind}
                          label={entry.label}
                          count={entry.count}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      className="fui-btn fui-btn-ghost fui-btn-sm"
                      onClick={() => toggleAllVersions(releases)}
                    >
                      <SvgIcon svg={allAccordionOpen(releases) ? ICONS.collapseAll : ICONS.expandAll} />
                      <span>{allAccordionOpen(releases) ? "Collapse All" : "Expand All"}</span>
                    </button>
                  </div>
                  <div className="fui-rise" style={{ ["--fui-rise-order" as string]: 2 }}>
                    <VersionAccordion
                      releases={releases}
                      openVersions={openVersions}
                      currentVersion={currentVersion}
                      icons={icons}
                      resolveIcon={resolveIcon}
                      onToggleVersion={toggleVersion}
                      onOpenExternal={openExternal}
                    />
                  </div>
                </>
              ) : (
                singleRelease && (
                  <div className={previousVersion ? "fui-divider-top" : undefined}>
                    <ReleaseBody
                      release={singleRelease}
                      startRiseOrder={previousVersion ? 1 : 0}
                      icons={icons}
                      resolveIcon={resolveIcon}
                      onOpenExternal={openExternal}
                    />
                  </div>
                )
              )}
            </>
          )}

          {mode === "history" && (
            filteredHistory.length === 0 ? (
              <div className="fui-empty">
                <SvgIcon svg={ICONS.search} className="fui-empty-icon" />
                <p className="fui-empty-title">No Matching Releases</p>
                <p className="fui-empty-desc">
                  Try another search term or clear your category filter to see all versions.
                </p>
                {(activeHistoryFilter !== "all" || historyQuery.trim().length > 0) && (
                  <button
                    type="button"
                    className="fui-btn fui-btn-secondary fui-btn-sm"
                    onClick={() => {
                      setHistoryFilter("all");
                      setHistoryQuery("");
                    }}
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            ) : (
              <VersionAccordion
                releases={filteredHistory}
                openVersions={openVersions}
                currentVersion={currentVersion}
                icons={icons}
                resolveIcon={resolveIcon}
                onToggleVersion={toggleVersion}
                onOpenExternal={openExternal}
              />
            )
          )}

          {mode === "offer" && activeOffer && (
            <>
              <VersionTiles
                fromLabel="Current"
                fromVersion={currentVersion}
                toLabel="Next"
                toVersion={activeOffer.targetVersion}
              />

              <div className="fui-facts fui-rise" style={{ ["--fui-rise-order" as string]: 1 }}>
                {activeOffer.sizeBytes !== undefined && activeOffer.sizeBytes !== null && (
                  <span className="fui-fact">
                    <SvgIcon svg={ICONS.package} />
                    <span>{formatBytes(activeOffer.sizeBytes)}</span>
                  </span>
                )}
                {activeOffer.sourceLabel && (
                  <span className="fui-fact">
                    <SvgIcon svg={ICONS.globe} />
                    <span>{activeOffer.sourceLabel}</span>
                  </span>
                )}
                {activeOffer.phase === "ready" && (
                  <span className="fui-fact fui-fact--verified">
                    <SvgIcon svg={ICONS.shield} />
                    <span>Signature Verified</span>
                  </span>
                )}
              </div>

              {renderProgress()}

              {activeOffer.phase === "failed" && (
                <div role="alert" className="fui-status-error fui-rise" style={{ ["--fui-rise-order" as string]: 2 }}>
                  <SvgIcon svg={ICONS.alertCircle} className="fui-status-error-icon" />
                  <div>
                    <div>
                      {activeOffer.errorMessage ??
                        "Couldn't reach GitHub. Check your connection, then try again."}
                    </div>
                    {activeOffer.errorDetail && (
                      <div className="fui-status-error-detail">{activeOffer.errorDetail}</div>
                    )}
                  </div>
                </div>
              )}

              {activeOffer.phase === "portable" && (
                <p className="fui-hint">
                  Portable builds cannot replace themselves in place. Download the release archive
                  and swap the files using your build script.
                </p>
              )}

              {singleRelease && (
                <div className="fui-divider-top">
                  <ReleaseBody
                    release={singleRelease}
                    startRiseOrder={3}
                    icons={icons}
                    resolveIcon={resolveIcon}
                    onOpenExternal={openExternal}
                  />
                </div>
              )}
              {releases.length > 1 && (
                <div className="fui-divider-top">
                  <VersionAccordion
                    releases={releases}
                    openVersions={openVersions}
                    currentVersion={activeOffer.targetVersion}
                    icons={icons}
                    resolveIcon={resolveIcon}
                    onToggleVersion={toggleVersion}
                    onOpenExternal={openExternal}
                  />
                </div>
              )}
            </>
          )}
        </div>

        <div className="fui-modal-foot">
          <div className="fui-modal-foot-group">
            {repoUrl && (
              <button
                type="button"
                className="fui-btn fui-btn-ghost fui-btn-sm"
                data-tooltip={`Open ${repoUrl.replace(/\/$/, "")}/releases`}
                onClick={() => openExternal(`${repoUrl.replace(/\/$/, "")}/releases`)}
              >
                <SvgIcon svg={ICONS.external} />
                <span>View on GitHub</span>
              </button>
            )}
            {mode === "post-update" && onOpenHistory && (
              <button
                type="button"
                className="fui-btn fui-btn-ghost fui-btn-sm"
                data-tooltip="Browse every past version"
                onClick={onOpenHistory}
              >
                <SvgIcon svg={ICONS.history} />
                <span>Full Changelog</span>
              </button>
            )}
          </div>
          <div className="fui-modal-foot-group">{renderOfferFooterRight()}</div>
        </div>
      </div>
    </div>
  );
}
