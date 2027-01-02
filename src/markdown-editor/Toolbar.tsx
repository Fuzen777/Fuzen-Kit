import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode, type Ref, type RefObject } from "react";
import { TEXT_COLORS, type TextColor } from "../markdown/colors.js";
import { Button } from "../react/Button.js";
import type { ReactContextMenuEntry } from "../react/ContextMenu.js";
import { PopoverPanel } from "../react/PopoverPanel.js";
import { listCallouts } from "./CalloutMenu.js";
import { EDITOR_ICONS } from "./icons.js";
import type { Tool, ToolId } from "./tools.js";

const BUTTON_WIDTH = 28;
/** The two buttons with an arrow. */
const WIDE_WIDTH = 44;
const SEPARATOR_WIDTH = 9;

export interface ToolbarActions {
  applied: ReadonlySet<string>;
  /** In a table cell, only these work. */
  enabled: readonly ToolId[] | null;
  color: TextColor;
  run: (tool: ToolId, level?: number) => void;
  setColor: (color: TextColor | null) => void;
  highlight: () => void;
  /** Opens the menu of callouts under a button, or closes it. */
  toggleCallouts: (anchor: HTMLElement) => void;
  setCallout: (kind: string) => void;
  openMenu: (at: { x: number; y: number }, items: readonly ReactContextMenuEntry[]) => void;
  /** Back to the text. */
  leave: () => void;
  onPalette: (isOpen: boolean) => void;
}

const under = (event: MouseEvent<HTMLElement>) => {
  const box = event.currentTarget.getBoundingClientRect();
  return { x: box.left, y: box.bottom + 4 };
};

export function listHeadings({ applied, run }: Pick<ToolbarActions, "applied" | "run">): ReactContextMenuEntry[] {
  return [1, 2, 3, 4].map((level) => ({ id: `heading-${level}`, label: `Heading ${level}`, shortcut: `Ctrl+${level}`, checked: applied.has(`heading-${level}`), onSelect: () => run("heading", level) }));
}

function listColors({ setColor, highlight, applied }: ToolbarActions): ReactContextMenuEntry[] {
  return [
    ...TEXT_COLORS.map((color) => ({ id: color.id, label: color.name, icon: <span className="fui-mde-dot fui-text-color" data-color={color.id} />, onSelect: () => setColor(color) })),
    { type: "separator" },
    { id: "no-color", label: "No Color", disabled: !applied.has("color"), onSelect: () => setColor(null) },
    { id: "highlight", label: "Highlight", checked: applied.has("highlight"), onSelect: highlight },
  ];
}

/** The A colors with the last color at once, and its arrow opens the palette. */
function ColorButton({ actions }: { actions: ToolbarActions }) {
  const { applied, color, setColor, highlight, onPalette, enabled } = actions;
  const [isOpen, setIsOpen] = useState(false);
  const arrow = useRef<HTMLButtonElement>(null);
  const setOpen = (open: boolean) => {
    setIsOpen(open);
    onPalette(open);
  };
  const choose = (action: () => void) => {
    setOpen(false);
    action();
  };
  return (
    <span className="fui-mde-color">
      <Button variant="ghost" size="icon-sm" tabIndex={-1} tooltip={`Text Color: ${color.name}`} active={applied.has("color")} onClick={() => setColor(color)}>
        <span className="fui-mde-letter" aria-hidden="true">
          <b>A</b>
          <i className="fui-text-color" data-color={color.id} />
        </span>
      </Button>
      <Button ref={arrow} variant="ghost" size="icon-sm" tabIndex={-1} className="fui-mde-color-arrow" tooltip="Choose a Color" aria-expanded={isOpen} disabled={enabled !== null} onClick={() => setOpen(!isOpen)}>
        {EDITOR_ICONS.chevron}
      </Button>
      <PopoverPanel open={isOpen} onClose={() => setOpen(false)} anchorRef={arrow} label="Text Color" width="auto" className="fui-mde-palette">
        <div className="fui-mde-swatches">
          {TEXT_COLORS.map((option) => (
            <button key={option.id} type="button" aria-label={option.name} data-tooltip={option.name} aria-pressed={applied.has("color") && option.id === color.id} onClick={() => choose(() => setColor(option))}>
              <b className="fui-text-color" data-color={option.id}>A</b>
            </button>
          ))}
        </div>
        <div className="fui-mde-palette-actions">
          <Button variant="ghost" size="sm" disabled={!applied.has("color")} onClick={() => choose(() => setColor(null))}>No Color</Button>
          <Button variant="ghost" size="sm" active={applied.has("highlight")} onClick={() => choose(highlight)}>Highlight</Button>
        </div>
      </PopoverPanel>
    </span>
  );
}

interface ToolbarProps {
  tools: readonly Tool[];
  /** Tools that are always behind the … button. */
  more?: readonly Tool[];
  actions: ToolbarActions;
  /** The element whose width the buttons have to fit in. Without it, they all show. */
  widthOf?: RefObject<HTMLElement | null>;
  /** The app's own buttons, at the end. */
  end?: ReactNode;
  className: string;
  style?: CSSProperties;
  ref?: Ref<HTMLDivElement>;
}

export function Toolbar({ tools, more = [], actions, widthOf, end, className, style, ref }: ToolbarProps) {
  const [room, setRoom] = useState(Infinity);
  const endRef = useRef<HTMLSpanElement>(null);
  const hasEnd = end !== undefined;
  const { applied, enabled, run, openMenu } = actions;

  useLayoutEffect(() => {
    const element = widthOf?.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const measure = () => setRoom(element.clientWidth - 34 - (endRef.current ? endRef.current.offsetWidth + SEPARATOR_WIDTH : 0));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (endRef.current) observer.observe(endRef.current);
    return () => observer.disconnect();
  }, [widthOf, hasEnd]);

  const widthFor = (list: readonly Tool[]) =>
    list.reduce((width, { id }) => width + (id === "color" || id === "callout" ? WIDE_WIDTH : BUTTON_WIDTH), 0) + (new Set(list.map(({ group }) => group)).size - 1) * SEPARATOR_WIDTH;
  let count = tools.length;
  if (widthFor(tools) + (more.length > 0 ? BUTTON_WIDTH : 0) > room) while (count > 1 && widthFor(tools.slice(0, count)) + BUTTON_WIDTH > room) count -= 1;
  const shown = tools.slice(0, count);
  const rest = [...tools.slice(count), ...more];

  const listRest = (): ReactContextMenuEntry[] =>
    rest.map((tool) => ({
      id: tool.id,
      label: tool.label,
      icon: tool.icon ?? <span className="fui-mde-dot fui-text-color" data-color={actions.color.id} />,
      shortcut: tool.shortcut,
      checked: applied.has(tool.id) || undefined,
      disabled: enabled !== null && !enabled.includes(tool.id),
      ...(tool.id === "heading" ? { submenu: listHeadings(actions) } : tool.id === "color" ? { submenu: listColors(actions) } : tool.id === "callout" ? { submenu: listCallouts(actions.setCallout) } : { onSelect: () => run(tool.id) }),
    }));

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      actions.leave();
      return;
    }
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const next = { ArrowRight: (at + 1) % buttons.length, ArrowLeft: (at - 1 + buttons.length) % buttons.length, Home: 0, End: buttons.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    buttons[next].focus();
  };

  return (
    // The text keeps the keyboard and its selection while a button is pressed.
    <div ref={ref} role="toolbar" aria-label="Formatting" className={`fui-mde-bar ${className}`} style={style} onMouseDown={(event) => event.target instanceof Element && !event.target.closest("input, textarea") && event.preventDefault()} onKeyDown={onKeyDown}>
      {shown.map((tool, index) => (
        <span key={tool.id} className="fui-mde-tool">
          {index > 0 && shown[index - 1].group !== tool.group ? <i className="fui-mde-separator" aria-hidden="true" /> : null}
          {tool.id === "color" ? (
            <ColorButton actions={actions} />
          ) : tool.id === "callout" ? (
            <Button
              variant="ghost"
              size="icon-sm"
              tabIndex={-1}
              className="fui-mde-callout-button"
              tooltip={tool.label}
              aria-haspopup="dialog"
              active={applied.has(tool.id)}
              disabled={enabled !== null && !enabled.includes(tool.id)}
              onClick={(event) => actions.toggleCallouts(event.currentTarget)}
            >
              {tool.icon}
              {EDITOR_ICONS.chevron}
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon-sm"
              tabIndex={-1}
              tooltip={tool.label}
              data-tooltip-shortcut={tool.shortcut}
              active={applied.has(tool.id)}
              disabled={enabled !== null && !enabled.includes(tool.id)}
              onClick={(event) => (tool.id === "heading" ? openMenu(under(event), listHeadings(actions)) : run(tool.id))}
            >
              {tool.icon}
            </Button>
          )}
        </span>
      ))}
      {rest.length > 0 ? (
        <Button variant="ghost" size="icon-sm" tabIndex={-1} tooltip="More Formatting" onClick={(event) => openMenu(under(event), listRest())}>{EDITOR_ICONS.more}</Button>
      ) : null}
      {hasEnd ? (
        <span ref={endRef} className="fui-mde-tool">
          <i className="fui-mde-separator" aria-hidden="true" />
          {end}
        </span>
      ) : null}
    </div>
  );
}
