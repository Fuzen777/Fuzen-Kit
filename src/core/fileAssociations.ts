/**
 * Pure zero-dependency types and helpers for shared Windows file-extension & URL-protocol
 * associations matching `fuzen-launch::file_associations` (`serde(rename_all = "camelCase")`).
 */

export type AssociationKind = "fileExtension" | "urlScheme";

export type AssociationOwnerKind =
  | "thisApp"
  | "thisAppDirect"
  | "otherCopy"
  | "other"
  | "windowsAsks"
  | "unclaimed";

export interface AssociationEntryStatus {
  id: string;
  kind: AssociationKind;
  target: string;
  label: string;
  group?: string;
  ownerKind: AssociationOwnerKind;
  ownerLabel?: string;
  holderPath?: string;
  /**
   * Whether ticking the entry is enough. It isn't when a default was chosen in Windows, or when
   * another installed app is listed for the extension, because Windows then asks the user.
   */
  canDirectClaim: boolean;
  /** Windows opens these files as a drive (`.iso`, `.vhd`), which ticking the entry would end. */
  mountedByWindows?: boolean;
}

export interface FileAssociationsStatus {
  registered: boolean;
  ownedByThisCopy: boolean;
  holderPath?: string;
  defaultAppsUri: string;
  effectiveIds: string[];
  entries: AssociationEntryStatus[];
}

export interface AssociationGroupConfig {
  id: string;
  label: string;
  /** Groups marked secondary collapse under "More Formats" when `groups` are configured. */
  collapsible?: boolean;
}

export interface AssociationPresetConfig {
  id: string;
  label: string;
  ids: readonly string[];
  tooltip?: string;
}

export interface FileAssociationsSummary {
  activeCount: number;
  instantCount: number;
  needsWindowsCount: number;
  /** Selected entries another app or copy took over, which applying the selection again fixes. */
  reclaimCount: number;
}

/** How an entry reaches the app: at once when ticked, or by the user's choice in Windows. */
export type AssociationClaim = "instant" | "needsWindows";

export const ASSOCIATION_CLAIM_LABELS: Readonly<Record<AssociationClaim, string>> = {
  instant: "Set at Once",
  needsWindows: "Confirm in Windows",
};

export interface AssociationBadgeInfo {
  isActiveBadge: boolean;
  isAmber: boolean;
  showCheck: boolean;
  label: string;
  tooltip: string;
  /** Set on entries the app doesn't open yet. */
  claim?: AssociationClaim;
}

/** Returns whether two string arrays contain the exact same unique IDs. */
export function sameIdSet(a: ReadonlySet<string>, b: readonly string[]): boolean {
  if (a.size !== b.length) return false;
  for (const item of b) {
    if (!a.has(item)) return false;
  }
  return true;
}

/** Returns whether this copy of the app opens the entry. */
export function isAssociationActive(entry: AssociationEntryStatus): boolean {
  return entry.ownerKind === "thisApp" || entry.ownerKind === "thisAppDirect";
}

/** Returns whether an entry is checked/registered but still needs assignment in Windows Default Apps. */
export function isAssociationNeedsWindows(
  entry: AssociationEntryStatus,
  checked: boolean,
  registered: boolean,
): boolean {
  return checked && registered && !isAssociationActive(entry) && !entry.canDirectClaim;
}

/** Computes Active / Instant / Needs Windows / Reclaim summary counts for the selected IDs. */
export function summarizeFileAssociations(
  entries: readonly AssociationEntryStatus[],
  selectedSet: ReadonlySet<string>,
  registered: boolean,
): FileAssociationsSummary {
  const summary = { activeCount: 0, instantCount: 0, needsWindowsCount: 0, reclaimCount: 0 };
  if (!registered) return summary;
  for (const entry of entries) {
    if (!selectedSet.has(entry.id)) continue;
    if (isAssociationActive(entry)) {
      summary.activeCount += 1;
      if (entry.ownerKind === "thisAppDirect") summary.instantCount += 1;
    } else if (entry.canDirectClaim) {
      summary.reclaimCount += 1;
    } else {
      summary.needsWindowsCount += 1;
    }
  }
  return summary;
}

/** Resolves the inline owner badge tone, check icon visibility, and custom tooltip text. */
export function resolveAssociationBadge(
  entry: AssociationEntryStatus,
  checked: boolean,
  registered: boolean,
  appName: string,
): AssociationBadgeInfo {
  const { label: targetLabel, ownerKind, ownerLabel, canDirectClaim } = entry;
  const fallbackOther = ownerLabel ?? "Other App";

  if (!checked || !registered) {
    if (isAssociationActive(entry)) {
      return {
        isActiveBadge: false,
        isAmber: false,
        showCheck: false,
        label: ownerKind === "thisApp" ? "Set in Windows" : appName,
        tooltip:
          ownerKind === "thisApp"
            ? `${targetLabel} still opens with ${appName}, because that was chosen in Windows. Pick another app in Default Apps to change it.`
            : `${targetLabel} is currently opened by ${appName}. Check to keep it managed.`,
      };
    }
    const current = {
      other: entry.mountedByWindows
        ? "Windows opens it as a drive."
        : `Opens with ${fallbackOther}.`,
      otherCopy: `Opens with another copy of ${appName}.`,
      windowsAsks: `Windows asks which app should open ${targetLabel}.`,
      unclaimed: `No app opens ${targetLabel} yet.`,
    }[ownerKind as "other" | "otherCopy" | "windowsAsks" | "unclaimed"];
    const outcome = canDirectClaim
      ? `Check to open it with ${appName} at once.`
      : `Windows has the last word on this one: after checking it, confirm ${appName} in Default Apps.`;
    return {
      isActiveBadge: false,
      isAmber: false,
      showCheck: false,
      label: {
        other: fallbackOther,
        otherCopy: "Other Copy",
        windowsAsks: "Ask Each Time",
        unclaimed: "None",
      }[ownerKind as "other" | "otherCopy" | "windowsAsks" | "unclaimed"],
      tooltip: `${current} ${outcome}`,
      claim: canDirectClaim ? "instant" : "needsWindows",
    };
  }

  if (ownerKind === "thisApp") {
    return {
      isActiveBadge: true,
      isAmber: false,
      showCheck: true,
      label: appName,
      tooltip: `${targetLabel} opens with ${appName} (Windows default).`,
    };
  }
  if (ownerKind === "thisAppDirect") {
    return {
      isActiveBadge: true,
      isAmber: false,
      showCheck: true,
      label: "Active",
      tooltip: `${targetLabel} opens directly with ${appName}.`,
    };
  }
  if (ownerKind === "otherCopy") {
    return {
      isActiveBadge: true,
      isAmber: true,
      showCheck: false,
      label: "Other Copy",
      tooltip: entry.holderPath
        ? `${targetLabel} opens with another copy: ${entry.holderPath}`
        : `${targetLabel} opens with another copy of ${appName}.`,
    };
  }
  const nextStep = canDirectClaim
    ? `Use Take Back to open it with ${appName} again.`
    : `Pick ${appName} in Windows Default Apps to switch.`;
  if (ownerKind === "windowsAsks") {
    return {
      isActiveBadge: true,
      isAmber: true,
      showCheck: false,
      label: "Ask Each Time",
      tooltip: `Windows asks which app should open ${targetLabel}. ${nextStep}`,
    };
  }
  if (ownerKind === "unclaimed") {
    return {
      isActiveBadge: true,
      isAmber: true,
      showCheck: false,
      label: "None",
      tooltip: `No app opens ${targetLabel} yet. ${nextStep}`,
    };
  }
  return {
    isActiveBadge: true,
    isAmber: true,
    showCheck: false,
    label: fallbackOther,
    tooltip: `Currently owned by ${fallbackOther}. ${nextStep}`,
  };
}

/** Splits a new selection into what applies at once and formats Windows mounts, to confirm first. */
export function splitMountedAssociations(
  entries: readonly AssociationEntryStatus[],
  selectedSet: ReadonlySet<string>,
  nextIds: readonly string[],
): { ids: string[]; mountedIds: string[] } {
  const mounted = new Set(
    entries
      .filter((entry) => entry.mountedByWindows && !selectedSet.has(entry.id))
      .map((entry) => entry.id),
  );
  return {
    ids: nextIds.filter((id) => !mounted.has(id)).sort(),
    mountedIds: nextIds.filter((id) => mounted.has(id)).sort(),
  };
}

export interface AssociationGuideItem {
  id: string;
  label: string;
  isDone: boolean;
}

/** Everything the pickers show around the format list. */
export interface FileAssociationsView {
  isRegistered: boolean;
  summary: FileAssociationsSummary;
  /** The other copy the formats are registered to. */
  otherCopyPath?: string;
  /** The built-in "All Instant" preset, when presets are shown and some formats need Windows. */
  instantPreset?: AssociationPresetConfig;
  /** The marks shown on formats the app doesn't open yet, to explain under the list. */
  legend: AssociationClaim[];
  reclaimLabel: string;
  /** The formats to confirm in Windows, with those confirmed since the user went there. */
  guideItems: AssociationGuideItem[];
  isGuideDone: boolean;
  canOpenDefaultApps: boolean;
  footerText: string;
}

/** Derives the picker's surroundings; `guidedIds` are the formats being confirmed in Windows. */
export function buildFileAssociationsView(options: {
  appName: string;
  selectedIds: readonly string[];
  status: FileAssociationsStatus;
  presets?: readonly AssociationPresetConfig[];
  guidedIds?: readonly string[];
}): FileAssociationsView {
  const { appName, selectedIds, status, presets, guidedIds = [] } = options;
  const { entries } = status;
  const selectedSet = new Set(selectedIds);
  const isRegistered = status.registered && selectedIds.length > 0;
  const summary = summarizeFileAssociations(entries, selectedSet, isRegistered);
  const guided = new Set(guidedIds);

  const guideItems = entries
    .filter(
      (entry) =>
        isAssociationNeedsWindows(entry, selectedSet.has(entry.id), isRegistered) ||
        (guided.has(entry.id) && selectedSet.has(entry.id)),
    )
    .map((entry) => ({
      id: entry.id,
      label: entry.label,
      isDone: isAssociationActive(entry),
    }));

  const claims = new Set(
    entries.map(
      (entry) =>
        resolveAssociationBadge(entry, selectedSet.has(entry.id), isRegistered, appName).claim,
    ),
  );
  const instantIds = entries
    .filter(
      (entry) => !entry.mountedByWindows && (entry.canDirectClaim || isAssociationActive(entry)),
    )
    .map((entry) => entry.id);
  const hasInstantPreset =
    (presets?.length ?? 0) > 0 && instantIds.length > 0 && instantIds.length < entries.length;

  const canOpenDefaultApps =
    status.registered &&
    (selectedIds.length > 0 || entries.some((entry) => entry.ownerKind === "thisApp"));
  const count = selectedIds.length;
  let footerText = `All ${count} selected ${count === 1 ? "format is" : "formats are"} active for ${appName}.`;
  if (count === 0) {
    footerText = canOpenDefaultApps
      ? `Formats set in Windows still open with ${appName}. Change them in Windows Default Apps.`
      : `Select at least one format to register ${appName} in Windows Default Apps.`;
  } else if (!status.registered) {
    footerText = `Select at least one format to register ${appName} in Windows Default Apps.`;
  } else if (summary.needsWindowsCount > 0) {
    footerText = `${count} selected · ${summary.needsWindowsCount} left to confirm in Windows.`;
  } else if (summary.reclaimCount > 0) {
    footerText = `${count} selected · ${summary.reclaimCount} opened by something else.`;
  }

  return {
    isRegistered,
    summary,
    otherCopyPath:
      status.registered && !status.ownedByThisCopy ? status.holderPath || undefined : undefined,
    instantPreset: hasInstantPreset
      ? {
          id: "fui-instant",
          label: "All Instant",
          ids: instantIds,
          tooltip: `Every format ${appName} can open without a trip to Windows Default Apps`,
        }
      : undefined,
    legend: (["instant", "needsWindows"] as const).filter((claim) => claims.has(claim)),
    reclaimLabel: `Take Back ${summary.reclaimCount} ${summary.reclaimCount === 1 ? "Format" : "Formats"}`,
    guideItems,
    isGuideDone: guideItems.length > 0 && guideItems.every((item) => item.isDone),
    canOpenDefaultApps,
    footerText,
  };
}

/** The clicks that set one format in Windows Default Apps. */
export function getAssociationGuideSteps(appName: string): string[] {
  return [
    "Open Windows Default Apps with the button below.",
    `Click one of these formats there, then pick ${appName}.`,
    "Click Set default, then do the next one.",
  ];
}

const WATCH_INTERVAL_MS = 1500;
const WATCH_LIMIT_MS = 5 * 60 * 1000;

/**
 * Refreshes the status while the user is in Windows Default Apps, so each format is ticked off as
 * they set it. Gives up after five minutes; the returned function stops it earlier.
 */
export function watchFileAssociations(refresh: () => void, onGiveUp: () => void): () => void {
  const interval = setInterval(refresh, WATCH_INTERVAL_MS);
  const limit = setTimeout(() => {
    stop();
    onGiveUp();
  }, WATCH_LIMIT_MS);
  window.addEventListener("focus", refresh);
  const stop = () => {
    clearInterval(interval);
    clearTimeout(limit);
    window.removeEventListener("focus", refresh);
  };
  return stop;
}
