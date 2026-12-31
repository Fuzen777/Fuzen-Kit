import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import "../../src/styles/styles.css";
import { attachTooltipHost } from "../../src/core/tooltip.js";
import { Button, ConfirmDialog, Input, Modal } from "../../src/react/index.js";
import { createModal } from "../../src/vanilla/modal.js";

attachTooltipHost();
const params = new URLSearchParams(window.location.search);
const sheetBelow = params.has("below") ? Number(params.get("below")) : undefined;
const lines = Array.from({ length: Number(params.get("lines") ?? 3) }, (_, index) => `Line ${index + 1}`);

/** An editor that asks before it discards what was typed. */
function App() {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [name, setName] = useState("");
  const close = () => {
    if (name) setAsking(true);
    else setOpen(false);
  };
  return (
    <>
      <Button data-tooltip="Opens the editor" onClick={() => setOpen(true)}>
        Open Editor
      </Button>
      <Modal
        open={open}
        onClose={close}
        title="Edit Entry"
        sheetBelow={sheetBelow}
        autoFocus={false}
        footer={<Button variant="primary">Save</Button>}
      >
        <Input aria-label="Name" value={name} onChange={(event) => setName(event.target.value)} />
        <input type="range" aria-label="Amount" style={{ width: "100%" }} />
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </Modal>
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          setName("");
          setOpen(false);
        }}
        title="Discard Changes?"
        message="What you typed will be lost."
        confirmLabel="Discard"
        sheetBelow={sheetBelow}
        danger
      />
    </>
  );
}

if (params.get("renderer") === "vanilla") {
  const modal = createModal({ title: "Edit Entry", body: "Line 1", sheetBelow, autoFocus: false });
  const button = document.createElement("button");
  button.textContent = "Open Editor";
  button.addEventListener("click", modal.open);
  document.getElementById("root")!.append(button);
} else {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
