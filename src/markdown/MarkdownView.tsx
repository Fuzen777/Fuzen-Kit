import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type MouseEvent, type ReactNode } from "react";
import { drawDiagram, type LoadMermaid } from "./diagrams.js";
import { classifyLink, toExternalLink } from "./links.js";
import { renderMarkdown } from "./render.js";
import { toggleMarkdownTask } from "./tasks.js";

export interface MarkdownViewProps {
  value: string;
  /** Small text in the color around it, for notes inside cards and lists. */
  compact?: boolean;
  /** Shown when there is no text. */
  empty?: ReactNode;
  /** Lets checklist items be clicked. Receives the whole text, with that item changed. */
  onChange?: (next: string) => void;
  /** Finds mentions of the app's own items. Its first group is the item's ID. Keep it outside the component. */
  mentions?: RegExp;
  onOpenMention?: (id: string) => void;
  /** The mention under the pointer, for a hover card, then null once the pointer leaves it. */
  onHoverMention?: (mention: { id: string; element: HTMLElement } | null) => void;
  /** Opens a web or mail address. Without it, a new browser window does. */
  onOpenLink?: (href: string) => void;
  /** Goes to a heading of the same text, without its `#`. */
  onOpenAnchor?: (anchor: string) => void;
  /** Opens another file, by its path as written. Without it, such links are plain text. */
  onOpenPath?: (path: string) => void;
  /** Draws `mermaid` code blocks, such as `() => import("mermaid")`. Without it, they show their code. */
  loadMermaid?: LoadMermaid;
  /** Numbers the lines of code blocks that have more than one. Copied text leaves the numbers out. */
  lineNumbers?: boolean;
  /** Finds a picture given by its path, as an `http`, `https` or `data` address. Keep it outside the component. */
  resolveImage?: (path: string) => string | null;
  className?: string;
}

function findMention(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>("[data-mention]") : null;
}

export function isDarkTheme(element: Element): boolean {
  const scheme = getComputedStyle(element).colorScheme;
  if (scheme.includes("dark") !== scheme.includes("light")) return scheme.includes("dark");
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}

/** A wide diagram shrinks to its frame only so far, then scrolls. */
export function keepDiagramReadable(svg: SVGSVGElement | null) {
  const width = Number(svg?.getAttribute("viewBox")?.trim().split(/[\s,]+/)[2]);
  if (svg && width > 0) svg.style.minWidth = `${Math.round(Math.max(Math.min(width, 560), width * 0.6))}px`;
}

/** Follows the app's theme, which it sets on the page's root. */
function useIsDark(isNeeded: boolean): boolean {
  const [isDark, setIsDark] = useState(false);
  useLayoutEffect(() => {
    if (!isNeeded) return;
    const root = document.documentElement;
    const read = () => setIsDark(isDarkTheme(root));
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { attributes: true });
    const system = window.matchMedia?.("(prefers-color-scheme: dark)");
    system?.addEventListener("change", read);
    return () => {
      observer.disconnect();
      system?.removeEventListener("change", read);
    };
  }, [isNeeded]);
  return isDark;
}

/** Finished Markdown: text, callouts, checklists, tables, code, colors and diagrams. */
export function MarkdownView({
  value,
  compact = false,
  empty = null,
  onChange,
  mentions,
  onOpenMention,
  onHoverMention,
  onOpenLink,
  onOpenAnchor,
  onOpenPath,
  loadMermaid,
  lineNumbers,
  resolveImage,
  className,
}: MarkdownViewProps) {
  const root = useRef<HTMLDivElement>(null);
  const hovered = useRef<HTMLElement | null>(null);
  /** What a click on a checklist item would lose, because the text is drawn again. */
  const kept = useRef<{ task: string; isOpen: boolean[] } | null>(null);
  const loadMermaidNow = useRef(loadMermaid);

  const canToggleTasks = onChange !== undefined;
  const canOpenPaths = onOpenPath !== undefined;
  const hasDiagrams = loadMermaid !== undefined;
  const html = useMemo(
    () => renderMarkdown(value, { mentions, canToggleTasks, canOpenPaths, hasDiagrams, lineNumbers, resolveImage }),
    [value, mentions, canToggleTasks, canOpenPaths, hasDiagrams, lineNumbers, resolveImage],
  );
  const content = useMemo(() => ({ __html: html }), [html]);
  const isDark = useIsDark(hasDiagrams && html.includes("data-diagram"));

  useEffect(() => {
    loadMermaidNow.current = loadMermaid;
  });

  useLayoutEffect(() => {
    const before = kept.current;
    kept.current = null;
    if (!before || !root.current) return;
    const folds = [...root.current.querySelectorAll("details")];
    if (folds.length === before.isOpen.length) folds.forEach((fold, index) => { fold.open = before.isOpen[index]; });
    root.current.querySelector<HTMLInputElement>(`[data-task="${before.task}"]`)?.focus({ preventScroll: true });
  }, [html]);

  useEffect(() => {
    let isCurrent = true;
    for (const host of root.current?.querySelectorAll<HTMLElement>("[data-diagram]") ?? []) {
      const source = decodeURIComponent(host.dataset.diagram ?? "");
      if (!source.trim() || !loadMermaidNow.current) continue;
      void drawDiagram(loadMermaidNow.current, source, isDark).then((result) => {
        if (!isCurrent || !host.isConnected) return;
        if ("svg" in result) {
          host.innerHTML = result.svg;
          keepDiagramReadable(host.querySelector("svg"));
          return;
        }
        host.querySelector(".fui-diagram-problem")?.remove();
        const message = document.createElement("p");
        message.className = "fui-diagram-problem";
        message.textContent = `This diagram can't be drawn: ${result.problem}`;
        host.prepend(message);
      });
    }
    return () => {
      isCurrent = false;
    };
  }, [html, isDark]);

  if (!html) return <>{empty}</>;

  const handleClick = (event: MouseEvent) => {
    const mention = findMention(event.target);
    if (mention) {
      if (!onOpenMention) return;
      event.preventDefault();
      event.stopPropagation();
      hovered.current = null;
      onHoverMention?.(null);
      onOpenMention(mention.dataset.mention ?? "");
      return;
    }
    const href = event.target instanceof Element ? event.target.closest("a[href]")?.getAttribute("href") : null;
    if (!href || event.button > 1) return;
    // The app's own window must never leave for the page a link leads to.
    event.preventDefault();
    event.stopPropagation();
    const kind = classifyLink(href);
    if (kind === "anchor") onOpenAnchor?.(decodeURIComponent(href.slice(1)));
    else if (kind === "path") onOpenPath?.(href);
    else if (kind === "external") {
      const address = toExternalLink(href) ?? href;
      if (onOpenLink) onOpenLink(address);
      else window.open(address, "_blank", "noopener,noreferrer");
    }
  };

  const hoverMention = (target: EventTarget | null) => {
    const mention = findMention(target);
    if (mention === hovered.current) return;
    hovered.current = mention;
    onHoverMention?.(mention ? { id: mention.dataset.mention ?? "", element: mention } : null);
  };

  const handleChange = (event: ChangeEvent<HTMLElement>) => {
    const box = event.target;
    if (!onChange || !(box instanceof HTMLInputElement) || box.dataset.task === undefined) return;
    event.stopPropagation();
    // The text decides what is checked, so the box waits for it.
    box.checked = !box.checked;
    const folds = root.current?.querySelectorAll("details") ?? [];
    kept.current = { task: box.dataset.task, isOpen: [...folds].map((fold) => fold.open) };
    onChange(toggleMarkdownTask(value, Number(box.dataset.task)));
  };

  return (
    <div
      ref={root}
      className={className ? `fui-markdown ${className}` : "fui-markdown"}
      data-compact={compact || undefined}
      onClick={handleClick}
      onAuxClick={handleClick}
      onMouseOver={onHoverMention && ((event) => hoverMention(event.target))}
      onMouseOut={onHoverMention && ((event) => hoverMention(event.relatedTarget))}
      onChange={handleChange}
      dangerouslySetInnerHTML={content}
    />
  );
}
