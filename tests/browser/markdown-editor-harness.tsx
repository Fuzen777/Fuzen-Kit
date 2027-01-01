import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { attachTooltipHost } from "../../src/core/index.js";
import { MarkdownEditor, type MarkdownToolbar, type MentionOption } from "../../src/markdown-editor/index.js";
import "../../src/styles/styles.css";

const params = new URLSearchParams(location.search);
const PATTERN = /(?<![A-Za-z0-9._%+-])@([A-Za-z0-9]+-\d+)(?![A-Za-z0-9-])/;
const ITEMS: readonly MentionOption[] = [
  { id: "KOMA-12", label: "KOMA-12", detail: "Load backups without files", group: "This Project" },
  { id: "KOMA-34", label: "KOMA-34", detail: "Show attached files", group: "This Project" },
  { id: "TSUN-5", label: "TSUN-5", detail: "A very long title that doesn't fit beside its number at all", group: "Other Projects" },
];
const MENTIONS = { pattern: PATTERN, suggest: (query: string) => ITEMS.filter(({ id }) => id.toLowerCase().includes(query.toLowerCase())) };

declare global {
  interface Window {
    text: string;
    calls: string[];
    setText: (next: string) => void;
  }
}
window.calls = [];

function Harness() {
  const [text, setText] = useState(params.get("text") ?? "");
  useEffect(() => {
    window.text = text;
    window.setText = setText;
  }, [text]);
  useEffect(() => attachTooltipHost(), []);
  const log = (call: string) => window.calls.push(call);
  const inPanel = { height: 420, overflowY: "auto", padding: 30 } as const;
  return (
    <div style={{ width: Number(params.get("width") ?? 620), margin: "60px 20px 400px", fontFamily: "Segoe UI", ...(params.has("panel") && inPanel) }}>
      <MarkdownEditor
        value={text}
        onChange={setText}
        ariaLabel="Text"
        toolbar={(params.get("toolbar") as MarkdownToolbar | null) ?? "both"}
        singleLine={params.has("line")}
        disabled={params.has("disabled")}
        autoHeight={params.has("grows")}
        placeholder={params.get("placeholder") ?? ""}
        mentions={MENTIONS}
        onOpenMention={(id) => log(`mention ${id}`)}
        onOpenLink={(href) => log(`link ${href}`)}
        onSubmit={() => log("submit")}
        onEscape={params.has("escape") ? () => log("escape") : undefined}
        onFocus={() => log("focus")}
        onBlur={() => log("blur")}
        toolbarEnd={params.has("end") ? (editor) => <button type="button" onClick={() => editor.change((old, from) => ({ text: `${old.slice(0, from)}!${old.slice(from)}`, from: from + 1, to: from + 1 }))}>Add !</button> : undefined}
      />
      <input aria-label="After" />
    </div>
  );
}

document.documentElement.dataset.theme = params.get("theme") ?? "dark";
document.body.style.background = "var(--fui-page)";
createRoot(document.getElementById("root")!).render(<Harness />);
