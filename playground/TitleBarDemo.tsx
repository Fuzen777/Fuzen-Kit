import type { CSSProperties } from "react";
import type { ThemeChoice } from "../src/core/index.js";
import { ThemeButton, TitleBar } from "../src/tauri/react/index.js";

interface TitleBarDemoProps {
  /** One bar over the whole width, or a piece above a sidebar and one above the content. */
  layout: "row" | "split";
  height: number;
  theme: ThemeChoice;
  onThemeChange: (theme: ThemeChoice) => void;
}

export function applyTheme(theme: ThemeChoice) {
  document.documentElement.style.colorScheme = theme === "auto" ? "light dark" : theme;
}

const SEARCH_STYLE: CSSProperties = {
  width: 260,
  height: 28,
  borderRadius: 8,
  border: "1px solid var(--fui-border)",
  background: "var(--fui-control)",
  color: "var(--fui-fg-muted)",
};

const appName = <span style={{ padding: "0 16px", fontSize: 13, fontWeight: 600 }}>Fuzen UI</span>;
const search = (
  <button type="button" style={SEARCH_STYLE}>
    Search
  </button>
);

/** The title bar with sample content, as an app would fill it. */
export function TitleBarDemo({ layout, height, theme, onThemeChange }: TitleBarDemoProps) {
  const split = layout === "split";
  const content = (
    <TitleBar
      height={height}
      left={split ? <span style={{ paddingLeft: 12 }}>Library</span> : appName}
      center={split ? undefined : search}
      right={<ThemeButton theme={theme} onChange={onThemeChange} />}
    />
  );
  if (!split) return content;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "240px minmax(0, 1fr)" }}>
      <TitleBar height={height} left={appName} windowControls={false} />
      {content}
    </div>
  );
}
