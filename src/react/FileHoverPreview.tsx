import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type FocusEvent, type PointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { computeFileHoverBox, hasPageScripts, isFileHoverCard, type FileHoverBox, type FileHoverPlace } from "../core/filePreview.js";
import { FileIcon, FileMessage, FileSource, FileWebPage, kindOf, useFileContent, withPdfView, type FilePreviewSourceProps, type PreviewFile } from "./filePreviewContent.js";
import { useMotionSpeed } from "./motionSpeed.js";
import { useAnimatedPresence } from "./useAnimatedPresence.js";
import { MOTION_MARGIN_MS, MOTION_MS } from "../core/motionMs.js";

export const FILE_HOVER_DELAY_MS = 300;
/** Time to reach the next row, so the preview doesn't blink between two. */
const LEAVE_DELAY_MS = 60;
/** The last file stays until the next one is ready, but never longer than this. */
const LAST_FILE_MS = 600;
/** A file that opens this soon after the card shows is there from the start, so nothing fades or moves for it. */
const OPENS_AT_ONCE_MS = 100;
const EXIT_MS = MOTION_MS.fast;

export interface FileHover<File extends PreviewFile = PreviewFile> {
  file: File;
  /** What the preview is placed from. */
  place: FileHoverPlace;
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
    setHover({ file, place: { pointer, drawer, top, viewport: { width: window.innerWidth, height: window.innerHeight } } });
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
    if (isShown) show(file, pointer);
    else timer.current = setTimeout(() => show(file, pointer), delayMs);
  };

  const getRowProps = (file: File) => ({
    onPointerEnter: (event: PointerEvent) => enter(file, event),
    onPointerMove: (event: PointerEvent) => {
      if (resting.current) enter(file, event);
    },
    onPointerLeave: () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(hide, LEAVE_DELAY_MS);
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

/**
 * A file shown while the pointer rests on its row, without buttons. The pointer goes through it, so the list stays usable.
 * From one file to the next, the card stays where it is while it can, and the last file stays until the next one is ready.
 */
export function FileHoverPreview<File extends PreviewFile = PreviewFile>({ hover, portalTarget, ...source }: FileHoverPreviewProps<File>) {
  // Kept while it fades out.
  const [shown, setShown] = useState(hover);
  if (hover && hover !== shown) setShown(hover);
  const { mounted, closing } = useAnimatedPresence(hover !== null, EXIT_MS);
  const target = portalTarget === undefined ? (typeof document === "undefined" ? null : document.body) : portalTarget;
  if (!mounted || !shown || !target) return null;
  return createPortal(<HoverCardOfFiles {...source} hover={shown} closing={closing} />, target);
}

interface PictureSize {
  width: number;
  height: number;
}

interface Layer<File extends PreviewFile> {
  key: number;
  hover: FileHover<File>;
  /** `waiting` is out of sight while its file opens. `leaving` is under the one that fades in. */
  phase: "waiting" | "shown" | "leaving";
  picture: PictureSize | null;
  fades: boolean;
}

interface Layers<File extends PreviewFile> {
  list: readonly Layer<File>[];
  box: FileHoverBox;
  nextKey: number;
}

type LayersAction<File extends PreviewFile> =
  | { type: "point"; hover: FileHover<File> }
  /** The file can be seen. */
  | { type: "ready"; key: number; picture: PictureSize | null }
  /** The last file has stayed long enough. */
  | { type: "late"; key: number }
  | { type: "gone"; key: number };

const startLayers = <File extends PreviewFile>(hover: FileHover<File>): Layers<File> => ({
  list: [{ key: 0, hover, phase: "shown", picture: null, fades: false }],
  box: computeFileHoverBox(hover.place),
  nextKey: 1,
});

function changeLayers<File extends PreviewFile>(state: Layers<File>, action: LayersAction<File>): Layers<File> {
  const place = (layer: Layer<File>) => computeFileHoverBox({ ...layer.hover.place, picture: layer.picture, previous: state.box });

  if (action.type === "gone") return { ...state, list: state.list.filter(({ key }) => key !== action.key) };

  if (action.type === "point") {
    const { hover } = action;
    const same = state.list.find(({ phase, hover: { file } }) => phase !== "leaving" && file.id === hover.file.id);
    // Only one file waits at a time: the ones a fast pointer has crossed are forgotten.
    const list = state.list.filter((layer) => layer.phase !== "waiting" || layer === same);
    if (!same) return { ...state, nextKey: state.nextKey + 1, list: [...list, { key: state.nextKey, hover, phase: "waiting", picture: null, fades: true }] };
    const moved = { ...same, hover };
    return { ...state, list: list.map((layer) => (layer === same ? moved : layer)), box: same.phase === "shown" ? place(moved) : state.box };
  }

  const target = state.list.find(({ key }) => key === action.key);
  if (!target || (action.type === "late" && target.phase !== "waiting")) return state;
  const seen: Layer<File> = { ...target, picture: action.type === "ready" ? action.picture : target.picture, phase: target.phase === "waiting" ? "shown" : target.phase };
  return {
    ...state,
    list: state.list.map((layer) => (layer === target ? seen : target.phase === "waiting" && layer.phase === "shown" ? { ...layer, phase: "leaving" } : layer)),
    box: seen.phase === "shown" ? place(seen) : state.box,
  };
}

function HoverCardOfFiles<File extends PreviewFile>({ hover, closing, ...source }: { hover: FileHover<File>; closing: boolean } & FilePreviewSourceProps<File>) {
  const [{ list, box }, change] = useReducer(changeLayers<File>, hover, startLayers<File>);
  const [pointed, setPointed] = useState(hover);
  if (hover !== pointed) {
    setPointed(hover);
    change({ type: "point", hover });
  }
  const [isSettled, setIsSettled] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsSettled(true), OPENS_AT_ONCE_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div
      className="fui-fp-hover"
      role="tooltip"
      data-closing={closing || undefined}
      data-settled={isSettled || undefined}
      data-card={isFileHoverCard(hover.place) || undefined}
      style={{ width: box.width, height: box.height, transform: `translate(${box.left}px, ${box.top}px)` }}
    >
      {list.map((layer) => (closing && layer.phase === "waiting" ? null : <HoveredFile key={layer.key} {...source} layer={layer} isSettled={isSettled} change={change} />))}
    </div>
  );
}

function HoveredFile<File extends PreviewFile>({ layer, isSettled, change, loadContent, renderMarkdown, highlightCode, renderCustom }: { layer: Layer<File>; isSettled: boolean; change: (action: LayersAction<File>) => void } & FilePreviewSourceProps<File>) {
  const { key, phase, hover: { file } } = layer;
  const kind = kindOf(file);
  const load = useFileContent(file, loadContent);
  const [isBroken, setIsBroken] = useState(false);
  const [isDrawn, setIsDrawn] = useState(false);
  const speed = useMotionSpeed();
  const page = kind === "html" && load.status === "ready" ? load.content.text : undefined;
  const missesScripts = useMemo(() => page !== undefined && hasPageScripts(page), [page]);
  const isPicture = kind === "image" || kind === "video";
  /** Pictures and pages open by themselves once they have an address. The rest is drawn at once. */
  const opensByItself = load.status === "ready" && !isBroken && (isPicture || kind === "html" || kind === "pdf");

  const drawn = useCallback((picture: PictureSize | null = null) => {
    setIsDrawn(true);
    change({ type: "ready", key, picture });
  }, [change, key]);
  const fail = () => setIsBroken(true);

  const isReady = kind === "other" || isBroken || (load.status !== "loading" && !opensByItself);
  useEffect(() => {
    if (isReady) change({ type: "ready", key, picture: null });
  }, [isReady, change, key]);
  useEffect(() => {
    if (phase === "shown") return;
    const timer = phase === "waiting" ? setTimeout(() => change({ type: "late", key }), LAST_FILE_MS) : setTimeout(() => change({ type: "gone", key }), (MOTION_MS.exit + MOTION_MARGIN_MS) / speed);
    return () => clearTimeout(timer);
  }, [phase, change, key, speed]);

  const draw = () => {
    if (kind === "other") return <FileMessage icon={<FileIcon name="other" size={22} />} title="No Preview for This Kind of File" />;
    if (load.status === "failed" || isBroken) return <FileMessage icon={<FileIcon name="other" size={22} />} title="Couldn't Open This File" />;
    if (load.status === "loading") return null;
    const { content } = load;
    const picture = (url: string | undefined) => <img src={url} alt="" onLoad={({ currentTarget }) => drawn({ width: currentTarget.naturalWidth, height: currentTarget.naturalHeight })} onError={fail} />;
    switch (kind) {
      case "image":
        return picture(content.url);
      case "video":
        // Its first picture: a preview never plays by itself.
        return file.thumbnailUrl ? picture(file.thumbnailUrl) : (
          <video src={content.url} muted playsInline preload="metadata" onLoadedMetadata={({ currentTarget }) => drawn({ width: currentTarget.videoWidth, height: currentTarget.videoHeight })} onError={fail} />
        );
      case "audio":
        return <FileMessage icon={<FileIcon name="audio" size={22} />} title="Click to Listen" />;
      case "markdown":
        return renderMarkdown ? <div className="fui-fp-page">{renderMarkdown(content.text ?? "", file)}</div> : <FileSource text={content.text ?? ""} name={file.name} wrap highlightCode={highlightCode} />;
      case "text":
        return <FileSource text={content.text ?? ""} name={file.name} wrap highlightCode={highlightCode} />;
      case "html":
        return <FileWebPage content={content} title={file.name} inert onLoad={() => drawn()} />;
      case "custom":
        return <div className="fui-fp-custom">{renderCustom?.(file, content)}</div>;
      default:
        return <iframe className="fui-fp-frame" src={withPdfView(content.url, "toolbar=0&navpanes=0&view=FitH")} aria-label={file.name} tabIndex={-1} onLoad={() => drawn()} />;
    }
  };
  // A page may never say that it has opened, so only the time to read it counts.
  const isOpening = !isReady && !isDrawn && (load.status === "loading" || isPicture);
  const opening = useAnimatedPresence(isOpening && phase !== "waiting", isSettled ? MOTION_MS.exit : 0);

  return (
    <div className="fui-fp-hover-layer" data-kind={kind} data-phase={phase} data-fades={layer.fades || undefined} aria-hidden={phase !== "shown" || undefined}>
      <div className="fui-fp-hover-file" inert>
        {draw()}
        {opening.mounted && <div className="fui-fp-hover-opening" data-closing={opening.closing || undefined}><FileMessage icon={<span className="fui-fp-spinner" />} title="Opening…" /></div>}
      </div>
      <div className="fui-fp-hover-name">
        <strong>{file.name}</strong>
        {file.detail && <span>{file.detail}</span>}
        {missesScripts && <span>Scripts Off</span>}
      </div>
    </div>
  );
}
