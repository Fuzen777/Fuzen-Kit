import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ICONS } from "../core/icons.js";
import {
  countLicenses,
  describeLicenses,
  findLicenseParts,
  getLicenseName,
  groupLicenseParts,
  reflowLicense,
  type LicenseData,
  type LicensePart,
  type LicenseSource,
} from "../core/licenses.js";
import { Badge } from "./Badge.js";
import { Button } from "./Button.js";
import { FilterChip } from "./Chips.js";
import { CollapsibleSection } from "./CollapsibleSection.js";
import { CopyButton } from "./CopyButton.js";
import { Input } from "./Input.js";
import { List, ListRow } from "./ListRow.js";
import { Modal } from "./Modal.js";
import { SvgIcon } from "./ReleaseBody.js";
import { SegmentedControl } from "./SegmentedControl.js";

const SCALES_ICON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1ZM2 16l3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1ZM7 21h10M12 3v18M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/></svg>';
const BACK_ICON =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 19-7-7 7-7M19 12H5"/></svg>';

/** Licenses offered as filters. The others are found by searching. */
const MAX_FILTERS = 8;

const keyOf = (part: LicensePart): string => `${part.kind}:${part.name}@${part.version}`;
const describeCount = (count: number): string => `${count.toLocaleString("en")} ${count === 1 ? "part" : "parts"}`;
const isShown = (element: HTMLElement | null): element is HTMLElement => element !== null && element.getClientRects().length > 0;

interface PartTextProps {
  part: LicensePart;
  data: LicenseData;
  onOpenSource: (url: string) => void;
  /** Goes back to the list, where the window is too narrow for both. */
  back: ReactNode;
}

function PartText({ part, data, onOpenSource, back }: PartTextProps) {
  const [fileIndex, setFileIndex] = useState(0);
  const text = data.texts[part.files[fileIndex]?.[1]] ?? "";
  const isChoice = / OR /i.test(part.offered);
  return (
    <div className="fui-licenses-part">
      <div className="fui-licenses-part-head">
        {back}
        <div className="fui-licenses-part-names">
          <h3 className="fui-licenses-part-name">{part.name}</h3>
          <p className="fui-licenses-part-detail">{[part.version, describeLicenses(part)].filter(Boolean).join(" · ")}</p>
        </div>
      </div>
      <div className="fui-licenses-part-actions">
        <Button size="sm" variant="secondary" icon={<SvgIcon svg={ICONS.external} />} tooltip={part.source} onClick={() => onOpenSource(part.source)}>
          {part.note ? "Get the Source" : "Website"}
        </Button>
        <CopyButton label="Copy Text" value={text} />
      </div>
      {part.note && (
        <div className="fui-licenses-note">
          <SvgIcon svg={ICONS.info} />
          <p>{part.note}</p>
        </div>
      )}
      {part.standard && <p className="fui-licenses-hint">It ships without a license file, so this is the standard text.</p>}
      {isChoice && <p className="fui-licenses-hint">Its authors offer a choice of licenses. This is the one the app uses.</p>}
      {part.files.length > 1 && (
        <SegmentedControl
          size="sm"
          ariaLabel="License Files"
          value={String(fileIndex)}
          onChange={(next) => setFileIndex(Number(next))}
          options={part.files.map(([name], index) => ({ value: String(index), label: name }))}
        />
      )}
      <div className="fui-licenses-text">{reflowLicense(text)}</div>
    </div>
  );
}

interface LicenseBrowserProps {
  data: LicenseData;
  onOpenSource: (url: string) => void;
}

function LicenseBrowser({ data, onOpenSource }: LicenseBrowserProps) {
  const [query, setQuery] = useState("");
  const [license, setLicense] = useState<string | null>(null);
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  /** Whether the text has the place of the list, in a narrow window. */
  const [isReading, setIsReading] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  // The dialog opened before there was a field to focus.
  useEffect(() => searchRef.current?.focus({ preventScroll: true }), []);

  const groups = groupLicenseParts(findLicenseParts(data.parts, query, license));
  const shownParts = groups.flatMap((group) => group.parts);
  const current = data.parts.find((part) => keyOf(part) === pickedKey) ?? groupLicenseParts(data.parts)[0]?.parts[0] ?? null;
  // One row takes Tab: the one being read, or the first when it is filtered out.
  const tabStop = shownParts.find((part) => part === current) ?? shownParts[0];

  const read = (key: string) => {
    setPickedKey(key);
    setIsReading(true);
  };
  const wasReading = useRef(false);
  useLayoutEffect(() => {
    // In a narrow window, the keyboard goes with the list and the text as they take each other's place.
    if (isReading && !isShown(listRef.current)) textRef.current?.querySelector<HTMLElement>(".fui-licenses-back")?.focus();
    if (!isReading && wasReading.current) listRef.current?.querySelector<HTMLElement>('.fui-list-row[tabindex="0"]')?.focus();
    wasReading.current = isReading;
  }, [isReading]);

  const moveBetweenRows = (event: KeyboardEvent<HTMLDivElement>) => {
    const row = (event.target as HTMLElement).closest<HTMLElement>(".fui-list-row");
    if (!row || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(".fui-list-row")].filter((other) => !other.closest("[inert]"));
    const last = rows.length - 1;
    const index = rows.indexOf(row);
    const next = rows[{ ArrowDown: Math.min(index + 1, last), ArrowUp: Math.max(index - 1, 0), Home: 0, End: last }[event.key]!];
    next?.focus();
    // Beside the list, the text follows the keyboard.
    if (next && isShown(textRef.current)) read(next.dataset.part!);
  };

  const filters = countLicenses(data.parts).slice(0, MAX_FILTERS);
  return (
    <div className="fui-licenses-browser" data-reading={isReading ? "true" : undefined}>
      <div className="fui-licenses-tools">
        <Input ref={searchRef} size="sm" aria-label="Find a Part or License" placeholder="Find a Part or License…" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="fui-licenses-filters" role="group" aria-label="Filter by License">
          <FilterChip size="xs" pressed={license === null} label="All" count={data.parts.length} onClick={() => setLicense(null)} />
          {filters.map(({ name, count }) => (
            <FilterChip key={name} size="xs" pressed={license === name} label={name} count={count} onClick={() => setLicense(license === name ? null : name)} />
          ))}
        </div>
      </div>
      <div ref={listRef} className="fui-licenses-list fui-scroll" onKeyDown={moveBetweenRows}>
        {groups.map((group) => (
          <CollapsibleSection key={group.title} look="bar" title={group.title} count={group.parts.length}>
            <List density="compact" aria-label={group.title}>
              {group.parts.map((part) => (
                <ListRow
                  key={keyOf(part)}
                  data-part={keyOf(part)}
                  tabIndex={part === tabStop ? 0 : -1}
                  selected={part === current}
                  title={<>{part.name}{part.version && <span className="fui-licenses-version">{part.version}</span>}</>}
                  meta={license === null || part.used.some((id) => getLicenseName(id) !== license) ? <Badge className="fui-licenses-badge">{describeLicenses(part)}</Badge> : undefined}
                  onClick={() => read(keyOf(part))}
                />
              ))}
            </List>
          </CollapsibleSection>
        ))}
        {shownParts.length === 0 && (
          <div className="fui-empty">
            <p className="fui-empty-title">No Matches</p>
            <p className="fui-empty-desc">No part has this name or license.</p>
          </div>
        )}
      </div>
      <div ref={textRef} className="fui-licenses-reader fui-scroll" tabIndex={0} role="region" aria-label={current ? `License of ${current.name}` : "License"} key={current ? keyOf(current) : "none"}>
        {current && (
          <PartText
            part={current}
            data={data}
            onOpenSource={onOpenSource}
            back={
              <Button
                size="icon-sm"
                variant="ghost"
                className="fui-licenses-back"
                tooltip="Back to the List"
                onClick={() => setIsReading(false)}
              >
                <SvgIcon svg={BACK_ICON} />
              </Button>
            }
          />
        )}
      </div>
    </div>
  );
}

export interface LicensesDialogProps {
  open: boolean;
  onClose: () => void;
  appName: string;
  /** From `virtual:fuzen-licenses`, which the `fuzenLicenses` Vite plugin fills in. */
  licenses: LicenseSource;
  /** Opens a part's source in the browser. Defaults to a new tab, which Tauri windows don't have. */
  onOpenSource?: (url: string) => void;
}

/** Every library and program inside the app with its license in full, those with extra terms first. */
export function LicensesDialog({ open, onClose, appName, licenses, onOpenSource = (url) => window.open(url, "_blank", "noopener") }: LicensesDialogProps) {
  const [data, setData] = useState<LicenseData | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open) return;
    let isCurrent = true;
    licenses.load().then(
      (loaded) => isCurrent && setData(loaded),
      () => isCurrent && setFailed(true),
    );
    return () => {
      isCurrent = false;
    };
  }, [open, licenses, attempt]);

  return (
    <Modal open={open} onClose={onClose} title="Licenses" subtitle={`${appName} is built with ${describeCount(licenses.count)} made by other people.`} size="lg" className="fui-licenses">
      {data ? (
        <LicenseBrowser data={data} onOpenSource={onOpenSource} />
      ) : (
        <div className="fui-licenses-wait" role="status">
          {failed ? (
            <>
              <p>Couldn't read the licenses. Try again, or reinstall {appName} if it keeps happening.</p>
              <Button size="sm" onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>Try Again</Button>
            </>
          ) : (
            <SvgIcon svg={ICONS.loader} className="fui-spin" />
          )}
        </div>
      )}
    </Modal>
  );
}

export type LicensesRowProps = Omit<LicensesDialogProps, "open" | "onClose">;

/** The row in Settings › About that opens the licenses. */
export function LicensesRow(props: LicensesRowProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="fui-licenses-row" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <SvgIcon svg={SCALES_ICON} />
        <span className="fui-licenses-row-copy">
          <span className="fui-licenses-row-title">Licenses</span>
          <span className="fui-licenses-row-desc">The libraries and programs inside {props.appName}</span>
        </span>
        <span className="fui-licenses-row-count">{describeCount(props.licenses.count).replace("p", "P")}</span>
        <SvgIcon svg={ICONS.chevronRight} />
      </button>
      <LicensesDialog {...props} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
