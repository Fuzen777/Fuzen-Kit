import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  DEFAULT_BACKDROP_STRENGTH,
  clampBackdropStrength,
  isTransparencyReduced,
  watchTransparencyReduced,
  type Backdrop,
  type BackdropSupport,
} from "../core/backdrop.js";
import { whenThemeRevealCovers } from "../core/themeTransition.js";

/** The plugin's commands (`crates/tauri-plugin-fuzen-backdrop`). */
const SUPPORT_COMMAND = "plugin:fuzen-backdrop|backdrop_support";
const SET_COMMAND = "plugin:fuzen-backdrop|set_backdrop";

const NO_SUPPORT: BackdropSupport = { mica: false, micaAlt: false, acrylic: false };

let requested: Backdrop = "solid";
let watching = false;
/** One switch at a time, in order, so the page always ends up matching the window. */
let switching: Promise<Backdrop> = Promise.resolve("solid");

/** The effects Windows supports. None in a browser, or without the plugin. */
export async function getBackdropSupport(): Promise<BackdropSupport> {
  if (!isTauri()) return NO_SUPPORT;
  try {
    return await invoke<BackdropSupport>(SUPPORT_COMMAND);
  } catch (error) {
    console.warn("@fuzen/ui: no window transparency, because the Fuzen backdrop plugin didn't answer.", error);
    return NO_SUPPORT;
  }
}

function drawLayers(backdrop: Backdrop) {
  const root = document.documentElement;
  if (backdrop === "solid") delete root.dataset.fuiBackdrop;
  else root.dataset.fuiBackdrop = backdrop;
}

function waitTwoFrames(): Promise<void> {
  if (typeof requestAnimationFrame !== "function") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });
}

function refresh(): Promise<Backdrop> {
  switching = switching.then(async () => {
    await whenThemeRevealCovers();
    const backdrop = isTransparencyReduced() ? "solid" : requested;
    // The page turns solid before the effect goes away, and translucent only once it is there.
    const wasTranslucent = Boolean(document.documentElement.dataset.fuiBackdrop);
    if (backdrop === "solid") drawLayers("solid");
    if (!isTauri()) {
      drawLayers("solid");
      return "solid";
    }
    if (backdrop === "solid" && wasTranslucent) {
      await waitTwoFrames();
    }
    try {
      const shown = await invoke<Backdrop>(SET_COMMAND, { backdrop });
      drawLayers(shown);
      return shown;
    } catch (error) {
      drawLayers("solid");
      console.error("@fuzen/ui: couldn't change the window's transparency.", error);
      return "solid";
    }
  });
  return switching;
}

/**
 * Shows `backdrop` behind the window, draws the page's translucent layers over it, and returns what is really shown.
 * It goes solid while Windows' Transparency Effects setting is off, and comes back with it.
 */
export function setBackdrop(backdrop: Backdrop, strength: number = DEFAULT_BACKDROP_STRENGTH): Promise<Backdrop> {
  requested = backdrop;
  setBackdropStrength(strength);
  if (!watching) {
    watching = true;
    watchTransparencyReduced(() => void refresh());
  }
  return refresh();
}

/** Moves the layers between nearly solid (0) and as clear as stays readable (100), without touching the window. */
export function setBackdropStrength(strength: number): void {
  document.documentElement.style.setProperty(
    "--fui-backdrop-strength",
    String(clampBackdropStrength(strength) / 100),
  );
}
