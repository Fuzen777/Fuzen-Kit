import { createRoot } from "react-dom/client";
import { attachTooltipHost } from "../../../src/core/index.js";
import "../../../src/styles/styles.css";
import { SetupApp } from "./SetupApp.js";
import "./setup.css";

const state = window.fuzenSetupState;
const root = document.getElementById("root");
if (state && root) {
  const { fill, fillHover, text } = state.signature;
  const style = document.documentElement.style;
  style.setProperty("--setup-fill", fill);
  style.setProperty("--setup-fill-hover", fillHover);
  style.setProperty("--setup-text", text);
  document.title = state.title;
  attachTooltipHost();
  window.addEventListener("contextmenu", (event) => event.preventDefault());
  createRoot(root).render(<SetupApp state={state} />);
}
