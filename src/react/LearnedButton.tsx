import { useState, type ReactNode } from "react";
import { isLearnedLabelShown, LEARNED_LABEL_USES } from "../core/learnedLabel.js";
import { Button, type ButtonProps } from "./Button.js";

export interface LearnedButtonProps extends Omit<ButtonProps, "children" | "icon" | "trailingIcon" | "aria-label"> {
  icon: ReactNode;
  label: string;
  /** Clicks counted so far, which the app keeps per action. */
  uses: number;
  /** A click to count. No longer called once the button is learned. */
  onUse?: () => void;
  /** The app's setting to always show labels. */
  alwaysShowLabel?: boolean;
  /** Stays visible beside the icon, such as a count. */
  badge?: ReactNode;
}

/**
 * A button that shows its label until it has been clicked three times, then only its icon. The label comes back while
 * it is pointed at or focused. For toolbars and rows, never for the main action of a view or a dialog.
 */
export function LearnedButton({
  icon,
  label,
  uses,
  onUse,
  alwaysShowLabel,
  badge,
  tooltip,
  className,
  onClick,
  onPointerEnter,
  onPointerLeave,
  onFocus,
  onBlur,
  ...rest
}: LearnedButtonProps) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const isShown = isLearnedLabelShown({ uses, alwaysShowLabel, hoveredOrFocused: hovered || focused });
  return (
    <Button
      {...rest}
      aria-label={label}
      tooltip={tooltip && tooltip !== label ? tooltip : undefined}
      className={className ? `fui-learned-btn ${className}` : "fui-learned-btn"}
      data-label-shown={isShown}
      onClick={(event) => {
        if (uses < LEARNED_LABEL_USES) onUse?.();
        onClick?.(event);
      }}
      onPointerEnter={(event) => {
        setHovered(true);
        onPointerEnter?.(event);
      }}
      onPointerLeave={(event) => {
        setHovered(false);
        onPointerLeave?.(event);
      }}
      onFocus={(event) => {
        // A click focuses too, and would keep the label out until the focus moves on.
        setFocused(event.currentTarget.matches(":focus-visible"));
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
    >
      {icon}
      <span className="fui-learned-label" aria-hidden="true">
        <span className="fui-truncate">{label}</span>
      </span>
      {badge}
    </Button>
  );
}
