/*
  The desktop playground's page. Options, in the address (`--query=renderer=vanilla&layout=split`):
  - `renderer`: `react` (default) or `vanilla`
  - `layout`: `row` (default), or `split` for a piece above a sidebar and one above the content
  - `height`: the bar's height in pixels
  - `backdrop`: `mica`, `micaAlt` or `acrylic`, and `strength`: 0 to 100
  - `light`: another effect for the light theme, as apps keep one per theme
  - `theme`: `dark` or `light`
  - `part=toasts`: the transparent coordinated notification overlay window
*/
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { DEFAULT_BACKDROP_STRENGTH, ICONS, attachTooltipHost, type Backdrop, type ThemeChoice } from "../../../src/core/index.js";
import {
  ContextMenuProvider,
  useContextMenu,
  type ReactContextMenuEntry,
} from "../../../src/react/index.js";
import {
  BackdropPicker,
  ToastOverlay,
  setBackdrop,
  getOverlayNotifications,
  pushDesktopNotification,
} from "../../../src/tauri/react/index.js";
import { applyTheme, TitleBarDemo } from "../../TitleBarDemo.js";
import "../../../src/styles/styles.css";

const options = new URLSearchParams(window.location.search);
const part = options.get("part") ?? "window";
const smokeMode = options.get("smoke");

async function wait(ms: number) {
  await new Promise((resolve) => window.setTimeout(resolve, ms));
}

function waitForColorSchemeSync(timeoutMs = 60): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const query =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      query?.removeEventListener("change", finish);
      resolve();
    };
    query?.addEventListener("change", finish, { once: true });
    const timer = window.setTimeout(finish, timeoutMs);
  });
}

async function runNotificationSmoke() {
  try {
    await wait(300);
    await pushDesktopNotification({
      tone: "info",
      title: "Smoke Toast 1",
      message: "Initial overlay creation and resize.",
      coalesceKey: "smoke-a",
      coalescedMessage: "{count} rapid smoke updates.",
      ttlMs: 600,
    });
    await wait(120);
    await pushDesktopNotification({
      tone: "warning",
      title: "Smoke Toast 1",
      message: "Coalesced update with longer message body to trigger resize.",
      coalesceKey: "smoke-a",
      coalescedMessage: "{count} rapid smoke updates.",
      ttlMs: 600,
    });
    await pushDesktopNotification({
      tone: "error",
      title: "Smoke Toast 2",
      message: "Second simultaneous card verifying vertical resize and auto-dismiss.",
      ttlMs: 600,
    });

    const deadline = Date.now() + 5000;
    let emptied = false;
    while (Date.now() < deadline) {
      await wait(100);
      const active = await getOverlayNotifications();
      if (active.length === 0) {
        emptied = true;
        break;
      }
    }
    if (!emptied) {
      await invoke("smoke_finish", {
        ok: false,
        message: "Notifications did not auto-dismiss within 5s",
      });
      return;
    }

    // Re-show one live toast right before clearing/destroying to prove `clear_and_destroy` does not panic.
    await pushDesktopNotification({
      tone: "success",
      title: "Shutdown Toast",
      message: "Cleared during app exit.",
      ttlMs: 5000,
    });
    await wait(300);
    await invoke("smoke_finish", {
      ok: true,
      message: "push/coalesce/resize/auto-dismiss/clear passed",
    });
  } catch (error) {
    await invoke("smoke_finish", {
      ok: false,
      message: String(error),
    });
  }
}

type ProgressTone = "signature" | "neutral" | "success" | "warning" | "error";

const PROGRESS_TONES: readonly { id: ProgressTone; label: string }[] = [
  { id: "signature", label: "Signature" },
  { id: "neutral", label: "Neutral" },
  { id: "success", label: "Success" },
  { id: "warning", label: "Warning" },
  { id: "error", label: "Error" },
];

function SpotCheckStrip() {
  const { openContextMenu } = useContextMenu();
  const [filterActive, setFilterActive] = useState(true);
  const [progress, setProgress] = useState(50);
  const [tone, setTone] = useState<ProgressTone>("signature");

  const menuItems: ReactContextMenuEntry[] = [
    { type: "heading", label: "Quick Actions" },
    { id: "open", label: "Open Item", shortcut: "Enter", onSelect: () => {} },
    { id: "copy", label: "Copy Link", shortcut: "Ctrl+C", onSelect: () => {} },
    { type: "separator" },
    { id: "delete", label: "Delete Item", danger: true, onSelect: () => {} },
  ];

  const openMenuFromButton = (event: React.MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    openContextMenu({ x: rect.left, y: rect.bottom + 6 }, menuItems, {
      ariaLabel: "Spot-Check Actions",
    });
  };

  return (
    <section
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
        gap: 12,
        padding: "12px 16px 20px",
      }}
      onContextMenu={(event) => openContextMenu(event, menuItems, { ariaLabel: "Spot-Check Actions" })}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 10,
          padding: 14,
          borderRadius: "var(--fui-radius-lg)",
          border: "1px solid var(--fui-border)",
          background: "var(--fui-surface)",
          boxShadow: "var(--fui-card-shadow)",
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 600, color: "var(--fui-fg)" }}>
          Buttons &amp; Snug Menu
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <button
            type="button"
            className="fui-btn fui-btn-primary fui-btn-sm"
            data-tooltip="Primary Action"
          >
            Save Changes
          </button>
          <button
            type="button"
            className="fui-btn fui-btn-boxless fui-btn-sm"
            data-tooltip="Boxless Secondary Beside Primary"
          >
            Cancel
          </button>
          <button
            type="button"
            className="fui-btn fui-btn-secondary fui-btn-sm"
            data-tooltip="Standalone Soft Fill Action"
          >
            Soft Fill
          </button>
          <button
            type="button"
            className={filterActive ? "fui-btn fui-btn-active fui-btn-sm" : "fui-btn fui-btn-secondary fui-btn-sm"}
            data-active={filterActive ? "true" : undefined}
            aria-pressed={filterActive}
            data-tooltip="Toggle Active Wash"
            onClick={() => setFilterActive((value) => !value)}
          >
            Active Filter
          </button>
          <button
            type="button"
            className="fui-btn fui-btn-danger fui-btn-sm"
            data-tooltip="Destructive Action"
          >
            Delete
          </button>
          <button
            type="button"
            className="fui-btn fui-btn-secondary fui-btn-sm"
            data-tooltip="Open 1B Snug Context Menu"
            onClick={openMenuFromButton}
          >
            Open Snug Menu
          </button>
        </div>
        <div
          data-tooltip={"Frosted Glass Over Imagery\nHigh-contrast dark scrim"}
          data-tooltip-imagery="true"
          style={{
            marginTop: 2,
            padding: "10px 12px",
            borderRadius: "var(--fui-radius-md)",
            background: "linear-gradient(135deg, #2563eb 0%, #9333ea 52%, #ec4899 100%)",
            color: "#ffffff",
            fontSize: 12,
            fontWeight: 500,
            cursor: "default",
          }}
        >
          Hover for Imagery Tooltip (Right-Click Card for Snug Menu)
        </div>
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 10,
          padding: 14,
          borderRadius: "var(--fui-radius-lg)",
          border: "1px solid var(--fui-border)",
          background: "var(--fui-surface)",
          boxShadow: "var(--fui-card-shadow)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--fui-fg)" }}>
            Progress Bar (6 px)
          </span>
          <button
            type="button"
            className="fui-btn fui-btn-secondary fui-btn-xs"
            onClick={() => setProgress((value) => (value >= 100 ? 25 : value + 25))}
          >
            Step +25%
          </button>
        </div>
        <div className="fui-progress-wrap">
          <div className="fui-progress-track">
            <div
              className="fui-progress-fill"
              data-tone={tone === "signature" ? undefined : tone}
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="fui-progress-meta">
            <span>{PROGRESS_TONES.find((entry) => entry.id === tone)?.label}</span>
            <span>{progress}%</span>
          </div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {PROGRESS_TONES.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={tone === entry.id ? "fui-btn fui-btn-active fui-btn-xs" : "fui-btn fui-btn-secondary fui-btn-xs"}
              onClick={() => setTone(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>
      </div>

      <div className="fui-empty" style={{ padding: "22px 18px" }}>
        <span
          className="fui-empty-icon"
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: ICONS.info }}
        />
        <p className="fui-empty-title">No Queued Items</p>
        <p className="fui-empty-desc">Dashed 8 px well matching the revised empty state specification.</p>
      </div>
    </section>
  );
}

const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
function watchSystemDark(onChange: () => void) {
  darkQuery.addEventListener("change", onChange);
  return () => darkQuery.removeEventListener("change", onChange);
}

function Page() {
  const [theme, setTheme] = useState<ThemeChoice>((options.get("theme") as ThemeChoice | null) ?? "auto");
  const [transparency, setTransparency] = useState({
    backdrop: (options.get("backdrop") ?? "solid") as Backdrop,
    strength: Number(options.get("strength") ?? DEFAULT_BACKDROP_STRENGTH),
  });
  const systemDark = useSyncExternalStore(watchSystemDark, () => darkQuery.matches);
  const isLight = theme === "auto" ? !systemDark : theme === "light";
  const lightBackdrop = options.get("light") as Backdrop | null;
  useEffect(() => {
    void setBackdrop((isLight && lightBackdrop) || transparency.backdrop, transparency.strength);
  }, [transparency, isLight, lightBackdrop]);
  useEffect(() => {
    if (part === "window" && smokeMode === "notifications" && isTauri()) {
      void runNotificationSmoke();
    }
  }, []);
  const pickTheme = async (next: ThemeChoice) => {
    if (isTauri() && next === "auto") {
      const schemeSettled = waitForColorSchemeSync(60);
      await getCurrentWindow().setTheme(null);
      await schemeSettled;
    }
    setTheme(next);
    applyTheme(next);
    if (isTauri() && next !== "auto") {
      void getCurrentWindow().setTheme(next);
    }
  };
  return (
    <ContextMenuProvider>
      <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
        <TitleBarDemo
          renderer={options.get("renderer") === "vanilla" ? "vanilla" : "react"}
          layout={options.get("layout") === "split" ? "split" : "row"}
          height={Number(options.get("height") ?? 44)}
          theme={theme}
          onThemeChange={pickTheme}
        />
        {part === "window" && (
          <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4, background: "var(--fui-content)" }}>
            <div style={{ padding: "12px 16px 0", display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button
                type="button"
                className="fui-btn fui-btn-secondary fui-btn-sm"
                data-tooltip="Send Info Desktop Toast"
                onClick={() =>
                  void pushDesktopNotification({
                    tone: "info",
                    title: "Added to Pending",
                    message: "1 link added from playground.",
                    coalesceKey: "demo-link",
                    coalescedMessage: "{count} links added from playground.",
                    target: { id: "pending", label: "Pending" },
                  })
                }
              >
                Send Desktop Toast
              </button>
              <button
                type="button"
                className="fui-btn fui-btn-danger fui-btn-sm"
                data-tooltip="Send Error Desktop Toast"
                onClick={() =>
                  void pushDesktopNotification({
                    tone: "error",
                    title: "Script Failed",
                    message: "Exited with code 2 after 6 s.",
                    target: { id: "runs", label: "Runs" },
                  })
                }
              >
                Send Error Toast
              </button>
            </div>
            <div style={{ padding: "12px 16px 0" }}>
              <BackdropPicker {...transparency} onChange={setTransparency} />
            </div>
            <SpotCheckStrip />
          </div>
        )}
      </div>
    </ContextMenuProvider>
  );
}

const firstTheme = (options.get("theme") as ThemeChoice | null) ?? "auto";
applyTheme(firstTheme);
if (isTauri() && part === "window" && firstTheme !== "auto") void getCurrentWindow().setTheme(firstTheme);
if (part === "toasts") {
  document.documentElement.style.background = "transparent";
  document.body.style.background = "transparent";
  document.body.style.margin = "0";
  createRoot(document.getElementById("root")!).render(<ToastOverlay />);
} else {
  attachTooltipHost();
  createRoot(document.getElementById("root")!).render(
    part === "window" || part === "bar" ? (
      <Page />
    ) : (
      <p style={{ margin: 0, padding: 16, color: "var(--fui-fg-muted)" }}>{part}</p>
    ),
  );
}
