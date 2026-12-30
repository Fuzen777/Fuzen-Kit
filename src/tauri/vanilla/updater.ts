import type { NotificationInput } from "../../core/notifications.js";
import {
  buildUpdateReadyToast,
  buildUpdateResultToast,
  type UpdateMode,
  type UpdaterApplyResult,
  type UpdaterSnapshot,
} from "../../core/updater.js";
import {
  applyUpdate,
  cancelUpdateDownload,
  checkForUpdates,
  clearUpdaterToken,
  consumeUpdateResult,
  downloadUpdate,
  getUpdaterState,
  repairInstallation as repairInstallationHost,
  setUpdateMode,
  setUpdaterToken,
  switchToPortable as switchToPortableHost,
  watchUpdateReady,
  watchUpdateResult,
  watchUpdaterState,
} from "../updaterHost.js";

export interface UpdaterControllerOptions {
  onReadyToast?: (toast: NotificationInput, snapshot: UpdaterSnapshot) => void;
  onResultToast?: (toast: NotificationInput, result: UpdaterApplyResult) => void;
  onOpenWhatsNew?: () => void;
  onPersistMode?: (mode: UpdateMode) => void | Promise<void>;
}

export interface UpdaterControllerHandle {
  getSnapshot: () => UpdaterSnapshot | null;
  subscribe: (listener: (snapshot: UpdaterSnapshot | null) => void) => () => void;
  setMode: (mode: UpdateMode) => Promise<void>;
  checkNow: () => Promise<void>;
  download: () => Promise<void>;
  cancel: () => Promise<void>;
  apply: () => Promise<void>;
  switchToPortable: () => Promise<void>;
  repairInstallation: () => Promise<void>;
  setToken: (token: string) => Promise<void>;
  clearToken: () => Promise<void>;
  destroy: () => void;
}

/** Vanilla JS controller bridging `tauri-plugin-fuzen-updater` and `@fuzen/ui/vanilla` controls. */
export function createUpdaterController(
  options: UpdaterControllerOptions = {},
): UpdaterControllerHandle {
  let snapshot: UpdaterSnapshot | null = null;
  let active = true;
  const listeners = new Set<(snap: UpdaterSnapshot | null) => void>();

  const publish = (next: UpdaterSnapshot | null) => {
    snapshot = next;
    for (const listener of listeners) listener(snapshot);
  };

  const handleResult = (result: UpdaterApplyResult) => {
    const toast = buildUpdateResultToast(result, {
      onOpenWhatsNew: options.onOpenWhatsNew,
      onRetry: () => void downloadUpdate(),
    });
    options.onResultToast?.(toast, result);
  };

  void getUpdaterState().then((initial) => {
    if (!active || !initial) return;
    publish(initial);
    if (initial.lastResult) {
      void consumeUpdateResult().then((consumed) => {
        if (active && consumed) handleResult(consumed);
      });
    }
  });

  const stopState = watchUpdaterState((next) => {
    if (active) publish(next);
  });
  const stopReady = watchUpdateReady((readySnap) => {
    if (!active) return;
    const toast = buildUpdateReadyToast(readySnap, {
      onRestartNow: () => void applyUpdate(),
    });
    if (toast) options.onReadyToast?.(toast, readySnap);
  });
  const stopResult = watchUpdateResult((result) => {
    if (!active) return;
    void consumeUpdateResult();
    handleResult(result);
  });

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot);
      return () => {
        listeners.delete(listener);
      };
    },
    async setMode(mode) {
      await options.onPersistMode?.(mode);
      const next = await setUpdateMode(mode);
      if (next && active) publish(next);
    },
    async checkNow() {
      const next = await checkForUpdates();
      if (next && active) publish(next);
    },
    async download() {
      const next = await downloadUpdate();
      if (next && active) publish(next);
    },
    async cancel() {
      await cancelUpdateDownload();
    },
    async apply() {
      await applyUpdate();
    },
    async switchToPortable() {
      const next = await switchToPortableHost();
      if (next && active) publish(next);
    },
    async repairInstallation() {
      await repairInstallationHost();
    },
    async setToken(token: string) {
      const next = await setUpdaterToken(token);
      if (active && next) publish(next);
    },
    async clearToken() {
      const next = await clearUpdaterToken();
      if (active && next) publish(next);
    },
    destroy() {
      active = false;
      stopState();
      stopReady();
      stopResult();
      listeners.clear();
    },
  };
}
