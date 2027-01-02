import { useEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type PointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { computeFileHoverBox, hasPageScripts, type FileHoverBox } from "../core/filePreview.js";
import { FileIcon, FileMessage, FileSource, FileWebPage, kindOf, useFileContent, withPdfView, type FilePreviewSourceProps, type PreviewFile } from "./filePreviewContent.js";
import { useAnimatedPresence } from "./useAnimatedPresence.js";
import { MOTION_MS } from "../core/motionMs.js";

export const FILE_HOVER_DELAY_MS = 300;
/** Once one shows, the next comes sooner, but not for every row a fast pointer crosses. */
const NEXT_FILE_DELAY_MS = 60;
const EXIT_MS = MOTION_MS.fast;

export interface FileHover<File extends PreviewFile = PreviewFile> {
  file: File;
  box: FileHoverBox;
}

export interface UseFileHoverOptions {
  /** Turn off while the previewer is open (default `true`). */
  enabled?: boolean;
  delayMs?: number;
  /** The drawer that holds the list. The preview then fills the space beside it. */
  drawerRef?: RefObject<HTMLElement | null>;
}

/**
 * Watches the rows of a list of files. Spread `getRowProps(file)` on each row, and give `hover` to `FileHoverPreview`.
 * Touch never shows a preview, since a tap opens the file.
 */
export function useFileHover<File extends PreviewFile = PreviewFile>({ enabled = true, delayMs = FILE_HOVER_DELAY_MS, drawerRef }: UseFileHoverOptions = {}) {
  const [hover, setHover] = useState<FileHover<File> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Where the pointer was when the previewer closed over a row. That row waits until the pointer really moves. */
  const resting = useRef<{ x: number; y: number } | "unknown" | null>(null);
  const shown = enabled ? hover : null;
  const isShown = shown !== null;

  const hide = () => {
    clearTimeout(timer.current);
    setHover(null);
  };
  const show = (file: File, pointer: { x: number; y: number }) => {
    const drawer = drawerRef?.current?.getBoundingClientRect() ?? null;
    const top = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--fui-window-top")) || 0;
    setHover({ file, box: computeFileHoverBox({ pointer, drawer, top, viewport: { width: window.innerWidth, height: window.innerHeight } }) });
  };

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (enabled) return;
    return () => {
      resting.current = "unknown";
    };
  }, [enabled]);
  useEffect(() => {
    if (!isShown) return;
    const dismiss = () => {
      clearTimeout(timer.current);
      setHover(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("blur", dismiss);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("blur", dismiss);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isShown]);

  const enter = (file: File, event: PointerEvent) => {
    if (!enabled || event.pointerType === "touch") return;
    const pointer = { x: event.clientX, y: event.clientY };
    if (resting.current === "unknown" || (resting.current?.x === pointer.x && resting.current.y === pointer.y)) {
      resting.current = pointer;
      return;
    }
    resting.current = null;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => show(file, pointer), isShown ? NEXT_FILE_DELAY_MS : delayMs);
  };

  const getRowProps = (file: File) => ({
    onPointerEnter: (event: PointerEvent) => enter(file, event),
    onPointerMove: (event: PointerEvent) => {
      if (resting.current) enter(file, event);
    },
    onPointerLeave: () => {
      clearTimeout(timer.current);
      // Time to reach the next row, so the preview doesn't blink between two.
      timer.current = setTimeout(hide, NEXT_FILE_DELAY_MS);
    },
    onPointerDown: hide,
    onFocus: (event: FocusEvent<HTMLElement>) => {
      if (!enabled || !event.target.matches(":focus-visible")) return;
      // The previewer gives the keyboard back to the row it was opened from: the user has just seen that file.
      if (event.relatedTarget?.closest(".fui-fp")) return;
      const row = event.currentTarget.getBoundingClientRect();
      clearTimeout(timer.current);
      show(file, { x: row.x + Math.min(row.width / 2, 120), y: row.y + row.height / 2 });
    },
    onBlur: hide,
  });

  return { hover: shown, hide, getRowProps };
}

export interface FileHoverPreviewProps<File extends PreviewFile = PreviewFile> extends FilePreviewSourceProps<File> {
  /** From `useFileHover`. */
  hover: FileHover<File> | null;
  portalTarget?: Element | null;
}

/** A file shown while the pointer rests on its row, without buttons. The pointer goes through it, so the list stays usable. */
export function FileHoverPreview<File extends PreviewFile = PreviewFile>({ hover, portalTarget, ...source }: FileHoverPreviewProps<File>) {
  // Kept while it fades out.
  const [shown, setShown] = useState(hover);
  if (hover && hover !== shown) setShown(hover);
  const { mounted, closing } = useAnimatedPresence(hover !== null, EXIT_MS);
  const target = portalTarget === undefined ? (typeof document === "undefined" ? null : document.body) : portalTarget;
  if (!mounted || !shown || !target) return null;
  return createPortal(<HoveredFile {...source} {...shown} closing={closing} />, target);
}

function HoveredFile<File extends PreviewFile>({ file, box, closing, loadContent, renderMarkdown, highlightCode, renderCustom }: FileHover<File> & FilePreviewSourceProps<File> & { closing: boolean }) {
  const kind = kindOf(file);
  const load = useFileContent(file, loadContent);
  const [brokenId, setBrokenId] = useState<string | null>(null);
  const fail = () => setBrokenId(file.id);
  const page = kind === "html" && load.status === "ready" ? load.content.text : undefined;
  const missesScripts = useMemo(() => page !== undefined && hasPageScripts(page), [page]);

  const draw = () => {
    if (kind === "other") return <FileMessage icon={<FileIcon name="other" size={22} />} title="No Preview for This Kind of File" />;
    if (load.status === "failed" || brokenId === file.id) return <FileMessage icon={<FileIcon name="other" size={22} />} title="Couldn't Open This File" />;
    if (load.status === "loading") return <FileMessage icon={<span className="fui-fp-spinner" />} title="Opening…" />;
    const { content } = load;
    switch (kind) {
      case "image":
        return <img src={content.url} alt="" onError={fail} />;
      case "video":
        // Its first picture: a preview never plays by itself.
        return file.thumbnailUrl ? <img src={file.thumbnailUrl} alt="" /> : <video src={content.url} muted playsInline preload="metadata" onError={fail} />;
      case "audio":
        return <FileMessage icon={<FileIcon name="audio" size={22} />} title="Click to Listen" />;
      case "markdown":
        return renderMarkdown ? <div className="fui-fp-page">{renderMarkdown(content.text ?? "", file)}</div> : <FileSource text={content.text ?? ""} name={file.name} wrap highlightCode={highlightCode} />;
      case "text":
        return <FileSource text={content.text ?? ""} name={file.name} wrap highlightCode={highlightCode} />;
      case "html":
        return <FileWebPage content={content} title={file.name} inert />;
      case "custom":
        return <div className="fui-fp-custom">{renderCustom?.(file, content)}</div>;
      default:
        return <iframe className="fui-fp-frame" src={withPdfView(content.url, "toolbar=0&navpanes=0&view=FitH")} aria-label={file.name} tabIndex={-1} />;
    }
  };

  return (
    <div className="fui-fp-hover" role="tooltip" data-kind={kind} data-closing={closing || undefined} style={box as CSSProperties}>
      <div className="fui-fp-hover-file" inert>{draw()}</div>
      <div className="fui-fp-hover-name">
        <strong>{file.name}</strong>
        {file.detail && <span>{file.detail}</span>}
        {missesScripts && <span>Scripts Off</span>}
      </div>
    </div>
  );
}
