export {
  mountThemeButton,
  mountTitleBar,
  mountWindowControls,
  type MountedElement,
  type MountedThemeButton,
  type MountedTitleBar,
  type VanillaThemeButtonOptions,
  type VanillaTitleBarOptions,
} from "./titleBar.js";
export {
  mountToastOverlay,
  type MountedToastOverlay,
  type VanillaToastOverlayOptions,
} from "./toastOverlay.js";
export {
  dismissOverlayNotification,
  getOverlayConfig,
  getOverlayNotifications,
  hideOverlayWindow,
  openOverlayNotification,
  pushDesktopNotification,
  resizeOverlayWindow,
  setOverlayConfig,
  watchMissedNotifications,
  watchNotificationActions,
  watchOpenedNotifications,
  watchOverlayConfig,
  watchOverlayNotifications,
  type OverlayConfig,
  type OverlayNotification,
  type OverlayNotificationInput,
  type OverlayNotificationAction,
  type PressedNotificationAction,
} from "../notificationsHost.js";
export {
  createUpdaterController,
  type UpdaterControllerHandle,
  type UpdaterControllerOptions,
} from "./updater.js";
export {
  applyUpdate,
  cancelUpdateDownload,
  checkForUpdates,
  clearUpdaterToken,
  consumeUpdateResult,
  downloadUpdate,
  getUpdaterState,
  goBackToStable,
  repairInstallation,
  setUpdateMode,
  setUpdateChannel,
  setUpdaterToken,
  switchToPortable,
  watchUpdateReady,
  watchUpdateResult,
  watchUpdaterState,
} from "../updaterHost.js";
export type { ThemeButtonLabels, ThemeChoice, WindowControlLabels } from "../../core/titleBar.js";
export {
  runThemeTransition,
  THEME_TRANSITION_DURATION_MS,
  THEME_TRANSITION_EASING,
  type ThemeTransitionOptions,
} from "../../core/themeTransition.js";
export { getBackdropSupport, setBackdrop, setBackdropStrength } from "../backdropHost.js";
export {
  BACKDROP_PER_THEME_NOTE,
  DEFAULT_BACKDROP_STRENGTH,
  adoptBackdropChoice,
  backdropOptions,
  getBackdropChoices,
  saveBackdropChoice,
  watchBackdropChoices,
  type Backdrop,
  type BackdropChoice,
  type BackdropChoices,
  type BackdropSupport,
  type BackdropTheme,
} from "../../core/backdrop.js";
