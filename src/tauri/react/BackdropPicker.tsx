import { useEffect, useId, useState, useSyncExternalStore } from "react";
import {
  backdropOptions,
  clampBackdropStrength,
  isTransparencyReduced,
  watchTransparencyReduced,
  type Backdrop,
  type BackdropChoice,
  type BackdropSupport,
} from "../../core/backdrop.js";
import type { ControlSize } from "../../core/primitives.js";
import { SegmentedControl } from "../../react/SegmentedControl.js";
import { getBackdropSupport } from "../backdropHost.js";

export interface BackdropPickerProps {
  /** The effect picked, as the app saved it. */
  backdrop: Backdrop;
  /** Transparency Strength, 0 to 100, as the app saved it. */
  strength: number;
  /** Saves the choice. The app then calls `setBackdrop`, as it does at startup. */
  onChange: (next: BackdropChoice) => void;
  /** What Windows supports, when the app already knows. Asked from the plugin otherwise. */
  support?: BackdropSupport;
  size?: ControlSize;
  ariaLabel?: string;
  strengthLabel?: string;
}

/** Off, Mica, Mica Alt or Acrylic, with the Transparency Strength slider under it while an effect is on. */
export function BackdropPicker({
  backdrop,
  strength,
  onChange,
  support,
  size,
  ariaLabel = "Window Transparency",
  strengthLabel = "Transparency Strength",
}: BackdropPickerProps) {
  const sliderId = useId();
  const [detected, setDetected] = useState<BackdropSupport | null>(null);
  const reduced = useSyncExternalStore(watchTransparencyReduced, isTransparencyReduced, () => false);
  useEffect(() => {
    if (support) return;
    let active = true;
    void getBackdropSupport().then((next) => {
      if (active) setDetected(next);
    });
    return () => {
      active = false;
    };
  }, [support]);

  const supported = support ?? detected;
  // Windows shows Mica where it has no Mica Alt.
  const shown = backdrop === "micaAlt" && supported?.mica && !supported.micaAlt ? "mica" : backdrop;
  const value = clampBackdropStrength(strength);
  return (
    <div className="fui-backdrop-picker">
      <SegmentedControl
        ariaLabel={ariaLabel}
        size={size}
        options={backdropOptions(supported)}
        value={shown}
        onChange={(next) => onChange({ backdrop: next, strength: value })}
      />
      {backdrop !== "solid" && !reduced && (
        <div className="fui-backdrop-strength">
          <label htmlFor={sliderId}>{strengthLabel}</label>
          <input
            id={sliderId}
            className="fui-slider"
            type="range"
            min={0}
            max={100}
            step={5}
            value={value}
            style={{ backgroundSize: `${value}% 100%` }}
            aria-valuetext={`${value}%`}
            onChange={(event) => onChange({ backdrop, strength: event.currentTarget.valueAsNumber })}
          />
          <output htmlFor={sliderId}>{value}%</output>
        </div>
      )}
      {backdrop !== "solid" && reduced && (
        <p className="fui-backdrop-note">Transparency Effects are off in Windows&apos; Settings, so the window stays solid.</p>
      )}
    </div>
  );
}
