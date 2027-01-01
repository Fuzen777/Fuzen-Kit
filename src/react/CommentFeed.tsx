import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { COMMENT_ICONS, COMMENT_STATES, EFFORT_BARS, describeEffort, type CommentFeedOrder, type CommentState } from "../core/commentFeed.js";
import { ICONS } from "../core/icons.js";
import { Badge } from "./Badge.js";
import { Button } from "./Button.js";
import { SectionHeading } from "./CollapsibleSection.js";
import { SvgIcon } from "./ReleaseBody.js";

const EFFORT_BAR_STEP_PX = 2;

export interface CommentFeedAnswer {
  id: string;
  author: string;
  /** Written by an agent rather than a person. */
  agent?: boolean;
  /** The agent's reasoning effort, such as `high`. Left out when it wasn't recorded. */
  effort?: string | null;
  /** When it was written, already formatted. */
  time: ReactNode;
  timeTooltip?: string;
  /** The text, rendered by the app. */
  body: ReactNode;
  /** What goes between the name and the text, such as badges. */
  tags?: ReactNode;
}

export interface CommentFeedEntry extends CommentFeedAnswer {
  /** Left out for a plain comment. */
  state?: CommentState;
  /** One line of plain text, shown once the entry is folded. */
  excerpt?: string;
  /** Written in time order. Leave out to give each answer an entry of its own instead. */
  answers?: readonly CommentFeedAnswer[];
  /** Buttons at the bottom of the card, such as Reply. */
  actions?: ReactNode;
}

export interface CommentFeedProps {
  /** In time order, whatever `order` is. Render the feed once they are loaded, since later ones unfold as new. */
  entries: readonly CommentFeedEntry[];
  title?: ReactNode;
  /** `newest` (default) puts the last entry and the writing box at the top. */
  order?: CommentFeedOrder;
  /** The app's writing box. */
  composer?: ReactNode;
  /** Entries in the `done` state that have an `excerpt` fold to one line (default `true`). */
  foldDone?: boolean;
  /** Fills its parent, and only the entries scroll. Otherwise the feed is as tall as its entries. */
  scrolls?: boolean;
  emptyText?: string;
  className?: string;
}

function Effort({ effort }: { effort: string | null | undefined }) {
  const shown = describeEffort(effort);
  if (!shown) return null;
  const description = `Reasoning Effort: ${shown.label}`;
  const filled = shown.bars;
  return (
    <span className="fui-feed-effort" role="img" aria-label={description} data-tooltip={description}>
      {filled === null ? null : (
        <span className="fui-feed-effort-bars">
          {Array.from({ length: EFFORT_BARS }, (_, index) => (
            <i key={index} data-on={index < filled} style={{ height: (index + 2) * EFFORT_BAR_STEP_PX }} />
          ))}
        </span>
      )}
      <span className="fui-truncate">{shown.label}</span>
    </span>
  );
}

function StateBadge({ state }: { state: CommentState }) {
  const { label, tone, icon } = COMMENT_STATES[state];
  return <Badge tone={tone} icon={<SvgIcon svg={icon} />}>{label}</Badge>;
}

function EntryText({ entry, state, answer = false }: { entry: CommentFeedAnswer; state?: CommentState; answer?: boolean }) {
  return (
    <article className={answer ? "fui-feed-entry fui-feed-answer" : "fui-feed-entry"}>
      <header className="fui-feed-head">
        <span className="fui-feed-who" data-agent={entry.agent ? "true" : undefined}>
          <span className="fui-feed-avatar" aria-hidden="true">
            <SvgIcon svg={entry.agent ? COMMENT_ICONS.bot : COMMENT_ICONS.user} />
          </span>
          <span className="fui-feed-author fui-truncate">{entry.author}</span>
          {entry.agent ? <Effort effort={entry.effort} /> : null}
        </span>
        {state ? <StateBadge state={state} /> : null}
        <span className="fui-feed-time" data-tooltip={entry.timeTooltip}>{entry.time}</span>
      </header>
      {entry.tags ? <div className="fui-feed-tags">{entry.tags}</div> : null}
      <div className="fui-feed-body">{entry.body}</div>
    </article>
  );
}

function EntryCard({ entry, isNew, foldDone }: { entry: CommentFeedEntry; isNew: (id: string) => boolean; foldDone: boolean }) {
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const toggledRef = useRef(false);
  const canFold = foldDone && entry.state === "done" && Boolean(entry.excerpt);
  const folded = canFold && !open;

  // The button that was pressed is replaced, so the keyboard moves to the one that undoes it.
  useLayoutEffect(() => {
    if (!toggledRef.current) return;
    toggledRef.current = false;
    toggleRef.current?.focus({ preventScroll: true });
  }, [open]);
  const toggle = () => {
    toggledRef.current = true;
    setOpen(!open);
  };

  if (folded) {
    return (
      <button ref={toggleRef} type="button" className="fui-feed-folded" aria-expanded={false} onClick={toggle}>
        <span className="fui-feed-folded-arrow" aria-hidden="true"><SvgIcon svg={ICONS.chevronRight} /></span>
        <span className="fui-feed-folded-text fui-truncate">{entry.excerpt}</span>
        <StateBadge state="done" />
      </button>
    );
  }
  return (
    <div className="fui-feed-arrival" data-new={isNew(entry.id) || canFold ? "true" : undefined}>
      <div className="fui-feed-card" data-state={entry.state}>
        <EntryText entry={entry} state={entry.state} />
        {entry.answers?.map((answer) => (
          <div key={answer.id} className="fui-feed-arrival" data-new={isNew(answer.id) ? "true" : undefined}>
            <EntryText entry={answer} answer />
          </div>
        ))}
        {canFold || entry.actions ? (
          <div className="fui-feed-actions">
            {canFold ? <Button ref={toggleRef} variant="ghost" size="sm" aria-expanded onClick={toggle}>Fold</Button> : null}
            {entry.actions}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Comments or notes as cards, with the answers to each one under it. The app keeps the entries, renders their text and
 * brings the writing box.
 */
export function CommentFeed({
  entries,
  title = "Comments",
  order = "newest",
  composer,
  foldDone = true,
  scrolls = false,
  emptyText = "Nothing here yet.",
  className,
}: CommentFeedProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const [firstIds] = useState(() => new Set(entries.flatMap((entry) => [entry.id, ...(entry.answers ?? []).map((answer) => answer.id)])));
  const isNew = (id: string) => !firstIds.has(id);
  const newestFirst = order === "newest";
  const newest = entries.at(-1);
  const newestId = newest?.id;
  const newestByAgent = Boolean(newest?.agent);

  // Shows what the person just wrote. An agent's entry never moves what is being read.
  const shownIdRef = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const isFirst = shownIdRef.current === undefined;
    if (shownIdRef.current === newestId) return;
    shownIdRef.current = newestId;
    const list = listRef.current;
    if (!scrolls || !list || (newestByAgent && !isFirst)) return;
    list.scrollTop = newestFirst ? 0 : list.scrollHeight;
  }, [newestByAgent, newestFirst, newestId, scrolls]);

  const shown = newestFirst ? [...entries].reverse() : entries;
  return (
    <section
      className={className ? `fui-feed ${className}` : "fui-feed"}
      data-scrolls={scrolls ? "true" : undefined}
      aria-label={typeof title === "string" ? title : undefined}
    >
      <SectionHeading title={title} count={entries.length} />
      {newestFirst ? composer : null}
      <div ref={listRef} className="fui-feed-list fui-scroll">
        {shown.map((entry) => <EntryCard key={entry.id} entry={entry} isNew={isNew} foldDone={foldDone} />)}
        {entries.length === 0 ? <p className="fui-feed-empty">{emptyText}</p> : null}
      </div>
      {newestFirst ? null : composer}
    </section>
  );
}
