import type { CSSProperties, HTMLAttributes, ReactNode, Ref } from "react";
import type { BadgeShape, BadgeTone } from "../core/badge.js";

export interface BadgeProps extends Omit<HTMLAttributes<HTMLSpanElement>, "title" | "color"> {
  /** A shared meaning (default `neutral`). Ignored when `color` is set. */
  tone?: BadgeTone;
  /** The app's own color for this status, type or label: any CSS color, `light-dark()` included. */
  color?: string;
  icon?: ReactNode;
  /** `square` (default) when several badges sit together, `round` when only one is expected. */
  shape?: BadgeShape;
  tooltip?: string;
  ref?: Ref<HTMLSpanElement>;
  children?: ReactNode;
}

/** Shared badge for statuses, types and labels: colored text on a soft tint, without a border. */
export function Badge({ tone = "neutral", color, icon, shape = "square", tooltip, className, style, children, ...rest }: BadgeProps) {
  return (
    <span
      {...rest}
      className={className ? `fui-badge ${className}` : "fui-badge"}
      data-tone={color ? undefined : tone}
      data-shape={shape}
      data-tooltip={tooltip || undefined}
      style={color ? ({ ...style, "--fui-badge-color": color } as CSSProperties) : style}
    >
      {icon ? <span className="fui-badge-icon" aria-hidden="true">{icon}</span> : null}
      {children !== undefined && children !== null ? <span className="fui-badge-label fui-truncate">{children}</span> : null}
    </span>
  );
}
