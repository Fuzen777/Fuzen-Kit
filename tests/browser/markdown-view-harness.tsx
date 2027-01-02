import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { attachTooltipHost } from "../../src/core/index.js";
import { MarkdownView } from "../../src/markdown/index.js";
import "../../src/styles/styles.css";

const params = new URLSearchParams(location.search);

function Harness() {
  const [text, setText] = useState(params.get("text") ?? "");
  useEffect(() => attachTooltipHost(), []);
  return (
    <div style={{ width: 560, margin: "90px 20px 300px", display: "flex", flexDirection: "column", gap: 20 }}>
      <MarkdownView value={text} onChange={setText} lineNumbers={params.has("numbers")} />
      <input aria-label="After" />
    </div>
  );
}

document.documentElement.dataset.theme = params.get("theme") ?? "dark";
document.body.style.background = "var(--fui-surface)";
createRoot(document.getElementById("root")!).render(<Harness />);
