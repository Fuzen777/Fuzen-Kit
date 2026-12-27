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
  canDirectClaim: boolean;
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
}

export interface AssociationBadgeInfo {
  isActiveBadge: boolean;
  isAmber: boolean;
  showCheck: boolean;
  label: string;
  tooltip: string;
}

/** Returns whether two string arrays contain the exact same unique IDs. */
export function sameIdSet(a: ReadonlySet<string>, b: readonly string[]): boolean {
  if (a.size !== b.length) return false;
  for (const item of b) {
    if (!a.has(item)) return false;
  }
  return true;
}

/** Returns whether an entry is checked/registered but still needs assignment in Windows Default Apps. */
export function isAssociationNeedsWindows(
  entry: AssociationEntryStatus,
  checked: boolean,
  registered: boolean,
): boolean {
  return (
    checked &&
    registered &&
    (entry.ownerKind === "other" ||
      entry.ownerKind === "otherCopy" ||
      entry.ownerKind === "windowsAsks" ||
      entry.ownerKind === "unclaimed")
  );
}

/** Computes Active / Instant / Needs Windows summary counts for the selected IDs. */
export function summarizeFileAssociations(
  entries: readonly AssociationEntryStatus[],
  selectedSet: ReadonlySet<string>,
  registered: boolean,
): FileAssociationsSummary {
  let activeCount = 0;
  let instantCount = 0;
  let needsWindowsCount = 0;
  if (registered) {
    for (const entry of entries) {
      if (!selectedSet.has(entry.id)) continue;
      if (entry.ownerKind === "thisApp") {
        activeCount += 1;
      } else if (entry.ownerKind === "thisAppDirect") {
        activeCount += 1;
        instantCount += 1;
      } else {
        needsWindowsCount += 1;
      }
    }
  }
  return { activeCount, instantCount, needsWindowsCount };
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
    if (ownerKind === "thisApp" || ownerKind === "thisAppDirect") {
      return {
        isActiveBadge: false,
        isAmber: false,
        showCheck: false,
        label: appName,
        tooltip: `${targetLabel} is currently opened by ${appName}. Check to keep it managed.`,
      };
    }
    if (ownerKind === "otherCopy") {
      return {
        isActiveBadge: false,
        isAmber: false,
        showCheck: false,
        label: "Other Copy",
        tooltip: `${targetLabel} is currently opened by another copy of ${appName}.`,
      };
    }
    if (ownerKind === "windowsAsks") {
      return {
        isActiveBadge: false,
        isAmber: false,
        showCheck: false,
        label: "Ask Each Time",
        tooltip: `Windows currently asks which app should open ${targetLabel}.`,
      };
    }
    if (ownerKind === "other") {
      return {
        isActiveBadge: false,
        isAmber: false,
        showCheck: false,
        label: fallbackOther,
        tooltip: canDirectClaim
          ? `Currently opened by ${fallbackOther}. Check to claim ${targetLabel} automatically.`
          : `Currently opened by ${fallbackOther}. Check to add ${appName} to Windows Default Apps.`,
      };
    }
    return {
      isActiveBadge: false,
      isAmber: false,
      showCheck: false,
      label: "None",
      tooltip: canDirectClaim
        ? `No default app set for ${targetLabel}. Check to claim it automatically.`
        : `No default app set for ${targetLabel}. Check to add ${appName} to Windows Default Apps.`,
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
  if (ownerKind === "windowsAsks") {
    return {
      isActiveBadge: true,
      isAmber: true,
      showCheck: false,
      label: "Ask Each Time",
      tooltip: `Windows asks which app should open ${targetLabel}. Pick ${appName} in Default Apps.`,
    };
  }
  if (ownerKind === "unclaimed") {
    return {
      isActiveBadge: true,
      isAmber: true,
      showCheck: false,
      label: "None",
      tooltip: `Registered for ${targetLabel}. Pick ${appName} in Windows Default Apps to finish.`,
    };
  }
  return {
    isActiveBadge: true,
    isAmber: true,
    showCheck: false,
    label: fallbackOther,
    tooltip: `Currently owned by ${fallbackOther}. Pick ${appName} in Windows Default Apps to switch.`,
  };
}
