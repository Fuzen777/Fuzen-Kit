import type { MouseEvent, ReactNode } from "react";
import { resolveNavItemLayout, type NavItemLayout } from "../core/primitives.js";
import { SvgIcon } from "./ReleaseBody.js";

export interface NavItemProps {
  label: string;
  /** Icon element or inline SVG string. Active items automatically receive a bold `2.15 px` outline stroke. */
  icon?: ReactNode;
  active?: boolean;
  layout?: NavItemLayout;
  /** Shorthand collapsing a `"sidebar"` item into an icon-only `"rail"` item with automatic tooltip and `aria-label`. */
  collapsed?: boolean;
  badge?: ReactNode;
  /** Renders an `<a>` element when provided; otherwise renders a `<button type="button">`. */
  href?: string;
  target?: string;
  rel?: string;
  disabled?: boolean;
  tooltip?: string;
  ariaLabel?: string;
  className?: string;
  onClick?: (event: MouseEvent<HTMLButtonElement | HTMLAnchorElement>) => void;
}

function renderIcon(icon: ReactNode) {
  if (typeof icon === "string") {
    return <SvgIcon svg={icon} className="fui-nav-item-icon" />;
  }
  if (!icon) return null;
  return (
    <span className="fui-nav-item-icon" aria-hidden="true">
      {icon}
    </span>
  );
}

/**
 * Shared `DESIGN.md` `3E` navigation item primitive (`18%` borderless Signature Wash, Signature Text,
 * bold `2.15 px` outline glyph, `aria-current="page"`) across `sidebar`, `rail`, `topbar`, and `bottom-tab`.
 */
export function NavItem({
  label,
  icon,
  active = false,
  layout = "sidebar",
  collapsed = false,
  badge,
  href,
  target,
  rel,
  disabled = false,
  tooltip,
  ariaLabel,
  className,
  onClick,
}: NavItemProps) {
  const effectiveLayout = resolveNavItemLayout(layout, collapsed);
  const isRail = effectiveLayout === "rail";
  const resolvedTooltip = tooltip ?? (isRail ? label : undefined);
  const resolvedAriaLabel = ariaLabel ?? (isRail ? label : undefined);
  const classes = className ? `fui-nav-item ${className}` : "fui-nav-item";

  const content = (
    <>
      {renderIcon(icon)}
      {!isRail && <span className="fui-nav-item-label fui-truncate">{label}</span>}
      {badge !== undefined && badge !== null && badge !== "" && (
        <span className="fui-nav-item-badge">{badge}</span>
      )}
    </>
  );

  if (href !== undefined) {
    return (
      <a
        href={disabled ? undefined : href}
        target={target}
        rel={rel}
        className={classes}
        data-layout={effectiveLayout}
        data-disabled={disabled ? "true" : undefined}
        aria-current={active ? "page" : undefined}
        aria-disabled={disabled ? "true" : undefined}
        aria-label={resolvedAriaLabel}
        data-tooltip={resolvedTooltip}
        tabIndex={disabled ? -1 : undefined}
        onClick={(event) => {
          if (disabled) {
            event.preventDefault();
            return;
          }
          onClick?.(event);
        }}
      >
        {content}
      </a>
    );
  }

  return (
    <button
      type="button"
      className={classes}
      data-layout={effectiveLayout}
      disabled={disabled}
      aria-current={active ? "page" : undefined}
      aria-label={resolvedAriaLabel}
      data-tooltip={resolvedTooltip}
      onClick={(event) => {
        if (!disabled) onClick?.(event);
      }}
    >
      {content}
    </button>
  );
}
