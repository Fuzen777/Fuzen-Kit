import { ICONS } from "../core/icons.js";
import { DRAWN_CHECK_SVG, triggerElementShake } from "../core/primitives.js";
import {
  areGlobalShortcutsEqual,
  captureGlobalShortcut,
  captureInAppShortcut,
  DEFAULT_SHORTCUT_ERROR_MESSAGES,
  formatGlobalShortcutKeys,
  formatInAppShortcutKeys,
  getHeldModifierLabels,
  normalizeInAppBinding,
  validateGlobalShortcut,
  validateInAppShortcut,
  type GlobalShortcut,
  type ShortcutFeedback,
} from "../core/shortcut.js";
import { createStatusMessage, type VanillaStatusMessageHandle } from "./statusMessage.js";

const CONFIRM_FLASH_MS = 900;

interface VanillaShortcutFieldBaseOptions {
  size?: "md" | "sm";
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  allowClear?: boolean;
  allowReset?: boolean;
  error?: ShortcutFeedback | null;
  warning?: ShortcutFeedback | null;
  onRecordingChange?: (recording: boolean) => void;
  className?: string;
}

export interface VanillaGlobalShortcutFieldOptions extends VanillaShortcutFieldBaseOptions {
  mode: "global";
  value: GlobalShortcut | null;
  defaultValue?: GlobalShortcut | null;
  onChange: (next: GlobalShortcut | null) => boolean | void | Promise<boolean | void>;
}

export interface VanillaInAppShortcutFieldOptions extends VanillaShortcutFieldBaseOptions {
  mode: "in-app";
  value: string | null;
  defaultValue?: string | null;
  onChange: (next: string | null) => boolean | void | Promise<boolean | void>;
}

export type VanillaShortcutFieldOptions =
  | VanillaGlobalShortcutFieldOptions
  | VanillaInAppShortcutFieldOptions;

export interface VanillaShortcutFieldHandle {
  el: HTMLDivElement;
  update(next: Partial<VanillaShortcutFieldOptions>): void;
  destroy(): void;
}

function renderKeyPills(container: HTMLElement, keys: string[], trailingEllipsis = false): void {
  const wrap = document.createElement("span");
  wrap.className = "fui-shortcut-keys";
  for (let i = 0; i < keys.length; i += 1) {
    const group = document.createElement("span");
    group.className = "fui-shortcut-key-group";
    if (i > 0) {
      const plus = document.createElement("span");
      plus.className = "fui-shortcut-plus";
      plus.setAttribute("aria-hidden", "true");
      plus.textContent = "+";
      group.appendChild(plus);
    }
    const kbd = document.createElement("kbd");
    kbd.className = "fui-shortcut-key";
    kbd.textContent = keys[i]!;
    group.appendChild(kbd);
    wrap.appendChild(group);
  }
  if (trailingEllipsis) {
    const plus = document.createElement("span");
    plus.className = "fui-shortcut-plus";
    plus.setAttribute("aria-hidden", "true");
    plus.textContent = "+";
    const ell = document.createElement("span");
    ell.className = "fui-shortcut-placeholder";
    ell.textContent = "…";
    wrap.append(plus, ell);
  }
  container.replaceChildren(wrap);
}

/**
 * Vanilla DOM `ShortcutField` (`1D` Split Well With Inset Trigger, `2C` Quiet Plus-Joined Pills).
 */
export function createShortcutField(
  initial: VanillaShortcutFieldOptions,
): VanillaShortcutFieldHandle {
  const opts = { ...initial } as VanillaShortcutFieldOptions;

  const root = document.createElement("div");
  const well = document.createElement("div");
  well.className = "fui-shortcut-well";
  well.setAttribute("role", "button");

  const valueWrap = document.createElement("div");
  valueWrap.className = "fui-shortcut-value";

  const actionsWrap = document.createElement("div");
  actionsWrap.className = "fui-shortcut-actions";

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "fui-shortcut-icon-btn";
  resetBtn.setAttribute("aria-label", "Reset to Default");
  resetBtn.dataset.tooltip = "Reset to Default";
  resetBtn.innerHTML = ICONS.undo;

  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "fui-shortcut-icon-btn";
  clearBtn.setAttribute("aria-label", "Clear Shortcut");
  clearBtn.dataset.tooltip = "Clear Shortcut";
  clearBtn.innerHTML = ICONS.close;

  const triggerPill = document.createElement("span");
  triggerPill.className = "fui-shortcut-trigger-pill";
  triggerPill.setAttribute("aria-hidden", "true");
  const addPillLayer = (className: string) => {
    const layer = document.createElement("span");
    layer.className = `fui-icon-morph-layer ${className}`;
    triggerPill.append(layer);
    return layer;
  };
  const recordLayer = addPillLayer("fui-shortcut-record");
  recordLayer.textContent = "Record";
  const listeningLayer = addPillLayer("fui-shortcut-listening");
  listeningLayer.textContent = "Listening…";
  const checkLayer = addPillLayer("fui-icon-morph-layer--ok");
  checkLayer.innerHTML = DRAWN_CHECK_SVG;

  well.append(valueWrap, actionsWrap);
  root.appendChild(well);

  let feedbackHandle: VanillaStatusMessageHandle | null = null;
  let recording = false;
  let saving = false;
  let confirmed = false;
  let heldMods: string[] = [];
  let localError: ShortcutFeedback | null = null;
  let confirmTimer: ReturnType<typeof setTimeout> | null = null;
  let shakeCleanup: (() => void) | null = null;

  function setRecording(next: boolean): void {
    if (recording !== next) {
      recording = next;
      opts.onRecordingChange?.(next);
    }
    if (!next) heldMods = [];
    render();
  }

  function triggerShake(): void {
    shakeCleanup?.();
    shakeCleanup = triggerElementShake(well);
  }

  function triggerConfirm(): void {
    if (confirmTimer !== null) clearTimeout(confirmTimer);
    confirmed = true;
    render();
    confirmTimer = setTimeout(() => {
      confirmed = false;
      confirmTimer = null;
      render();
    }, CONFIRM_FLASH_MS);
  }

  async function handleAssign(result: boolean | void | Promise<boolean | void>): Promise<void> {
    saving = true;
    render();
    try {
      const outcome = await result;
      saving = false;
      heldMods = [];
      if (outcome === false) {
        triggerShake();
        render();
        return;
      }
      localError = null;
      setRecording(false);
      triggerConfirm();
    } catch {
      saving = false;
      heldMods = [];
      localError = {
        tone: "error",
        message: DEFAULT_SHORTCUT_ERROR_MESSAGES.notSaved,
      };
      triggerShake();
      render();
    }
  }

  function render(): void {
    const size = opts.size ?? "md";
    const disabled = Boolean(opts.disabled);
    const placeholder = opts.placeholder ?? "None";

    root.className = opts.className
      ? `fui-shortcut-field ${opts.className}`
      : "fui-shortcut-field";
    root.dataset.size = size;
    if (disabled) root.dataset.disabled = "true";
    else delete root.dataset.disabled;

    well.tabIndex = disabled ? -1 : 0;
    well.setAttribute("aria-label", opts.label ?? "Keyboard Shortcut");
    well.setAttribute("aria-pressed", recording ? "true" : "false");
    if (saving) well.setAttribute("aria-busy", "true");
    else well.removeAttribute("aria-busy");
    if (disabled) well.setAttribute("aria-disabled", "true");
    else well.removeAttribute("aria-disabled");

    if (recording) well.dataset.recording = "true";
    else delete well.dataset.recording;

    const feedback = opts.error ?? localError ?? opts.warning ?? null;
    if (opts.error || localError) well.dataset.state = "error";
    else if (opts.warning) well.dataset.state = "warning";
    else if (confirmed) well.dataset.state = "confirmed";
    else delete well.dataset.state;

    const displayedKeys =
      opts.mode === "global"
        ? opts.value
          ? formatGlobalShortcutKeys(opts.value)
          : []
        : opts.value
          ? formatInAppShortcutKeys(opts.value)
          : [];

    if (recording) {
      if (heldMods.length > 0) {
        renderKeyPills(valueWrap, heldMods, true);
      } else {
        const ph = document.createElement("span");
        ph.className = "fui-shortcut-placeholder";
        ph.textContent = "Press keys…";
        valueWrap.replaceChildren(ph);
      }
    } else if (displayedKeys.length > 0) {
      renderKeyPills(valueWrap, displayedKeys, false);
    } else {
      const ph = document.createElement("span");
      ph.className = "fui-shortcut-placeholder";
      ph.textContent = placeholder;
      valueWrap.replaceChildren(ph);
    }

    const canReset =
      opts.allowReset !== false &&
      !disabled &&
      opts.defaultValue !== undefined &&
      (opts.mode === "global"
        ? !areGlobalShortcutsEqual(opts.value, opts.defaultValue)
        : normalizeInAppBinding(opts.value) !== normalizeInAppBinding(opts.defaultValue));
    const canClear = opts.allowClear !== false && !disabled && displayedKeys.length > 0;

    if (recording) triggerPill.dataset.recording = "true";
    else delete triggerPill.dataset.recording;
    if (confirmed) triggerPill.dataset.confirmed = "true";
    else delete triggerPill.dataset.confirmed;

    recordLayer.dataset.shown = String(!recording && !confirmed);
    listeningLayer.dataset.shown = String(recording);
    checkLayer.dataset.shown = String(confirmed);

    // The pill stays in place, or putting it back would cut its animation short.
    if (triggerPill.parentNode !== actionsWrap) actionsWrap.append(triggerPill);
    if (canReset) actionsWrap.prepend(resetBtn);
    else resetBtn.remove();
    if (canClear) triggerPill.before(clearBtn);
    else clearBtn.remove();

    if (feedback) {
      if (!feedbackHandle) {
        feedbackHandle = createStatusMessage({
          tone: feedback.tone,
          message: feedback.message,
          detail: feedback.detail,
          className: "fui-shortcut-feedback",
        });
        root.appendChild(feedbackHandle.element);
      } else {
        feedbackHandle.update({
          tone: feedback.tone,
          message: feedback.message,
          detail: feedback.detail,
        });
      }
    } else if (feedbackHandle) {
      feedbackHandle.destroy();
      feedbackHandle = null;
    }
  }

  const onWellClick = () => {
    if (opts.disabled || saving) return;
    if (!recording) {
      localError = null;
      confirmed = false;
      setRecording(true);
    }
    well.focus();
  };

  const onBlur = () => {
    if (recording) setRecording(false);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (opts.disabled || saving) return;
    if (event.key === "Tab") {
      if (recording) setRecording(false);
      return;
    }
    if (!recording) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        localError = null;
        confirmed = false;
        setRecording(true);
      }
      return;
    }
    event.preventDefault();
    event.stopPropagation();

    if (
      event.key === "Escape" &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.shiftKey &&
      !event.metaKey
    ) {
      localError = null;
      setRecording(false);
      return;
    }

    const evLike = {
      key: event.key,
      code: event.code,
      keyCode: event.keyCode,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
      shiftKey: event.shiftKey,
      metaKey: event.metaKey,
    };

    if (opts.mode === "global") {
      const captured = captureGlobalShortcut(evLike);
      if (captured === null) {
        heldMods = getHeldModifierLabels(evLike, true);
        render();
        return;
      }
      const check = validateGlobalShortcut(captured);
      if (!check.ok && check.error) {
        heldMods = [];
        localError = {
          tone: "error",
          message: DEFAULT_SHORTCUT_ERROR_MESSAGES[check.error],
        };
        triggerShake();
        render();
        return;
      }
      void handleAssign(opts.onChange(captured));
    } else {
      const captured = captureInAppShortcut(evLike);
      if (captured === null) {
        heldMods = getHeldModifierLabels(evLike, true);
        render();
        return;
      }
      const check = validateInAppShortcut(captured);
      if (!check.ok && check.error) {
        heldMods = [];
        localError = {
          tone: "error",
          message: DEFAULT_SHORTCUT_ERROR_MESSAGES[check.error],
        };
        triggerShake();
        render();
        return;
      }
      void handleAssign(opts.onChange(captured));
    }
  };

  const onKeyUp = (event: KeyboardEvent) => {
    if (!recording) return;
    heldMods = getHeldModifierLabels(
      {
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        metaKey: event.metaKey,
      },
      true,
    );
    render();
  };

  const onPreventBlur = (event: MouseEvent) => event.preventDefault();

  const onResetClick = (event: MouseEvent) => {
    event.stopPropagation();
    if (opts.disabled || saving || opts.defaultValue === undefined) return;
    localError = null;
    if (opts.mode === "global") {
      void handleAssign(opts.onChange(opts.defaultValue));
    } else {
      void handleAssign(opts.onChange(opts.defaultValue));
    }
  };

  const onClearClick = (event: MouseEvent) => {
    event.stopPropagation();
    if (opts.disabled || saving) return;
    localError = null;
    setRecording(false);
    void handleAssign(opts.onChange(null));
  };

  well.addEventListener("click", onWellClick);
  well.addEventListener("blur", onBlur);
  well.addEventListener("keydown", onKeyDown);
  well.addEventListener("keyup", onKeyUp);
  resetBtn.addEventListener("mousedown", onPreventBlur);
  resetBtn.addEventListener("click", onResetClick);
  clearBtn.addEventListener("mousedown", onPreventBlur);
  clearBtn.addEventListener("click", onClearClick);

  render();

  return {
    el: root,
    update(next) {
      Object.assign(opts, next);
      render();
    },
    destroy() {
      if (confirmTimer !== null) clearTimeout(confirmTimer);
      shakeCleanup?.();
      if (recording) opts.onRecordingChange?.(false);
      feedbackHandle?.destroy();
      well.removeEventListener("click", onWellClick);
      well.removeEventListener("blur", onBlur);
      well.removeEventListener("keydown", onKeyDown);
      well.removeEventListener("keyup", onKeyUp);
      resetBtn.removeEventListener("mousedown", onPreventBlur);
      resetBtn.removeEventListener("click", onResetClick);
      clearBtn.removeEventListener("mousedown", onPreventBlur);
      clearBtn.removeEventListener("click", onClearClick);
      root.remove();
    },
  };
}
