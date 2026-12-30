import { useState, type ReactNode } from "react";
import { resolveCalloutKind } from "../core/callout.js";
import { ICONS } from "../core/icons.js";
import { SvgIcon } from "./ReleaseBody.js";

export interface CalloutProps {
  /** Obsidian or GitHub callout name, such as `tip` or `warning`. */
  kind: string;
  /** Falls back to the kind's own title. */
  title?: ReactNode;
  /** Lets it fold. */
  foldable?: boolean;
  defaultFolded?: boolean;
  className?: string;
  children?: ReactNode;
}

/** The callout of rendered Markdown, for a page that writes one itself. Renderers use `renderCalloutHtml`. */
export function Callout({ kind, title, foldable = false, defaultFolded = false, className, children }: CalloutProps) {
  const [open, setOpen] = useState(!defaultFolded);
  const { tone, title: kindTitle, icon } = resolveCalloutKind(kind);
  const names = className ? `fui-callout ${className}` : "fui-callout";
  const label = (
    <>
      <span className="fui-callout-icon"><SvgIcon svg={icon} /></span>
      <span className="fui-callout-label">{title ?? kindTitle}</span>
    </>
  );
  if (foldable) {
    return (
      <details className={names} data-tone={tone} open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className="fui-callout-title">
          {label}
          <span className="fui-callout-chevron"><SvgIcon svg={ICONS.chevronRight} /></span>
        </summary>
        <div className="fui-callout-body">{children}</div>
      </details>
    );
  }
  return (
    <div className={names} data-tone={tone} data-inline={children ? undefined : "true"}>
      <div className="fui-callout-title">{label}</div>
      {children ? <div className="fui-callout-body">{children}</div> : null}
    </div>
  );
}
