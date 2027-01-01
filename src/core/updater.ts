import { compareVersions, parseReleaseBody } from "./parser.js";
import type { ChangelogRelease, UpdateOfferState } from "./types.js";
import type { NotificationInput } from "./notifications.js";

export type UpdateMode = "manual" | "notify" | "download" | "auto";

/** Which versions a copy is offered, in an app that lets the user get betas. */
export type UpdateChannel = "stable" | "beta";

export type CopyKind = "installed" | "portable" | "orphanedInstall" | "other";

export type UpdaterPhase =
  | "upToDate"
  | "checking"
  | "available"
  | "downloading"
  | "ready"
  | "applying"
  | "failed";

export type UpdaterApplyOutcome = "updated" | "failed";

export interface UpdaterApplyResult {
  fromVersion: string;
  targetVersion: string;
  outcome: UpdaterApplyOutcome;
  reason?: string | null;
  silent: boolean;
  timestamp: string;
}

export type UpdaterErrorKind =
  | "tokenMissing"
  | "tokenRejected"
  | "tokenNoAccess"
  | "rateLimited"
  | "network"
  | "other";

export interface UpdaterSnapshot {
  phase: UpdaterPhase;
  mode: UpdateMode;
  copyKind: CopyKind;
  canSelfUpdate: boolean;
  blockedReason?: string | null;
  /** Installing asks Windows for administrator permission, as a copy installed for all users does. */
  needsElevation?: boolean;
  currentVersion: string;
  targetVersion?: string | null;
  releaseDate?: string | null;
  notes?: string | null;
  sizeBytes?: number | null;
  downloadedBytes: number;
  sourceLabel?: string | null;
  lastCheckedAt?: string | null;
  errorMessage?: string | null;
  errorDetail?: string | null;
  errorKind?: UpdaterErrorKind | null;
  requiresToken?: boolean;
  tokenSaved?: boolean;
  lastResult?: UpdaterApplyResult | null;
  shouldDeferWhatsNew?: boolean;
  idleTimeoutSecs?: number;
  /** Missing when the app has no beta channel. */
  channel?: UpdateChannel | null;
  /** The app copies its data before the first beta. */
  savesDataBeforeBeta?: boolean;
  /** This copy runs a beta and has what it takes to go back to the stable version. */
  canGoBack?: boolean;
  /** Newest stable version, known while on Beta. */
  stableVersion?: string | null;
}

/** Whether `version` comes before its stable version, as `0.5.0-beta.1` does before `0.5.0`. */
export function isBetaVersion(version?: string | null): boolean {
  return /^v?\d+\.\d+\.\d+-[a-z]/i.test(version?.trim() ?? "");
}

/** The sentences and labels of the beta choice. */
export function describeBetaChannel(appName: string, snapshot: UpdaterSnapshot) {
  const current = snapshot.currentVersion.replace(/^v/i, "");
  const next = current.split("-")[0];
  const stable = snapshot.stableVersion?.replace(/^v/i, "");
  const target = stable ?? "the last stable version";
  return {
    join: `Beta versions may have bugs.${snapshot.savesDataBeforeBeta ? " Your data is backed up before the first one." : ""} You can turn this off at any time.`,
    waiting: `You keep ${current} until ${next} is out, then you're back on stable versions.`,
    leave: `${appName} ${current} is newer than the last stable version. You can keep it until ${next} is out.`,
    goBack: snapshot.savesDataBeforeBeta
      ? `Going back to ${target} now also puts back the data saved before your first beta version. What you added since is lost.`
      : `Going back installs ${target} now.`,
    goBackLabel: stable ? `Go Back to ${stable}` : "Go Back Now",
    waitLabel: `Wait for ${next}`,
  };
}

/** The first beta is only installed by a click or while idle, since the running app has to save its data first. */
export function installsOnNextLaunch(snapshot: UpdaterSnapshot): boolean {
  return !isBetaVersion(snapshot.targetVersion) || isBetaVersion(snapshot.currentVersion);
}

export const DEFAULT_IDLE_TIMEOUT_SECS = 30;

export const UPDATE_MODE_ORDER: readonly UpdateMode[] = [
  "manual",
  "notify",
  "download",
  "auto",
] as const;

export const UPDATE_MODE_LABELS: Readonly<Record<UpdateMode, string>> = {
  manual: "Manual",
  notify: "Notify",
  download: "Download",
  auto: "Auto",
};

export const COPY_KIND_LABELS: Readonly<Record<CopyKind, string>> = {
  installed: "Installed",
  portable: "Portable",
  orphanedInstall: "Repair Needed",
  other: "Read-Only",
};

/** Clamps `download` and `auto` down to `notify` when this copy cannot self-update. */
export function effectiveUpdateMode(mode: UpdateMode, canSelfUpdate: boolean): UpdateMode {
  if (!canSelfUpdate && (mode === "download" || mode === "auto")) {
    return "notify";
  }
  return mode;
}

/** Formats an unfocused idle threshold in seconds for UI labels (for example `30s`, `1 min`, `2m 30s`). */
export function formatIdleDuration(seconds?: number | null): string {
  const secs =
    typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
      ? Math.round(seconds)
      : DEFAULT_IDLE_TIMEOUT_SECS;
  if (secs < 60) return `${secs}s`;
  if (secs % 60 === 0) return `${secs / 60} min`;
  return `${Math.floor(secs / 60)}m ${secs % 60}s`;
}

/** Returns the dynamic sentence explaining the active `UpdateMode`. */
export function describeUpdateMode(
  mode: UpdateMode,
  idleActivityDetail?: string,
  idleTimeoutSecs?: number | null,
): string {
  switch (mode) {
    case "manual":
      return "Only checks when you click Check Now.";
    case "notify":
      return "Checks GitHub Releases daily and lets you know when a new version is out.";
    case "download":
      return "Downloads and verifies updates in the background, then installs on next launch or when you click Restart.";
    case "auto": {
      const waitLabel = formatIdleDuration(idleTimeoutSecs);
      const detail = idleActivityDetail?.trim();
      const busyPart = detail
        ? /^no\b/i.test(detail)
          ? `, with ${detail}`
          : ` once ${detail} is idle`
        : "";
      return `Downloads in the background and restarts quietly after ${waitLabel} unfocused${busyPart} (never steals focus).`;
    }
  }
}

/** What to know before picking Auto for a copy installed for all users. `null` when there is nothing to warn about. */
export function describeElevationWarning(snapshot: UpdaterSnapshot): string | null {
  const isAuto = effectiveUpdateMode(snapshot.mode, snapshot.canSelfUpdate) === "auto";
  return isAuto && snapshot.needsElevation
    ? "This copy is installed for all users, so Windows asks for administrator permission before each update, even while you're doing something else."
    : null;
}

/** Maps an `UpdaterSnapshot` into the `UpdateOfferState` consumed by `WhatsNewModal` `mode="offer"`. */
export function toUpdateOfferState(snapshot: UpdaterSnapshot): UpdateOfferState | null {
  const target = snapshot.targetVersion?.replace(/^v/i, "").trim();
  if (!target) return null;
  const channel = isBetaVersion(target) ? "Beta" : "Stable";

  if (!snapshot.canSelfUpdate) {
    return {
      phase: "portable",
      targetVersion: target,
      channel,
      releaseDate: snapshot.releaseDate ?? null,
      sizeBytes: snapshot.sizeBytes ?? null,
      downloadedBytes: snapshot.downloadedBytes,
      sourceLabel: snapshot.sourceLabel ?? "GitHub Release",
    };
  }

  let phase: UpdateOfferState["phase"];
  switch (snapshot.phase) {
    case "downloading":
      phase = "downloading";
      break;
    case "ready":
    case "applying":
      phase = "ready";
      break;
    case "failed":
      phase = "failed";
      break;
    default:
      phase = "available";
      break;
  }

  return {
    phase,
    targetVersion: target,
    channel,
    releaseDate: snapshot.releaseDate ?? null,
    sizeBytes: snapshot.sizeBytes ?? null,
    downloadedBytes: snapshot.downloadedBytes,
    sourceLabel: snapshot.sourceLabel ?? undefined,
    errorMessage: snapshot.errorMessage ?? null,
    errorDetail: snapshot.errorDetail ?? null,
  };
}

/** Parses an updater snapshot's Markdown release notes into a single `ChangelogRelease` entry. */
export function parseOfferReleases(
  snapshot: Pick<UpdaterSnapshot, "targetVersion" | "releaseDate" | "notes">,
): ChangelogRelease[] {
  const version = snapshot.targetVersion?.replace(/^v/i, "").trim();
  const notes = snapshot.notes?.trim();
  if (!version || !notes) return [];
  const body = parseReleaseBody(notes);
  return [
    {
      version,
      date: snapshot.releaseDate ?? null,
      ...body,
      notice: body.notice ?? (isBetaVersion(version) ? "This is a beta version. It may have bugs." : null),
    },
  ];
}

/** Computes an integer download percentage (0–100), or `null` when total size is unknown. */
export function getDownloadPercent(received: number, total?: number | null): number | null {
  if (!total || total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((received / total) * 100)));
}

/** Formats a brief relative timestamp (e.g., `Just now`, `14m ago`, `2h ago`, `3d ago`). */
export function formatRelativeCheckTime(iso?: string | null, nowMs = Date.now()): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return null;
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

/** Builds a Style A2 notification input for a completed background download (`ready` state). */
export function buildUpdateReadyToast(
  snapshot: UpdaterSnapshot,
  actions: { onRestartNow?: () => void } = {},
): NotificationInput | null {
  const version = snapshot.targetVersion?.replace(/^v/i, "").trim();
  if (!version) return null;
  return {
    tone: "info",
    title: `Update Ready · v${version}`,
    message:
      snapshot.mode === "auto"
        ? `Verified and staged. Will install ${installsOnNextLaunch(snapshot) ? "on next launch or " : ""}when unfocused.`
        : installsOnNextLaunch(snapshot)
          ? "Verified and staged. Will install on next launch."
          : "Verified and staged. Restart to install this beta.",
    ttlMs: 12000,
    action: actions.onRestartNow
      ? { label: "Restart Now", onClick: actions.onRestartNow }
      : undefined,
  };
}

/** Builds a Style A2 notification input for a post-restart `UpdaterApplyResult`. */
export function buildUpdateResultToast(
  result: UpdaterApplyResult,
  actions: { onOpenWhatsNew?: () => void; onRetry?: () => void } = {},
): NotificationInput {
  const target = result.targetVersion.replace(/^v/i, "").trim();
  const previous = result.fromVersion.replace(/^v/i, "").trim();
  if (result.outcome === "updated" && compareVersions(target, previous) < 0) {
    return { tone: "success", title: `Back to v${target}`, message: `Went back from v${previous}.`, ttlMs: 10000 };
  }
  if (result.outcome === "updated") {
    return {
      tone: "success",
      title: `Updated to v${target}`,
      message: result.silent
        ? `Installed quietly while unfocused. See what changed since v${previous}.`
        : `Now running v${target}. See what changed since v${previous}.`,
      ttlMs: 10000,
      action: actions.onOpenWhatsNew
        ? { label: "What's New", onClick: actions.onOpenWhatsNew }
        : undefined,
    };
  }
  return {
    tone: "warning",
    title: `Update to v${target} Failed`,
    message: `Restored v${previous}. Auto-apply paused for this version.`,
    detail: result.reason ?? undefined,
    ttlMs: null,
    action: actions.onRetry ? { label: "Retry Now", onClick: actions.onRetry } : undefined,
  };
}
