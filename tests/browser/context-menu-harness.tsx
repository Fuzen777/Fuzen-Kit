import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import "../../src/styles/styles.css";
import { attachTooltipHost } from "../../src/core/tooltip.js";
import { ICONS } from "../../src/core/icons.js";
import {
  ContextMenuProvider,
  useContextMenu,
  type ReactContextMenuEntry,
} from "../../src/react/ContextMenu.js";
import { createContextMenu, type VanillaContextMenuEntry } from "../../src/vanilla/contextMenu.js";

attachTooltipHost();
const params = new URLSearchParams(window.location.search);
document.documentElement.style.colorScheme = params.get("theme") ?? "dark";

const icon = (html: string) => (
  <span style={{ display: "inline-flex", width: 15, height: 15 }} dangerouslySetInnerHTML={{ __html: html }} />
);

function buildMenu(options: { quick: boolean; find: boolean; many: boolean }, pick: (id: string) => void): ReactContextMenuEntry[] {
  const item = (id: string, label: string): ReactContextMenuEntry => ({ id, label, onSelect: () => pick(id) });
  return [
    { id: "open", label: "Open Task", icon: icon(ICONS.search), shortcut: "Enter", onSelect: () => pick("open") },
    { id: "follow", label: "Create Follow-Up…", icon: icon(ICONS.check), onSelect: () => pick("follow") },
    { type: "separator" },
    {
      id: "move",
      label: "Move To",
      value: "In Progress",
      icon: icon(ICONS.chevronRight),
      submenu: ["Triage", "Ready", "In Progress", "Review", "Parked"].map((label) => ({
        id: label,
        label,
        checked: label === "In Progress",
        onSelect: () => pick(label),
      })),
    },
    {
      id: "labels",
      label: "Labels",
      value: "2",
      icon: icon(ICONS.checkCircle),
      submenuFind: options.find,
      submenu: [
        ...["design", "agent-ready", "quick-win", "waiting-for-upstream-release-notes"],
        ...(options.many ? Array.from({ length: 60 }, (_, index) => `label-${index + 1}`) : []),
      ].map((label, index) => ({
        id: label,
        label,
        keepOpen: true,
        checked: index < 2,
        onSelect: () => pick(label),
      })),
    },
    { type: "separator" },
    { id: "copy", label: "Copy ID & Title", icon: icon(ICONS.search), shortcut: "Ctrl+C", quick: options.quick, onSelect: () => pick("copy") },
    { id: "pin", label: "Pin to Top", icon: icon(ICONS.check), quick: options.quick, keepOpen: true, onSelect: () => pick("pin") },
    { id: "off", label: "Not Available", icon: icon(ICONS.check), disabled: true, onSelect: () => pick("off") },
    { type: "separator" },
    { id: "delete", label: "Delete Task…", icon: icon(ICONS.check), shortcut: "Del", danger: true, onSelect: () => pick("delete") },
    ...(options.many ? [{ type: "separator" } as const, ...Array.from({ length: 40 }, (_, index) => item(`more-${index}`, `More ${index + 1}`))] : []),
  ];
}

const VANILLA_MENU: VanillaContextMenuEntry[] = [
  { id: "open", label: "Open Task", icon: ICONS.search, shortcut: "Enter" },
  { type: "separator" },
  {
    id: "move",
    label: "Move To",
    value: "In Progress",
    icon: ICONS.chevronRight,
    submenu: ["Triage", "Ready", "In Progress", "Review", "Parked"].map((label) => ({
      id: label,
      label,
      checked: label === "In Progress",
    })),
  },
  { id: "copy", label: "Copy ID & Title", icon: ICONS.search, shortcut: "Ctrl+C" },
  { id: "pin", label: "Pin to Top", icon: ICONS.check },
];
const vanillaMenu = createContextMenu();

function Area() {
  const { openContextMenu } = useContextMenu();
  const [picked, setPicked] = useState("");
  const options = { quick: params.has("quick"), find: params.has("find"), many: params.has("many") };
  return (
    <main
      data-testid="area"
      style={{ position: "fixed", inset: 0, background: params.has("picture") ? "linear-gradient(120deg, #3e6f8f, #7a4b6b)" : undefined }}
      onContextMenu={(event) => {
        if (params.has("vanilla")) vanillaMenu.open(event.nativeEvent, VANILLA_MENU);
        else openContextMenu(event, buildMenu(options, setPicked), { find: params.has("mainFind") });
      }}
    >
      <output data-testid="picked">{picked}</output>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ContextMenuProvider>
      <Area />
    </ContextMenuProvider>
  </StrictMode>,
);
