import type { HTMLAttributes, MouseEventHandler, ReactNode, Ref } from "react";
import { ICONS } from "../core/icons.js";

export type ListDensity = "comfortable" | "compact";

export interface ListProps extends HTMLAttributes<HTMLDivElement> {
  /** Row density override (`"comfortable"` default: 11 px / 14 px; `"compact"`: 6 px / 13 px). */
  density?: ListDensity;
  /** Explicitly dims selected rows (75% Control fill + muted rail) when the list is unfocused. */
  inactive?: boolean;
  children?: ReactNode;
}

/**
 * Container for `.fui-list-row` items supporting inheritable `[data-fui-density]`
 * and explicit `[data-fui-list-inactive="true"]` focus dimming.
 */
export function List({
  density,
  inactive = false,
  role = "listbox",
  className,
  children,
  ...rest
}: ListProps) {
  return (
    <div
      {...rest}
      role={role}
      data-fui-density={density}
      data-fui-list-inactive={inactive ? "true" : undefined}
      className={className ? `fui-list ${className}` : "fui-list"}
    >
      {children}
    </div>
  );
}

export interface ListRowProps extends Omit<HTMLAttributes<HTMLDivElement>, "title" | "onClick"> {
  leading?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  selected?: boolean;
  /** Renders hover/focus affordances when true (default `Boolean(onClick || selected)`). */
  interactive?: boolean;
  /** The whole row can be dragged: a grip takes the rail's place while it is pointed at, focused or dragged. */
  reorderable?: boolean;
  /** Lifts the row while it is being dragged. */
  dragging?: boolean;
  ref?: Ref<HTMLDivElement>;
  onClick?: MouseEventHandler<HTMLDivElement>;
}

/**
 * Stock `DESIGN.md` list row with `Option E` selected styling (10% Signature wash,
 * 16% hover, inset `2.5 px` Signature pill rail) and Comfortable / Compact density tokens.
 */
export function ListRow({
  leading,
  title,
  subtitle,
  meta,
  actions,
  selected = false,
  interactive,
  reorderable = false,
  dragging = false,
  role = "option",
  tabIndex,
  className,
  onClick,
  ...rest
}: ListRowProps) {
  const isInteractive = interactive ?? Boolean(onClick);
  const resolvedTabIndex = tabIndex ?? (isInteractive ? 0 : undefined);

  return (
    <div
      {...rest}
      role={role}
      tabIndex={resolvedTabIndex}
      aria-selected={selected ? true : role === "option" ? false : undefined}
      data-selected={selected ? "true" : undefined}
      data-interactive={isInteractive ? "true" : undefined}
      data-reorderable={reorderable ? "true" : undefined}
      data-dragging={dragging ? "true" : undefined}
      className={className ? `fui-list-row ${className}` : "fui-list-row"}
      onClick={onClick}
      onKeyDown={(event) => {
        rest.onKeyDown?.(event);
        if (event.defaultPrevented || !onClick) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.currentTarget.click();
        }
      }}
    >
      {reorderable && (
        <span
          className="fui-list-row-grip"
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: ICONS.grip }}
        />
      )}
      {leading !== undefined && leading !== null && (
        <span className="fui-list-row-leading">{leading}</span>
      )}
      <div className="fui-list-row-main">
        <div className="fui-list-row-title fui-truncate">{title}</div>
        {subtitle !== undefined && subtitle !== null && (
          <div className="fui-list-row-sub fui-truncate">{subtitle}</div>
        )}
      </div>
      {meta !== undefined && meta !== null && (
        <div className="fui-list-row-meta">{meta}</div>
      )}
      {actions !== undefined && actions !== null && (
        <div className="fui-list-row-actions">{actions}</div>
      )}
    </div>
  );
}
