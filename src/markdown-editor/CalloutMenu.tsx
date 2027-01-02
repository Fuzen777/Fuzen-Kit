import { useRef, useState } from "react";
import { CALLOUTS } from "../core/callout.js";
import { Button } from "../react/Button.js";
import type { ReactContextMenuEntry } from "../react/ContextMenu.js";
import { PopoverPanel } from "../react/PopoverPanel.js";
import { SvgIcon } from "../react/ReleaseBody.js";
import { EDITOR_ICONS } from "./icons.js";

export interface CalloutActions {
  /** The kind of the callout the cursor is in. */
  kind: string | null;
  isFolding: boolean;
  pick: (kind: string, isFolded: boolean) => void;
  toggleFold: () => void;
  remove: () => void;
}

/** Each kind by name, for the places that are a menu already. */
export function listCallouts(pick: (kind: string) => void): ReactContextMenuEntry[] {
  return CALLOUTS.map(({ id, title, icon, tone }) => ({ id: `callout-${id}`, label: title, icon: <span className="fui-mde-callout-kind" data-tone={tone}><SvgIcon svg={icon} /></span>, onSelect: () => pick(id) }));
}

/** Every kind as an icon, then what else can be done to a callout. Opens under a toolbar's button, or a callout's own icon. */
export function CalloutMenu({ anchor, actions, onClose }: { anchor: HTMLElement | null; actions: CalloutActions; onClose: () => void }) {
  const anchorRef = useRef(anchor);
  const [isNewFolded, setIsNewFolded] = useState(false);
  const { kind, isFolding, pick, toggleFold, remove } = actions;
  const isFolded = kind === null ? isNewFolded : isFolding;
  return (
    <PopoverPanel open onClose={onClose} anchorRef={anchorRef} label="Callouts" width="auto" className="fui-mde-callouts">
      <div className="fui-mde-callout-kinds">
        {CALLOUTS.map(({ id, title, icon, tone }) => (
          <button key={id} type="button" className="fui-mde-callout-kind" data-tone={tone} aria-label={title} data-tooltip={title} aria-pressed={id === kind} onClick={() => pick(id, isNewFolded)}>
            <SvgIcon svg={icon} />
          </button>
        ))}
      </div>
      <div className="fui-mde-callout-more">
        <Button variant="ghost" size="icon-sm" tooltip="Folded at First" active={isFolded} onClick={() => (kind === null ? setIsNewFolded(!isNewFolded) : toggleFold())}>{EDITOR_ICONS.fold}</Button>
        <Button variant="ghost" size="icon-sm" tooltip="Remove the Callout" disabled={kind === null} onClick={remove}>{EDITOR_ICONS.bin}</Button>
      </div>
    </PopoverPanel>
  );
}
