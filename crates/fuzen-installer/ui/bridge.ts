/* What the page and the setup program (`src/ui.rs`) say to each other. */

export type DataLocation = "appdata" | "local";

export interface FolderInfo {
  path: string;
  freeBytes: number | null;
  needsAdmin: boolean;
  problem: string | null;
  dataLocation: DataLocation | null;
}

export interface Integration {
  id: string;
  label: string;
  default: boolean;
}

interface CommonState {
  title: string;
  name: string;
  version: string;
  image: string;
  signature: { fill: string; fillHover: string; text: string };
  size: number;
  integrations: Integration[];
}

export interface Existing {
  version: string;
  folder: string;
  needsAdmin: boolean;
  /** How the installed version compares to this setup's. */
  relation: "older" | "same" | "newer";
}

export interface SetupState extends CommonState {
  mode: "setup";
  startPortable: boolean;
  startAllUsers: boolean;
  folders: Record<"user" | "machine" | "portable", FolderInfo>;
  existing: Existing | null;
}

export interface UninstallState extends CommonState {
  mode: "uninstall";
  needsAdmin: boolean;
  data: { folders: string[]; size: number; elsewhere: string[]; description: string };
}

export interface ProgressState extends CommonState {
  mode: "progress";
}

export type FirstState = SetupState | UninstallState | ProgressState;

export interface InstallRequest {
  portable: boolean;
  scope: "user" | "machine";
  folder: string;
  dataLocation: DataLocation;
  startMenu: boolean;
  desktop: boolean;
}

export type StartAction = "install" | "upgrade" | "repair" | "uninstall";

export interface StartRequest {
  action: StartAction;
  closeApp?: boolean;
  deleteData?: boolean;
  integrations?: string[];
  install?: InstallRequest;
}

export type Ask =
  | { type: "ready"; height: number }
  | { type: "resize"; height: number }
  | { type: "drag" | "minimize" | "close" | "cancel" | "openApp" | "openUninstaller" }
  | { type: "browse"; folder: string; portable: boolean }
  | ({ type: "start" } & StartRequest);

export type Told =
  | { type: "folder"; portable: boolean; folder: FolderInfo | null }
  | { type: "running"; stillOpen: boolean; hasWindow: boolean }
  | { type: "closing" }
  | { type: "progress"; percent: number | null; file: string; canCancel: boolean }
  | { type: "done"; notes: string[] }
  | { type: "failed"; message: string; detail: string | null }
  | { type: "cancelled" };

declare global {
  interface Window {
    ipc?: { postMessage(message: string): void };
    fuzenSetupState?: FirstState;
    fuzenSetup?: (message: Told) => void;
  }
}

export function ask(message: Ask): void {
  window.ipc?.postMessage(JSON.stringify(message));
}

export function formatSize(bytes: number): string {
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 || unit === 0 ? Math.ceil(value) : value.toFixed(1)} ${units[unit]}`;
}
