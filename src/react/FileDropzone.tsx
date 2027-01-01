import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { DRAWN_CHECK_SVG } from "../core/primitives.js";

export type FileDropzoneState = "idle" | "over" | "done";

export interface FileDropzoneProps {
  /** Optional controlled state (ideal for Tauri v2 `onDragDropEvent`). */
  state?: FileDropzoneState;
  /** File name shown inside the blur-faded filename pill when `state === "done"`. */
  fileName?: string | null;
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  /** Fired on native DOM file drop or click-to-browse selection. */
  onDropFiles?: (files: File[]) => void;
  className?: string;
}

const DEFAULT_UPLOAD_ICON = (
  <svg
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 16V4" />
    <path d="m7 9 5-5 5 5" />
    <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
  </svg>
);

/**
 * Shared Magnetic Spring file dropzone (`scale 1.022`, `-4 px` icon float, zero pulsing halo)
 * with `520 ms` drawn green check and blur-faded filename pill.
 * Supports both native DOM drag-and-drop and controlled `state`/`fileName` for Tauri v2.
 */
export function FileDropzone({
  state: controlledState,
  fileName: controlledFileName,
  title = "Drop file here",
  subtitle,
  icon,
  accept,
  multiple = false,
  disabled = false,
  onDropFiles,
  className,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const [internalState, setInternalState] = useState<FileDropzoneState>("idle");
  const [internalFileName, setInternalFileName] = useState<string | null>(null);

  const activeState = controlledState ?? internalState;
  const activeFileName = controlledFileName !== undefined ? controlledFileName : internalFileName;

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || disabled) return;
    const files = Array.from(fileList);
    if (controlledState === undefined) setInternalState("done");
    if (controlledFileName === undefined) {
      setInternalFileName(files.length === 1 ? files[0]!.name : `${files.length} files`);
    }
    onDropFiles?.(files);
  };

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (disabled) return;
    dragDepthRef.current += 1;
    if (controlledState === undefined) setInternalState("over");
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (disabled) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0 && controlledState === undefined) {
      setInternalState(internalFileName ? "done" : "idle");
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepthRef.current = 0;
    if (disabled) return;
    handleFiles(event.dataTransfer.files);
  };

  const clickable = Boolean(onDropFiles && !disabled);

  return (
    <div
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-disabled={disabled || undefined}
      data-state={activeState}
      className={className ? `fui-dropzone ${className}` : "fui-dropzone"}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={() => {
        if (clickable) inputRef.current?.click();
      }}
      onKeyDown={(event) => {
        if (!clickable) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          inputRef.current?.click();
        }
      }}
    >
      {onDropFiles && (
        <input
          ref={inputRef}
          type="file"
          hidden
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          onChange={(event) => {
            handleFiles(event.target.files);
            event.target.value = "";
          }}
        />
      )}
      <span className="fui-dropzone-icon" aria-hidden="true">
        {activeState === "done" ? (
          <span
            className="fui-dropzone-check"
            dangerouslySetInnerHTML={{ __html: DRAWN_CHECK_SVG }}
          />
        ) : (
          (icon ?? DEFAULT_UPLOAD_ICON)
        )}
      </span>
      <div className="fui-dropzone-title">{title}</div>
      {subtitle !== undefined && subtitle !== null && activeState !== "done" && (
        <div className="fui-dropzone-sub">{subtitle}</div>
      )}
      {activeState === "done" && activeFileName && (
        <div className="fui-dropzone-pill fui-truncate">{activeFileName}</div>
      )}
    </div>
  );
}
