import { DRAWN_CHECK_SVG } from "../core/primitives.js";
import type { FileDropzoneState } from "../react/FileDropzone.js";

const DEFAULT_UPLOAD_SVG =
  '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>';

export interface VanillaFileDropzoneOptions {
  state?: FileDropzoneState;
  fileName?: string | null;
  title?: string;
  subtitle?: string;
  iconSvg?: string;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  onDropFiles?: (files: File[]) => void;
  className?: string;
}

export interface VanillaFileDropzoneHandle {
  el: HTMLDivElement;
  update(next: Partial<VanillaFileDropzoneOptions>): void;
  destroy(): void;
}

export function createFileDropzone(
  initial: VanillaFileDropzoneOptions = {},
): VanillaFileDropzoneHandle {
  const opts: VanillaFileDropzoneOptions = { ...initial };
  let internalState: FileDropzoneState = "idle";
  let internalFileName: string | null = null;
  let dragDepth = 0;

  const el = document.createElement("div");
  const iconWrap = document.createElement("span");
  iconWrap.className = "fui-dropzone-icon";
  iconWrap.setAttribute("aria-hidden", "true");

  const titleEl = document.createElement("div");
  titleEl.className = "fui-dropzone-title";

  const subEl = document.createElement("div");
  subEl.className = "fui-dropzone-sub";

  const pillEl = document.createElement("div");
  pillEl.className = "fui-dropzone-pill fui-truncate";

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.hidden = true;

  function render(): void {
    const activeState = opts.state ?? internalState;
    const activeFileName = opts.fileName !== undefined ? opts.fileName : internalFileName;
    const disabled = Boolean(opts.disabled);
    const clickable = Boolean(opts.onDropFiles && !disabled);

    el.className = opts.className ? `fui-dropzone ${opts.className}` : "fui-dropzone";
    el.dataset.state = activeState;
    if (clickable) {
      el.setAttribute("role", "button");
      el.tabIndex = 0;
    } else {
      el.removeAttribute("role");
      el.removeAttribute("tabindex");
    }
    if (disabled) el.setAttribute("aria-disabled", "true");
    else el.removeAttribute("aria-disabled");

    fileInput.accept = opts.accept ?? "";
    fileInput.multiple = Boolean(opts.multiple);
    fileInput.disabled = disabled;

    if (activeState === "done") {
      iconWrap.innerHTML = `<span class="fui-dropzone-check">${DRAWN_CHECK_SVG}</span>`;
    } else {
      iconWrap.innerHTML = opts.iconSvg ?? DEFAULT_UPLOAD_SVG;
    }

    titleEl.textContent = opts.title ?? "Drop file here";

    const children: Node[] = [];
    if (opts.onDropFiles) children.push(fileInput);
    children.push(iconWrap, titleEl);
    if (opts.subtitle && activeState !== "done") {
      subEl.textContent = opts.subtitle;
      children.push(subEl);
    }
    if (activeState === "done" && activeFileName) {
      pillEl.textContent = activeFileName;
      children.push(pillEl);
    }
    el.replaceChildren(...children);
  }

  function handleFiles(fileList: FileList | null): void {
    if (!fileList || fileList.length === 0 || opts.disabled) return;
    const files = Array.from(fileList);
    if (opts.state === undefined) internalState = "done";
    if (opts.fileName === undefined) {
      internalFileName = files.length === 1 ? files[0]!.name : `${files.length} files`;
    }
    render();
    opts.onDropFiles?.(files);
  }

  const onDragEnter = (e: DragEvent) => {
    e.preventDefault();
    if (opts.disabled) return;
    dragDepth += 1;
    if (opts.state === undefined) {
      internalState = "over";
      render();
    }
  };
  const onDragOver = (e: DragEvent) => e.preventDefault();
  const onDragLeave = (e: DragEvent) => {
    e.preventDefault();
    if (opts.disabled) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0 && opts.state === undefined) {
      internalState = internalFileName ? "done" : "idle";
      render();
    }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    dragDepth = 0;
    if (opts.disabled) return;
    handleFiles(e.dataTransfer?.files ?? null);
  };
  const onClick = () => {
    if (opts.onDropFiles && !opts.disabled) fileInput.click();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (opts.onDropFiles && !opts.disabled && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      fileInput.click();
    }
  };
  const onInputChange = () => {
    handleFiles(fileInput.files);
    fileInput.value = "";
  };

  el.addEventListener("dragenter", onDragEnter);
  el.addEventListener("dragover", onDragOver);
  el.addEventListener("dragleave", onDragLeave);
  el.addEventListener("drop", onDrop);
  el.addEventListener("click", onClick);
  el.addEventListener("keydown", onKeyDown);
  fileInput.addEventListener("change", onInputChange);

  render();

  return {
    el,
    update(next) {
      Object.assign(opts, next);
      render();
    },
    destroy() {
      el.removeEventListener("dragenter", onDragEnter);
      el.removeEventListener("dragover", onDragOver);
      el.removeEventListener("dragleave", onDragLeave);
      el.removeEventListener("drop", onDrop);
      el.removeEventListener("click", onClick);
      el.removeEventListener("keydown", onKeyDown);
      fileInput.removeEventListener("change", onInputChange);
      el.remove();
    },
  };
}
