import { createRoot } from "react-dom/client";
import "../../src/styles/styles.css";
import { parseChangelog } from "../../src/core/parser.js";
import { BottomDrawer, CheckChip, CollapsibleSection, LearnedButton, NavItem, SegmentedControl, Select, Slider, Tabs, ToggleSwitch, VersionAccordion, WizardStepper } from "../../src/react/index.js";

const ignore = () => {};
const RELEASES = parseChangelog(`# Changelog

## 0.2.0 · 2027-01-01

### Features

- **Folders** - Watches several folders.
- **Queue** - Comes back after a restart.

### Fixed

- A row without a label
- Another one

## 0.1.0 · 2026-12-01

### Fixed

- Something older
`);
const STEPS = ["Folder", "Theme", "Done", "Extra"].map((label) => ({ id: label, label }));
const OPTIONS = [{ value: "one", label: "One" }, { value: "two", label: "Two" }] as const;

// Each in the states it can be in, as both modes have to end up looking the same.
createRoot(document.getElementById("root")!).render(
  <div style={{ display: "grid", gap: 16, maxWidth: 720 }}>
    <ToggleSwitch ariaLabel="Off" checked={false} onChange={ignore} />
    <ToggleSwitch ariaLabel="On" checked onChange={ignore} />
    <WizardStepper steps={STEPS} activeIndex={1}>Body</WizardStepper>
    <VersionAccordion releases={RELEASES} openVersions={new Set(["0.2.0"])} onToggleVersion={ignore} />
    <CollapsibleSection title="Open" open onOpenChange={ignore}>Inside</CollapsibleSection>
    <CollapsibleSection title="Closed" open={false} onOpenChange={ignore}>Inside</CollapsibleSection>
    <BottomDrawer open onOpenChange={ignore} title="Open">Inside</BottomDrawer>
    <SegmentedControl ariaLabel="Segments" options={OPTIONS} value="two" onChange={ignore} />
    <Tabs items={[{ id: "a", label: "A" }, { id: "b", label: "B" }]} value="b" onChange={ignore} />
    <Select ariaLabel="Choice" options={OPTIONS} value="two" onChange={ignore} />
    <Slider ariaLabel="Strength" value={40} onChange={ignore} />
    <CheckChip checked label="Chip" />
    <LearnedButton icon={null} label="Shown" uses={0} />
    <LearnedButton icon={null} label="Learned" uses={9} />
    <NavItem active label="Here" icon={null} />
  </div>,
);
