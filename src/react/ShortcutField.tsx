import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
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
import { SvgIcon } from "./ReleaseBody.js";
import { StatusMessage } from "./StatusMessage.js";

const CONFIRM_FLASH_MS = 1200;

interface ShortcutFieldBaseProps {
  /** Control height: `md` (`30 px`, default) or `sm` (`26 px` for dense keybind tables). */
  size?: "md" | "sm";
  /** Accessible name for the shortcut recorder control. */
  label?: string;
  "aria-label"?: string;
  /** Shown when no shortcut is assigned (default `"None"`). */
  placeholder?: string;
  disabled?: boolean;
  /** Show inline Clear (`×`) button when a shortcut is assigned (default `true`). */
  allowClear?: boolean;
  /** Show inline Reset (`↺`) button when `defaultValue` is provided and differs (default `true`). */
  allowReset?: boolean;
  /** External refusal error rendered as an inline `StatusMessage` beneath the well. */
  error?: ShortcutFeedback | null;
  /** External soft conflict warning rendered as an inline `StatusMessage` beneath the well. */
  warning?: ShortcutFeedback | null;
  /** Fired whenever the recorder enters or exits active listening mode. */
  onRecordingChange?: (recording: boolean) => void;
  className?: string;
}

export interface GlobalShortcutFieldProps extends ShortcutFieldBaseProps {
  mode: "global";
  value: GlobalShortcut | null;
  defaultValue?: GlobalShortcut | null;
  onChange: (next: GlobalShortcut | null) => boolean | void | Promise<boolean | void>;
}

export interface InAppShortcutFieldProps extends ShortcutFieldBaseProps {
  mode: "in-app";
  value: string | null;
  defaultValue?: string | null;
  onChange: (next: string | null) => boolean | void | Promise<boolean | void>;
}

export type ShortcutFieldProps = GlobalShortcutFieldProps | InAppShortcutFieldProps;

/**
 * Shared keyboard shortcut recorder (`1D` Split Well With Inset Trigger, `2C` Quiet
 * Plus-Joined Pills, `3A` inline `↺`/`×` controls).
 *
 * Uses Semantic Amber for the active `"Listening…"` pill so Red stays strictly for
 * refused shortcuts and Green for the brief drawn-check confirmation flash.
 */
export function ShortcutField(props: ShortcutFieldProps) {
  const {
    size = "md",
    label,
    "aria-label": ariaLabel,
    placeholder = "None",
    disabled = false,
    allowClear = true,
    allowReset = true,
    error = null,
    warning = null,
    onRecordingChange,
    className,
  } = props;

  const wellRef = useRef<HTMLDivElement | null>(null);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shakeCleanupRef = useRef<(() => void) | null>(null);

  const [recording, setRecording] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [heldMods, setHeldMods] = useState<string[]>([]);
  const [localError, setLocalError] = useState<ShortcutFeedback | null>(null);

  const recordingCallbackRef = useRef(onRecordingChange);
  useEffect(() => {
    recordingCallbackRef.current = onRecordingChange;
  }, [onRecordingChange]);

  const setRecordingState = (next: boolean) => {
    setRecording((prev) => {
      if (prev !== next) {
        recordingCallbackRef.current?.(next);
      }
      return next;
    });
    if (!next) setHeldMods([]);
  };

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) clearTimeout(confirmTimerRef.current);
      shakeCleanupRef.current?.();
      recordingCallbackRef.current?.(false);
    };
  }, []);

  const triggerShake = () => {
    shakeCleanupRef.current?.();
    shakeCleanupRef.current = triggerElementShake(wellRef.current);
  };

  const triggerConfirm = () => {
    if (confirmTimerRef.current !== null) clearTimeout(confirmTimerRef.current);
    setConfirmed(true);
    confirmTimerRef.current = setTimeout(() => {
      setConfirmed(false);
      confirmTimerRef.current = null;
    }, CONFIRM_FLASH_MS);
  };

  const displayedKeys: string[] =
    props.mode === "global"
      ? props.value
        ? formatGlobalShortcutKeys(props.value)
        : []
      : props.value
        ? formatInAppShortcutKeys(props.value)
        : [];

  const hasValue = displayedKeys.length > 0;

  const canReset =
    allowReset &&
    !disabled &&
    props.defaultValue !== undefined &&
    (props.mode === "global"
      ? !areGlobalShortcutsEqual(props.value, props.defaultValue)
      : normalizeInAppBinding(props.value) !== normalizeInAppBinding(props.defaultValue));

  const canClear = allowClear && !disabled && hasValue;

  const activeFeedback = error ?? localError ?? warning;

  const handleAssignResult = async (result: boolean | void | Promise<boolean | void>) => {
    setSaving(true);
    try {
      const outcome = await result;
      setSaving(false);
      setHeldMods([]);
      if (outcome === false) {
        triggerShake();
        return;
      }
      setLocalError(null);
      setRecordingState(false);
      triggerConfirm();
    } catch {
      setSaving(false);
      setHeldMods([]);
      setLocalError({
        tone: "error",
        message: DEFAULT_SHORTCUT_ERROR_MESSAGES.notSaved,
      });
      triggerShake();
    }
  };

  const startRecording = () => {
    if (disabled || saving) return;
    setLocalError(null);
    setConfirmed(false);
    setRecordingState(true);
    wellRef.current?.focus();
  };

  const handleWellClick = () => {
    if (disabled || saving) return;
    if (!recording) {
      startRecording();
    } else {
      wellRef.current?.focus();
    }
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled || saving) return;
    if (event.key === "Tab") {
      if (recording) setRecordingState(false);
      return;
    }
    if (!recording) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        startRecording();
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
      setLocalError(null);
      setRecordingState(false);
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

    if (props.mode === "global") {
      const captured = captureGlobalShortcut(evLike);
      if (captured === null) {
        setHeldMods(getHeldModifierLabels(evLike, true));
        return;
      }
      const check = validateGlobalShortcut(captured);
      if (!check.ok && check.error) {
        setHeldMods([]);
        setLocalError({
          tone: "error",
          message: DEFAULT_SHORTCUT_ERROR_MESSAGES[check.error],
        });
        triggerShake();
        return;
      }
      void handleAssignResult(props.onChange(captured));
    } else {
      const captured = captureInAppShortcut(evLike);
      if (captured === null) {
        setHeldMods(getHeldModifierLabels(evLike, true));
        return;
      }
      const check = validateInAppShortcut(captured);
      if (!check.ok && check.error) {
        setHeldMods([]);
        setLocalError({
          tone: "error",
          message: DEFAULT_SHORTCUT_ERROR_MESSAGES[check.error],
        });
        triggerShake();
        return;
      }
      void handleAssignResult(props.onChange(captured));
    }
  };

  const handleKeyUp = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!recording) return;
    setHeldMods(
      getHeldModifierLabels(
        {
          ctrlKey: event.ctrlKey,
          altKey: event.altKey,
          shiftKey: event.shiftKey,
          metaKey: event.metaKey,
        },
        true,
      ),
    );
  };

  const handleResetClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (disabled || saving || props.defaultValue === undefined) return;
    setLocalError(null);
    if (props.mode === "global") {
      void handleAssignResult(props.onChange(props.defaultValue));
    } else {
      void handleAssignResult(props.onChange(props.defaultValue));
    }
  };

  const handleClearClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (disabled || saving) return;
    setLocalError(null);
    setRecordingState(false);
    void handleAssignResult(props.onChange(null));
  };

  const fieldState =
    error || localError ? "error" : warning ? "warning" : confirmed ? "confirmed" : undefined;

  const accessibleName = ariaLabel ?? label ?? "Keyboard Shortcut";

  return (
    <div
      className={className ? `fui-shortcut-field ${className}` : "fui-shortcut-field"}
      data-size={size}
      data-disabled={disabled ? "true" : undefined}
    >
      <div
        ref={wellRef}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-label={accessibleName}
        aria-pressed={recording}
        aria-busy={saving || undefined}
        aria-disabled={disabled || undefined}
        data-recording={recording ? "true" : undefined}
        data-state={fieldState}
        className="fui-shortcut-well"
        onClick={handleWellClick}
        onBlur={() => {
          if (recording) setRecordingState(false);
        }}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
      >
        <div className="fui-shortcut-value">
          {recording ? (
            heldMods.length > 0 ? (
              <span className="fui-shortcut-keys" aria-live="polite">
                {heldMods.map((mod, idx) => (
                  <span key={`${mod}-${idx}`} className="fui-shortcut-key-group">
                    {idx > 0 && (
                      <span className="fui-shortcut-plus" aria-hidden="true">
                        +
                      </span>
                    )}
                    <kbd className="fui-shortcut-key">{mod}</kbd>
                  </span>
                ))}
                <span className="fui-shortcut-plus" aria-hidden="true">
                  +
                </span>
                <span className="fui-shortcut-placeholder">…</span>
              </span>
            ) : (
              <span className="fui-shortcut-placeholder">Press keys…</span>
            )
          ) : hasValue ? (
            <span className="fui-shortcut-keys">
              {displayedKeys.map((key, idx) => (
                <span key={`${key}-${idx}`} className="fui-shortcut-key-group">
                  {idx > 0 && (
                    <span className="fui-shortcut-plus" aria-hidden="true">
                      +
                    </span>
                  )}
                  <kbd className="fui-shortcut-key">{key}</kbd>
                </span>
              ))}
            </span>
          ) : (
            <span className="fui-shortcut-placeholder">{placeholder}</span>
          )}
        </div>

        <div className="fui-shortcut-actions">
          {canReset && (
            <button
              type="button"
              className="fui-shortcut-icon-btn"
              aria-label="Reset to Default"
              data-tooltip="Reset to Default"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleResetClick}
            >
              <SvgIcon svg={ICONS.undo} />
            </button>
          )}
          {canClear && (
            <button
              type="button"
              className="fui-shortcut-icon-btn"
              aria-label="Clear Shortcut"
              data-tooltip="Clear Shortcut"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleClearClick}
            >
              <SvgIcon svg={ICONS.close} />
            </button>
          )}
          <span
            className="fui-shortcut-trigger-pill"
            data-recording={recording ? "true" : undefined}
            data-confirmed={confirmed ? "true" : undefined}
            aria-hidden="true"
          >
            <span className="fui-icon-morph-layer fui-shortcut-record" data-shown={!recording && !confirmed}>
              Record
            </span>
            <span className="fui-icon-morph-layer fui-shortcut-listening" data-shown={recording}>
              Listening…
            </span>
            <span
              className="fui-icon-morph-layer fui-icon-morph-layer--ok"
              data-shown={confirmed}
              dangerouslySetInnerHTML={{ __html: DRAWN_CHECK_SVG }}
            />
          </span>
        </div>
      </div>

      {activeFeedback && (
        <StatusMessage
          tone={activeFeedback.tone}
          message={activeFeedback.message}
          detail={activeFeedback.detail}
          className="fui-shortcut-feedback"
        />
      )}
    </div>
  );
}
