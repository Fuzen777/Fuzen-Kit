import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { computePopoverPosition } from "../core/color.js";
import {
  createIconSectionScroller,
  DEFAULT_ICON_PICKER_LABELS,
  filterIconOptions,
  getIconCellTooltip,
  getIconSections,
  moveInIconCategories,
  revealIconCategory,
  type IconSectionScroller,
  type IconPickerLabels,
  type IconPickerOption,
} from "../core/iconPicker.js";
import { ICONS } from "../core/icons.js";
import { isReducedMotionActive, OVERLAY_EXIT_MS } from "../core/primitives.js";
import { attachTooltipHost } from "../core/tooltip.js";
import { useMotionSpeed } from "./motionSpeed.js";
import { SvgIcon } from "./ReleaseBody.js";
import { useAnimatedPresence } from "./useAnimatedPresence.js";

export interface IconPickerPopoverProps {
  anchor: HTMLElement;
  /** Optional controlled open flag enabling the `110 ms` non-bouncing exit animation (defaults to `true`). */
  open?: boolean;
  options: readonly IconPickerOption[];
  value: string | null | undefined;
  onSelect: (id: string) => void;
  onClose: () => void;
  /** Optional custom icon renderer (e.g. Lucide React component). Falls back to `option.svg`. */
  renderIcon?: (option: IconPickerOption, selected: boolean) => ReactNode;
  /** Icon of a category, in the bar and in its heading. Its first icon unless given. */
  renderGroupIcon?: (group: string) => ReactNode;
  /** Ids of the icons used last, newest first. The app remembers them, with `addRecentIcon`. */
  recent?: readonly string[];
  columns?: number;
  searchable?: boolean;
  closeOnSelect?: boolean;
  allowClear?: boolean;
  isCleared?: boolean;
  onClear?: () => void;
  resetValue?: string;
  footer?: ReactNode;
  reducedMotion?: boolean;
  manageTooltips?: boolean;
  labels?: Partial<IconPickerLabels>;
  className?: string;
}

/**
 * Shared `@fuzen/ui` searchable icon picker popover: an anchored panel with a category bar that glides to each
 * group, the icons used last, live search, keyboard arrow grid navigation, the name of the icon pointed at under
 * the list, and an optional Clear / Reset footer.
 */
export function IconPickerPopover({
  anchor,
  open = true,
  options,
  value,
  onSelect,
  onClose,
  renderIcon,
  renderGroupIcon,
  recent,
  columns = 5,
  searchable = true,
  closeOnSelect = true,
  allowClear = false,
  isCleared = false,
  onClear,
  resetValue,
  footer,
  reducedMotion = false,
  manageTooltips = true,
  labels,
  className,
}: IconPickerPopoverProps) {
  const text: IconPickerLabels = useMemo(
    () => ({ ...DEFAULT_ICON_PICKER_LABELS, ...labels }),
    [labels],
  );

  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const categoriesRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<IconSectionScroller | null>(null);
  const motionSpeed = useMotionSpeed();
  const presence = useAnimatedPresence(open, OVERLAY_EXIT_MS, {
    reducedMotion,
    scopeRef: panelRef,
  });
  const [query, setQuery] = useState("");
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [pointedId, setPointedId] = useState<string | null>(null);
  /** Height of the list before a search, so the panel doesn't jump while its icons get fewer. */
  const [keptHeight, setKeptHeight] = useState<number | undefined>(undefined);
  const [place, setPlace] = useState<{ left: number; top: number; side: "below" | "above" }>({
    left: 0,
    top: 0,
    side: "below",
  });
  const [placed, setPlaced] = useState(false);

  const safeCols = Math.max(1, Math.floor(columns));
  const filtered = useMemo(() => filterIconOptions(options, query), [options, query]);
  const sections = useMemo(() => getIconSections(options, query, recent, text), [options, query, recent, text]);
  const hasCategories = sections.some(({ label }) => label !== null) && (sections.length > 1 || query.trim() !== "");
  const activeSection = sections.find(({ key }) => key === activeKey) ?? sections[0];
  const shownIcon =
    options.find(({ id }) => id === pointedId) ?? (isCleared ? undefined : options.find(({ id }) => id === value));
  const showReset = Boolean(resetValue && resetValue !== value);
  const hasFooter = Boolean(allowClear || showReset || footer);

  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const panel = panelRef.current;
      if (!panel) return;
      const next = computePopoverPosition(
        anchor.getBoundingClientRect(),
        { width: panel.offsetWidth || 276, height: panel.offsetHeight || 280 },
        { width: window.innerWidth, height: window.innerHeight },
      );
      setPlace(next);
      setPlaced(true);
    };
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open, anchor, sections, hasFooter]);

  // Hidden until it is placed, and nothing hidden takes the focus.
  useEffect(() => {
    if (open && placed && searchable) searchRef.current?.focus({ preventScroll: true });
  }, [open, placed, searchable]);

  // The search and its icons go with the panel, so the keyboard goes back to the button that opened it.
  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    return () => {
      const active = document.activeElement;
      if (active === document.body || panel?.contains(active)) anchor.focus({ preventScroll: true });
    };
  }, [open, anchor]);

  useEffect(() => {
    if (!open || !manageTooltips) return;
    const panel = panelRef.current;
    if (!panel) return;
    return attachTooltipHost(panel);
  }, [open, manageTooltips]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || anchor.contains(target)) return;
      onClose();
    };
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape, true);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape, true);
    };
  }, [open, anchor, onClose]);

  const isMounted = presence.mounted;
  useEffect(() => {
    const body = bodyRef.current;
    if (!isMounted || !body) return;
    const scroller = createIconSectionScroller(body, setActiveKey, {
      isReducedMotion: () => reducedMotion || isReducedMotionActive(body),
      getSpeed: () => motionSpeed,
    });
    scrollerRef.current = scroller;
    return () => scroller.destroy();
  }, [isMounted, reducedMotion, motionSpeed]);

  useEffect(() => revealIconCategory(categoriesRef.current), [activeKey]);

  const search = (next: string) => {
    if (!query.trim() && next.trim()) setKeptHeight(bodyRef.current?.offsetHeight);
    setQuery(next);
    setPointedId(null);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    setActiveKey(null);
  };

  const drawIcon = (option: IconPickerOption, selected: boolean) =>
    renderIcon ? renderIcon(option, selected) : option.svg ? <SvgIcon svg={option.svg} /> : null;
  const drawSectionIcon = ({ key, items, isRecent }: (typeof sections)[number]) => {
    if (isRecent) return <SvgIcon svg={ICONS.history} />;
    const group = key.startsWith("group:") ? key.slice("group:".length) : null;
    return (group !== null && renderGroupIcon?.(group)) || drawIcon(items[0], false);
  };

  const handleSelect = (id: string) => {
    onSelect(id);
    if (closeOnSelect) onClose();
  };

  const handleGridKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (!target || !target.matches(".fui-ip-cell")) return;
    const cells = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(".fui-ip-cell"),
    );
    const idx = cells.indexOf(target as HTMLButtonElement);
    if (idx === -1 || cells.length === 0) return;

    let nextIdx: number | null = null;
    if (event.key === "ArrowRight") nextIdx = Math.min(cells.length - 1, idx + 1);
    else if (event.key === "ArrowLeft") nextIdx = Math.max(0, idx - 1);
    else if (event.key === "ArrowDown") nextIdx = Math.min(cells.length - 1, idx + safeCols);
    else if (event.key === "ArrowUp") nextIdx = Math.max(0, idx - safeCols);
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = cells.length - 1;
    if (nextIdx === null) return;

    event.preventDefault();
    event.stopPropagation();
    cells[nextIdx]?.focus();
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && filtered.length === 1) {
      event.preventDefault();
      handleSelect(filtered[0].id);
    } else if (event.key === "ArrowDown") {
      const firstCell = panelRef.current?.querySelector<HTMLButtonElement>(".fui-ip-cell");
      if (firstCell) {
        event.preventDefault();
        firstCell.focus();
      }
    }
  };

  const panelClass = className ? `fui-icon-picker ${className}` : "fui-icon-picker";

  if (!presence.mounted) return null;

  return createPortal(
    <div
      ref={panelRef}
      role={presence.closing ? undefined : "dialog"}
      aria-label={text.dialog}
      aria-hidden={presence.closing ? "true" : undefined}
      data-side={place.side}
      data-closing={presence.closing ? "true" : undefined}
      data-fui-reduced-motion={reducedMotion ? "true" : undefined}
      style={{
        left: place.left,
        top: place.top,
        visibility: placed ? "visible" : "hidden",
      }}
      className={panelClass}
    >
      {searchable && (
        <div className="fui-ip-search-wrap">
          <div className="fui-ip-search-field">
            <span className="fui-ip-search-icon" aria-hidden="true">
              <SvgIcon svg={ICONS.search} />
            </span>
            <input
              ref={searchRef}
              type="search"
              className="fui-ip-search-input"
              aria-label={text.searchAriaLabel}
              placeholder={text.searchPlaceholder}
              value={query}
              onChange={(event) => search(event.target.value)}
              onKeyDown={handleSearchKeyDown}
            />
            {query.length > 0 && (
              <button
                type="button"
                className="fui-ip-search-clear"
                aria-label={text.clearSearch}
                data-tooltip={text.clearSearch}
                onClick={() => {
                  search("");
                  searchRef.current?.focus();
                }}
              >
                <SvgIcon svg={ICONS.close} />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="fui-ip-main">
        {hasCategories && (
          <div
            ref={categoriesRef}
            className="fui-ip-categories fui-scroll"
            role="toolbar"
            aria-label={text.categories}
            aria-orientation="vertical"
            onKeyDown={(event) =>
              moveInIconCategories(event, Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button")))
            }
          >
            {sections.map((section) => (
              <button
                key={section.key}
                type="button"
                className="fui-ip-category"
                tabIndex={section === activeSection ? 0 : -1}
                aria-label={section.label ?? undefined}
                aria-current={section === activeSection ? "true" : undefined}
                data-tooltip={section.label ?? undefined}
                onClick={() => scrollerRef.current?.jumpTo(section.key)}
              >
                {drawSectionIcon(section)}
              </button>
            ))}
          </div>
        )}
        <div
          ref={bodyRef}
          className="fui-ip-body"
          role="group"
          aria-label={text.gridLabel}
          style={{ minHeight: query.trim() ? keptHeight : undefined }}
          onKeyDown={handleGridKeyDown}
          onPointerLeave={() => setPointedId(null)}
        >
          {sections.length === 0 && <div className="fui-ip-empty">{text.noMatches}</div>}
          {sections.map((section) => (
            <div key={section.key} className="fui-ip-section" data-section={section.key}>
              {section.label !== null && (
                <div className="fui-ip-heading">
                  <span className="fui-ip-heading-icon" aria-hidden="true">
                    {drawSectionIcon(section)}
                  </span>
                  <span className="fui-truncate">{section.label}</span>
                </div>
              )}
              <div className="fui-ip-grid" style={{ "--fui-ip-cols": String(safeCols) } as CSSProperties}>
                {section.items.map((opt) => {
                  const selected = !isCleared && value === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className="fui-ip-cell"
                      aria-pressed={selected}
                      aria-label={opt.label}
                      data-tooltip={getIconCellTooltip(opt)}
                      data-icon-id={opt.id}
                      onPointerEnter={() => setPointedId(opt.id)}
                      onFocus={() => setPointedId(opt.id)}
                      onClick={() => handleSelect(opt.id)}
                    >
                      <span className="fui-ip-glyph">{drawIcon(opt, selected)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="fui-ip-preview" aria-hidden="true">
        <span className="fui-ip-preview-tile">{shownIcon && drawIcon(shownIcon, false)}</span>
        <span className="fui-ip-preview-text">
          <span className="fui-ip-preview-name fui-truncate">{shownIcon?.label ?? text.clearIcon}</span>
          {shownIcon?.group && <span className="fui-ip-preview-group fui-truncate">{shownIcon.group}</span>}
        </span>
      </div>

      {hasFooter && (
        <div className="fui-ip-footer">
          <div className="fui-ip-footer-actions">
            {allowClear && (
              <button
                type="button"
                className="fui-ip-footer-btn"
                aria-pressed={isCleared}
                onClick={() => {
                  onClear?.();
                  if (closeOnSelect) onClose();
                }}
              >
                {text.clearIcon}
              </button>
            )}
            {showReset && resetValue && (
              <button
                type="button"
                className="fui-ip-footer-btn"
                onClick={() => handleSelect(resetValue)}
              >
                {text.reset}
              </button>
            )}
          </div>
          {footer}
        </div>
      )}
    </div>,
    document.body,
  );
}
