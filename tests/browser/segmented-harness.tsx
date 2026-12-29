import { useState } from "react";
import { createRoot } from "react-dom/client";
import "../../src/styles/styles.css";
import { SegmentedControl } from "../../src/react/SegmentedControl.js";
import { Tabs } from "../../src/react/Tabs.js";
import { createSegmentedControl } from "../../src/vanilla/primitives.js";
import { createTabs } from "../../src/vanilla/tabs.js";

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

function ReactHarness() {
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

function mountVanillaHarness(container: HTMLElement) {
  const wrapper = document.createElement("div");
  wrapper.style.display = "grid";
  wrapper.style.gap = "20px";
  wrapper.style.alignItems = "start";

  const makeSection = (testId: string) => {
    const section = document.createElement("section");
    section.dataset.testid = testId;
    wrapper.appendChild(section);
    return section;
  };

  const mdSection = makeSection("seg-md");
  const mdControl = createSegmentedControl({
    ariaLabel: "Window Transparency",
    options: BACKDROP_OPTIONS,
    value: "solid",
    onChange: () => {},
  });
  mdSection.appendChild(mdControl.element);

  const smSection = makeSection("seg-sm");
  const smControl = createSegmentedControl({
    ariaLabel: "Theme Mode",
    size: "sm",
    options: THEME_OPTIONS,
    value: "dark",
    onChange: () => {},
  });
  smSection.appendChild(smControl.element);

  const fullSection = makeSection("seg-full");
  const fullBox = document.createElement("div");
  fullBox.dataset.testid = "seg-full-box";
  fullBox.style.width = "360px";
  const fullControl = createSegmentedControl({
    ariaLabel: "Full Width",
    fullWidth: true,
    options: FULL_WIDTH_OPTIONS,
    value: "two",
    onChange: () => {},
  });
  fullBox.appendChild(fullControl.element);
  const resizeBtn = document.createElement("button");
  resizeBtn.type = "button";
  resizeBtn.dataset.testid = "resize-btn";
  resizeBtn.textContent = "Widen";
  resizeBtn.addEventListener("click", () => {
    fullBox.style.width = "520px";
  });
  fullSection.append(fullBox, resizeBtn);

  const hiddenSection = makeSection("seg-hidden");
  const revealBtn = document.createElement("button");
  revealBtn.type = "button";
  revealBtn.dataset.testid = "reveal-btn";
  revealBtn.textContent = "Reveal";
  const hiddenBox = document.createElement("div");
  hiddenBox.style.display = "none";
  const hiddenControl = createSegmentedControl({
    ariaLabel: "Hidden Control",
    options: THEME_OPTIONS,
    value: "light",
    onChange: () => {},
  });
  hiddenBox.appendChild(hiddenControl.element);
  revealBtn.addEventListener("click", () => {
    hiddenBox.style.display = "block";
  });
  hiddenSection.append(revealBtn, hiddenBox);

  const reducedSection = makeSection("seg-reduced");
  reducedSection.dataset.fuiReducedMotion = "true";
  const reducedControl = createSegmentedControl({
    ariaLabel: "Reduced Motion",
    options: THEME_OPTIONS,
    value: "dark",
    onChange: () => {},
  });
  reducedSection.appendChild(reducedControl.element);

  const tabsSection = makeSection("tabs-bar");
  const tabsControl = createTabs({
    ariaLabel: "Settings Tabs",
    items: TAB_ITEMS,
    value: "general",
    onChange: () => {},
  });
  tabsSection.appendChild(tabsControl.el);

  // Attach first, then trigger initial layout update so ResizeObserver / measurement runs cleanly.
  container.appendChild(wrapper);
  mdControl.update({});
  smControl.update({});
  fullControl.update({});
  reducedControl.update({});
  tabsControl.update({});
}

const params = new URLSearchParams(window.location.search);
const renderer = params.get("renderer") === "vanilla" ? "vanilla" : "react";
const container = document.getElementById("root")!;

if (renderer === "vanilla") {
  mountVanillaHarness(container);
} else {
  createRoot(container).render(<ReactHarness />);
}
