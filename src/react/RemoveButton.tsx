import type { ButtonHTMLAttributes } from "react";
import { ICONS } from "../core/icons.js";
import { SvgIcon } from "./ReleaseBody.js";

export interface RemoveButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title" | "children" | "type"> {
  /** Where it goes, such as `fui-input-clear`. */
  className: string;
  /** `aria-label`, and the tooltip unless there's a longer one. */
  label: string;
  tooltip?: string;
}

/**
 * The shared ×, which removes or clears its item. It shows while the closest element with the class
 * `fui-remove-host` is pointed at or reached with the keyboard, and always on touch screens.
 */
export function RemoveButton({ className, label, tooltip = label, ...rest }: RemoveButtonProps) {
  return (
    <button {...rest} type="button" className={`fui-remove ${className}`} aria-label={label} data-tooltip={tooltip}>
      <SvgIcon svg={ICONS.close} />
    </button>
  );
}
