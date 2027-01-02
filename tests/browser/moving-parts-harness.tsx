import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import "../../src/styles/styles.css";
import type { AssociationEntryStatus, FileAssociationsStatus } from "../../src/core/fileAssociations.js";
import { AnimatedNumber, FileAssociationsPicker } from "../../src/react/index.js";

const grouped = (value: number) => value.toLocaleString("en-US");
const size = (value: number) => `${(value / 100).toFixed(1)} GB`;

function Numbers() {
  const [value, setValue] = useState(1279);
  Object.assign(window, { setNumber: (next: number) => flushSync(() => setValue(next)) });
  return (
    <div style={{ fontSize: 40 }}>
      <div id="grouped">
        <AnimatedNumber value={value} format={grouped} /> <span id="beside">Works</span>
      </div>
      <div id="size">
        <AnimatedNumber value={value} format={size} />
      </div>
    </div>
  );
}

const IDS = ["7z", "rar", "tar", "zip"];
const ASKS = "zip";

function Associations() {
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  Object.assign(window, { confirmInWindows: () => setConfirmed(true) });
  const status: FileAssociationsStatus = {
    registered: true,
    ownedByThisCopy: true,
    defaultAppsUri: "ms-settings:defaultapps",
    effectiveIds: [],
    entries: IDS.map((id): AssociationEntryStatus => ({
      id,
      kind: "fileExtension",
      target: id,
      label: `.${id}`,
      group: id === "tar" ? "more" : "common",
      ownerKind: selected.includes(id) && (id !== ASKS || confirmed) ? "thisApp" : id === ASKS ? "other" : "unclaimed",
      ownerLabel: id === ASKS ? "Explorer" : undefined,
      canDirectClaim: id !== ASKS,
    })),
  };
  return (
    <div style={{ width: 640, marginTop: 24 }}>
      <FileAssociationsPicker
        appName="Hodoku"
        selectedIds={selected}
        status={status}
        groups={[
          { id: "common", label: "Common" },
          { id: "more", label: "Unix", collapsible: true },
        ]}
        presets={[
          { id: "all", label: "All", ids: IDS },
          { id: "none", label: "None", ids: [] },
        ]}
        onChangeSelected={setSelected}
        onRefreshStatus={() => {}}
        onOpenDefaultApps={() => {}}
      />
      <div id="below">Below</div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <>
    <Numbers />
    <Associations />
  </>,
);
