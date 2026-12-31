import { createThemeMorphSvgMarkup, runThemeTransition } from "../../core/themeTransition.js";
import {
  CAPTION_GLYPHS,
  DEFAULT_THEME_BUTTON_LABELS,
  DEFAULT_WINDOW_CONTROL_LABELS,
  isWindowsDark,
  nextTheme,
  themeButtonLabel,
  trackWindowTop,
  watchWindowsDark,
  type ThemeButtonLabels,
  type ThemeChoice,
  type WindowControlLabels,
} from "../../core/titleBar.js";
import { syncCaptionColor, trackMaximizeButton, watchWindow, windowActions } from "../windowHost.js";

let nextThemeMaskId = 0;

export interface MountedElement {
  element: HTMLElement;
  /** Takes the element away and stops following the window. */
  destroy: () => void;
}

export interface MountedThemeButton extends MountedElement {
  /** Shows the theme picked elsewhere, such as in Settings. */
  setTheme: (theme: ThemeChoice) => void;
}

export interface VanillaThemeButtonOptions {
  theme: ThemeChoice;
  /** Saves and applies the theme just picked. The button shows it at once. */
  onChange: (theme: ThemeChoice) => void | Promise<void>;
  /** SVG markup in place of the built-in morphing Sun, Moon, and Half-Eclipse Auto glyph. */
  icons?: Partial<Record<ThemeChoice, string>>;
  labels?: Partial<ThemeButtonLabels>;
  /** Enables the `2C` Dramatic Iris reveal with `2 px` Signature rim and `3B` reverse direction (default `true`). */
  animateReveal?: boolean;
}

export interface VanillaTitleBarOptions {
  /** Content for the bar's slots. Without any, what the bar already holds stays as it is. */
  left?: Node;
  center?: Node;
  right?: Node;
  /** 44 px by default. A number is in pixels; `auto` fits the content. */
  height?: number | string;
  /** Off for the piece of a title bar that isn't at the window's right, such as the one above a sidebar. */
  windowControls?: boolean;
  controlLabels?: Partial<WindowControlLabels>;
  /** The theme button, just before the window buttons. */
  themeButton?: VanillaThemeButtonOptions;
}

export interface MountedTitleBar {
  /** Shows the theme picked elsewhere, such as in Settings. */
  setTheme: (theme: ThemeChoice) => void;
  /** Takes away what was added to the bar and stops following the window. */
  destroy: () => void;
}

function setLabel(button: HTMLElement, label: string) {
  button.setAttribute("aria-label", label);
  button.dataset.tooltip = label;
}

/** Out of the Tab order, as Windows' own are: the window's menu (Alt+Space) holds the same actions. */
function captionButton(label: string, glyph: string, onClick: () => void, className = ""): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.tabIndex = -1;
  button.className = `fui-caption-button ${className}`.trim();
  setLabel(button, label);
  button.addEventListener("click", onClick);
  const icon = document.createElement("span");
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = glyph;
  button.append(icon);
  return button;
}

/** Adds Minimize, Maximize (Restore Down while maximized) and Close at the end of `parent`. */
export function mountWindowControls(parent: HTMLElement, labels?: Partial<WindowControlLabels>): MountedElement {
  const text = { ...DEFAULT_WINDOW_CONTROL_LABELS, ...labels };
  const element = document.createElement("div");
  element.className = "fui-window-controls";
  element.dataset.inactive = "false";
  const maximize = captionButton(text.maximize, CAPTION_GLYPHS.maximize, windowActions.toggleMaximize);
  maximize.dataset.pointer = "rest";
  element.append(
    captionButton(text.minimize, CAPTION_GLYPHS.minimize, windowActions.minimize),
    maximize,
    captionButton(text.close, CAPTION_GLYPHS.close, windowActions.close, "fui-caption-close"),
  );
  parent.append(element);

  const stopWatching = watchWindow({
    onMaximized: (maximized) => {
      setLabel(maximize, maximized ? text.restore : text.maximize);
      maximize.firstElementChild!.textContent = maximized ? CAPTION_GLYPHS.restore : CAPTION_GLYPHS.maximize;
    },
    onFocused: (focused) => {
      element.dataset.inactive = String(!focused);
    },
    onMaximizeButton: (state) => {
      maximize.dataset.pointer = state;
    },
  });
  const stopTracking = trackMaximizeButton(maximize);
  return {
    element,
    destroy: () => {
      stopWatching();
      stopTracking();
      element.remove();
    },
  };
}

/** Adds the theme button at the end of `parent`: a click switches between light and dark, a right-click sets Auto. */
export function mountThemeButton(parent: HTMLElement, options: VanillaThemeButtonOptions): MountedThemeButton {
  const labels = { ...DEFAULT_THEME_BUTTON_LABELS, ...options.labels };
  const animateReveal = options.animateReveal !== false;
  let theme = options.theme;
  let pendingTheme: ThemeChoice | null = null;
  let pickToken = 0;
  let lastKnownOsDark: boolean | null = options.theme === "auto" ? isWindowsDark() : null;
  let morphMounted = false;
  const maskId = `fui-theme-mask-${++nextThemeMaskId}`;
  const element = document.createElement("button");
  element.type = "button";
  element.className = "fui-theme-button";

  const refreshLabel = () => {
    const windowsDark = isWindowsDark();
    if (theme === "auto") {
      lastKnownOsDark = windowsDark;
    }
    setLabel(element, themeButtonLabel(theme, windowsDark, labels));
  };
  const renderTheme = (next: ThemeChoice) => {
    theme = next;
    element.dataset.themeChoice = theme;
    const customIcon = options.icons?.[theme];
    if (customIcon !== undefined) {
      morphMounted = false;
      element.innerHTML = customIcon;
    } else if (!morphMounted) {
      element.innerHTML = createThemeMorphSvgMarkup(maskId);
      morphMounted = true;
    }
    refreshLabel();
  };
  const setTheme = (next: ThemeChoice) => {
    pendingTheme = null;
    renderTheme(next);
  };
  const pick = (next: ThemeChoice) => {
    const activeChoice = pendingTheme ?? theme;
    if (next === activeChoice) return;
    const token = ++pickToken;
    const apply = () => {
      renderTheme(next);
      return options.onChange(next);
    };
    if (animateReveal) {
      pendingTheme = next;
      runThemeTransition(element, apply, {
        toDark: next === "auto" ? undefined : next === "dark",
        fallbackToDark: next === "auto" ? (lastKnownOsDark ?? undefined) : undefined,
        targetKey: next,
        onSettled: () => {
          if (pickToken === token) {
            pendingTheme = null;
          }
        },
      });
    } else {
      pendingTheme = null;
      void apply();
    }
  };
  element.addEventListener("click", () => {
    const windowsDark = isWindowsDark();
    const osDark = theme === "auto" ? windowsDark : (lastKnownOsDark ?? windowsDark);
    pick(nextTheme(pendingTheme ?? theme, osDark));
  });
  element.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if ((pendingTheme ?? theme) !== "auto") pick("auto");
  });
  setTheme(theme);
  parent.append(element);

  const stopWatching = watchWindowsDark(refreshLabel);
  return {
    element,
    setTheme,
    destroy: () => {
      stopWatching();
      element.remove();
    },
  };
}

/**
 * Makes `bar` the title bar of a window without a frame of its own (`decorations: false`). Its empty space moves the
 * window, and a double-click there maximizes or restores it: Tauri does both, from `data-tauri-drag-region`.
 */
export function mountTitleBar(bar: HTMLElement, options: VanillaTitleBarOptions = {}): MountedTitleBar {
  const { left, center, right, height, windowControls = true, controlLabels, themeButton } = options;
  const added: HTMLElement[] = [];
  const addSlot = (name: "left" | "center" | "right", content?: Node) => {
    const slot = document.createElement("div");
    slot.className = `fui-title-bar-${name}`;
    if (content) slot.append(content);
    bar.append(slot);
    added.push(slot);
    return slot;
  };

  bar.classList.add("fui-title-bar");
  bar.setAttribute("data-tauri-drag-region", "deep");
  if (height !== undefined) {
    bar.style.setProperty("--fui-title-bar-height", typeof height === "number" ? `${height}px` : height);
  }
  if (left || center || right) addSlot("left", left);
  if (center) addSlot("center", center);
  const end = addSlot("right", right);
  const theme = themeButton ? mountThemeButton(end, themeButton) : null;
  const controls = windowControls ? mountWindowControls(end, controlLabels) : null;
  const stopCaption = windowControls ? syncCaptionColor(bar) : null;
  const stopTracking = trackWindowTop(bar);

  return {
    setTheme: (next) => theme?.setTheme(next),
    destroy: () => {
      stopCaption?.();
      stopTracking();
      theme?.destroy();
      controls?.destroy();
      for (const slot of added) slot.remove();
      bar.classList.remove("fui-title-bar");
      bar.removeAttribute("data-tauri-drag-region");
      bar.style.removeProperty("--fui-title-bar-height");
    },
  };
}
