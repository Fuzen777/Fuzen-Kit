import { useState } from "react";
import { createRoot } from "react-dom/client";
import "../../src/styles/styles.css";
import { SegmentedControl } from "../../src/react/SegmentedControl.js";
import { Tabs } from "../../src/react/Tabs.js";

const BACKDROP_OPTIONS = [
  { value: "solid", label: "Off" },
  { value: "mica", label: "Mica" },
  { value: "micaAlt", label: "Mica Alt" },
  { value: "acrylic", label: "Acrylic" },
] as const;

const THEME_OPTIONS = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "split", label: "Side-by-Side" },
] as const;

const FULL_WIDTH_OPTIONS = [
  { value: "one", label: "First" },
  { value: "two", label: "Second" },
  { value: "three", label: "Third" },
] as const;

const TAB_ITEMS = [
  { id: "general", label: "General" },
  { id: "appearance", label: "Appearance" },
  { id: "shortcuts", label: "Shortcuts & Keys" },
] as const;

function Harness() {
  const [backdrop, setBackdrop] = useState<(typeof BACKDROP_OPTIONS)[number]["value"]>("solid");
  const [theme, setTheme] = useState<(typeof THEME_OPTIONS)[number]["value"]>("dark");
  const [fullWidth, setFullWidth] = useState<(typeof FULL_WIDTH_OPTIONS)[number]["value"]>("two");
  const [containerWidth, setContainerWidth] = useState(360);
  const [revealed, setRevealed] = useState(false);
  const [hiddenValue, setHiddenValue] = useState<(typeof THEME_OPTIONS)[number]["value"]>("light");
  const [reducedValue, setReducedValue] = useState<(typeof THEME_OPTIONS)[number]["value"]>("dark");
  const [tab, setTab] = useState<(typeof TAB_ITEMS)[number]["id"]>("general");

  return (
    <div style={{ display: "grid", gap: "20px", alignItems: "start" }}>
      <section data-testid="seg-md">
        <SegmentedControl
          ariaLabel="Window Transparency"
          options={BACKDROP_OPTIONS}
          value={backdrop}
          onChange={setBackdrop}
        />
      </section>

      <section data-testid="seg-sm">
        <SegmentedControl
          ariaLabel="Theme Mode"
          size="sm"
          options={THEME_OPTIONS}
          value={theme}
          onChange={setTheme}
        />
      </section>

      <section data-testid="seg-full">
        <div data-testid="seg-full-box" style={{ width: `${containerWidth}px` }}>
          <SegmentedControl
            ariaLabel="Full Width"
            fullWidth
            options={FULL_WIDTH_OPTIONS}
            value={fullWidth}
            onChange={setFullWidth}
          />
        </div>
        <button type="button" data-testid="resize-btn" onClick={() => setContainerWidth(520)}>
          Widen
        </button>
      </section>

      <section data-testid="seg-hidden">
        <button type="button" data-testid="reveal-btn" onClick={() => setRevealed(true)}>
          Reveal
        </button>
        <div style={{ display: revealed ? "block" : "none" }}>
          <SegmentedControl
            ariaLabel="Hidden Control"
            options={THEME_OPTIONS}
            value={hiddenValue}
            onChange={setHiddenValue}
          />
        </div>
      </section>

      <section data-testid="seg-reduced" data-fui-reduced-motion="true">
        <SegmentedControl
          ariaLabel="Reduced Motion"
          options={THEME_OPTIONS}
          value={reducedValue}
          onChange={setReducedValue}
        />
      </section>

      <section data-testid="tabs-bar">
        <Tabs ariaLabel="Settings Tabs" items={TAB_ITEMS} value={tab} onChange={setTab} />
      </section>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
