import { useEffect, useRef, useState } from "react";
import type { AssociationEntryStatus, FileAssociationsStatus } from "../src/core/index.js";
import { FileAssociationsPicker } from "../src/react/index.js";
import { createFileAssociationsPicker } from "../src/vanilla/index.js";

const APP_NAME = "Hodoku";

/** Who opens each format before the app is involved; Windows has the last word on some. */
const FORMATS = [
  { id: ".zip", group: "common", owner: "Windows", needsWindows: true },
  { id: ".7z", group: "common", owner: "7-Zip" },
  { id: ".rar", group: "common", owner: "WinRAR", needsWindows: true },
  { id: ".tar", group: "common" },
  { id: ".gz", group: "common" },
  { id: ".cab", group: "common", owner: "Windows", needsWindows: true },
  { id: ".iso", group: "images", owner: "Windows", needsWindows: true, isMounted: true },
  { id: ".wim", group: "images" },
  { id: ".rpm", group: "unix", owner: "Bandizip" },
  { id: ".txz", group: "unix", owner: "Windows", needsWindows: true },
];

const GROUPS = [
  { id: "common", label: "Common" },
  { id: "images", label: "Disk Images", collapsible: true },
  { id: "unix", label: "Unix & Compressed", collapsible: true },
];

const PRESETS = [
  { id: "common", label: "Common", ids: [".zip", ".7z", ".rar", ".tar", ".gz", ".cab"] },
  { id: "all", label: "All", ids: FORMATS.map((format) => format.id) },
  { id: "none", label: "None", ids: [] },
];

/** A picker over a pretend Windows, where one button stands for the user's choice in Default Apps. */
export function FileAssociationsDemo({ renderer }: { renderer: "react" | "vanilla" }) {
  const [selectedIds, setSelectedIds] = useState<string[]>([".7z", ".tar"]);
  const [setInWindows, setSetInWindows] = useState<string[]>([]);
  const [takenIds, setTakenIds] = useState<string[]>([]);
  const [isOtherCopy, setIsOtherCopy] = useState(false);
  const vanillaRef = useRef<HTMLDivElement>(null);

  const entries = FORMATS.map(
    ({ id, group, owner, needsWindows, isMounted }): AssociationEntryStatus => {
      const base = { id, kind: "fileExtension", target: id, label: id, group } as const;
      const isTicked = selectedIds.includes(id);
      if (setInWindows.includes(id)) {
        return isTicked
          ? { ...base, ownerKind: "thisApp", ownerLabel: APP_NAME, canDirectClaim: false }
          : { ...base, ownerKind: "windowsAsks", ownerLabel: "Windows", canDirectClaim: true };
      }
      if (isTicked && !needsWindows && isOtherCopy) {
        return { ...base, ownerKind: "otherCopy", ownerLabel: APP_NAME, canDirectClaim: true };
      }
      if (isTicked && takenIds.includes(id)) {
        return { ...base, ownerKind: "other", ownerLabel: "Bandizip", canDirectClaim: true };
      }
      if (isTicked && !needsWindows) {
        return { ...base, ownerKind: "thisAppDirect", ownerLabel: APP_NAME, canDirectClaim: true };
      }
      return {
        ...base,
        ownerKind: owner ? "other" : "unclaimed",
        ownerLabel: owner,
        canDirectClaim: !needsWindows,
        mountedByWindows: isMounted,
      };
    },
  );
  const status: FileAssociationsStatus = {
    registered: selectedIds.length > 0,
    ownedByThisCopy: !isOtherCopy,
    holderPath: isOtherCopy ? "D:\\Portable\\Hodoku\\Hodoku.exe" : undefined,
    defaultAppsUri: "ms-settings:defaultapps?registeredAppUser=Hodoku",
    effectiveIds: selectedIds,
    entries,
  };
  const nextInWindows = FORMATS.find(
    ({ id, needsWindows }) => needsWindows && selectedIds.includes(id) && !setInWindows.includes(id),
  );

  const props = {
    appName: APP_NAME,
    selectedIds,
    status,
    groups: GROUPS,
    presets: PRESETS,
    onChangeSelected: (ids: string[]) => {
      setSelectedIds(ids);
      setTakenIds([]);
      setIsOtherCopy(false);
    },
    onRefreshStatus: () => {},
    onOpenDefaultApps: () => {},
  };

  const pickerRef = useRef<ReturnType<typeof createFileAssociationsPicker>>(null);
  const propsRef = useRef(props);
  useEffect(() => {
    propsRef.current = props;
    pickerRef.current?.update(props);
  });
  useEffect(() => {
    if (renderer !== "vanilla" || !vanillaRef.current) return undefined;
    const picker = createFileAssociationsPicker(propsRef.current);
    pickerRef.current = picker;
    vanillaRef.current.appendChild(picker.element);
    return () => {
      picker.destroy();
      pickerRef.current = null;
    };
  }, [renderer]);

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 640 }}>
      <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>File Associations</h2>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button
          type="button"
          className="fui-btn fui-btn-secondary fui-btn-sm"
          disabled={!nextInWindows}
          onClick={() => nextInWindows && setSetInWindows((ids) => [...ids, nextInWindows.id])}
        >
          Set Next One in Windows
        </button>
        <button
          type="button"
          className="fui-btn fui-btn-secondary fui-btn-sm"
          onClick={() => setTakenIds([".7z"])}
        >
          Let Another App Take .7z
        </button>
        <button
          type="button"
          className="fui-btn fui-btn-secondary fui-btn-sm"
          aria-pressed={isOtherCopy}
          onClick={() => setIsOtherCopy((value) => !value)}
        >
          Register Another Copy
        </button>
      </div>
      <div
        data-demo="file-associations"
        style={{
          padding: 14,
          borderRadius: 8,
          border: "1px solid var(--fui-border)",
          background: "var(--fui-surface)",
          color: "var(--fui-fg)",
        }}
      >
        {renderer === "react" ? <FileAssociationsPicker {...props} /> : <div ref={vanillaRef} />}
      </div>
    </section>
  );
}
