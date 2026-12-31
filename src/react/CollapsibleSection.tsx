import { useId, useState, type HTMLAttributes, type ReactNode, type Ref } from "react";
import { ICONS } from "../core/icons.js";
import { SvgIcon } from "./ReleaseBody.js";

/** `line` for a list that should feel airy, `bar` when headings must be easy to spot among many short rows. */
export type SectionLook = "line" | "bar";

export interface SectionHeadingProps {
  title: ReactNode;
  count?: ReactNode;
  icon?: ReactNode;
  /** Quiet controls at the end of the heading. */
  actions?: ReactNode;
  level?: 2 | 3 | 4;
  id?: string;
  className?: string;
}

/** A heading with its count, then a line running to the edge, for the parts of a long page or drawer. */
export function SectionHeading({ title, count, icon, actions, level = 3, id, className }: SectionHeadingProps) {
  const Heading = `h${level}` as const;
  return (
    <div className={className ? `fui-section-heading ${className}` : "fui-section-heading"}>
      <Heading id={id} className="fui-section-title">
        {icon}
        <span className="fui-section-label fui-truncate">{title}</span>
      </Heading>
      <SectionCount count={count} />
      <span className="fui-section-line" aria-hidden="true" />
      {actions ? <span className="fui-section-actions">{actions}</span> : null}
    </div>
  );
}

function SectionCount({ count }: { count: ReactNode }) {
  return count === undefined || count === null ? null : <span className="fui-section-count">{count}</span>;
}

export interface CollapsibleSectionProps {
  title: ReactNode;
  count?: ReactNode;
  icon?: ReactNode;
  /** Quiet controls at the end of the heading, outside the button that folds it. */
  actions?: ReactNode;
  look?: SectionLook;
  /** Controlled state. Leave out to let the section keep its own, starting from `defaultOpen`. */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** For the heading's row, such as what a drag-and-drop library needs to move the section by it. */
  headProps?: HTMLAttributes<HTMLDivElement> & { ref?: Ref<HTMLDivElement> };
  toggleTooltip?: string;
  className?: string;
  children?: ReactNode;
}

/** A heading that folds what is under it, with its arrow on the left. The content stays mounted while folded. */
export function CollapsibleSection({
  title,
  count,
  icon,
  actions,
  look = "line",
  open,
  defaultOpen = true,
  onOpenChange,
  headProps,
  toggleTooltip,
  className,
  children,
}: CollapsibleSectionProps) {
  const [ownOpen, setOwnOpen] = useState(defaultOpen);
  const bodyId = useId();
  const isOpen = open ?? ownOpen;
  const toggle = () => {
    if (open === undefined) setOwnOpen(!isOpen);
    onOpenChange?.(!isOpen);
  };
  return (
    <section className={className ? `fui-section ${className}` : "fui-section"} data-look={look} data-open={isOpen}>
      <div {...headProps} className={headProps?.className ? `fui-section-head ${headProps.className}` : "fui-section-head"}>
        <button type="button" className="fui-section-toggle" data-tooltip={toggleTooltip} aria-expanded={isOpen} aria-controls={bodyId} onClick={toggle}>
          <span className="fui-section-arrow" aria-hidden="true">
            <SvgIcon svg={ICONS.chevronRight} />
          </span>
          {icon}
          <span className="fui-section-label fui-truncate">{title}</span>
          <SectionCount count={count} />
          <span className="fui-section-line" aria-hidden="true" />
        </button>
        {actions ? <span className="fui-section-actions">{actions}</span> : null}
      </div>
      <div id={bodyId} className="fui-section-fold" inert={!isOpen}>
        <div className="fui-section-body">{children}</div>
      </div>
    </section>
  );
}
