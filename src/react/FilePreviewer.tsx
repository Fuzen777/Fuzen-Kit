import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { FITTED_PICTURE, getAdjacentFileIndex, hasPageScripts, keepPictureInFrame, zoomPicture, type PictureView } from "../core/filePreview.js";
import { acquireModalRecede, trapFocusInContainer } from "../core/modal.js";
import { isReducedMotionActive } from "../core/primitives.js";
import { attachTooltipHost } from "../core/tooltip.js";
import { Button } from "./Button.js";
import { CopyButton } from "./CopyButton.js";
import {
  FileIcon,
  FileMessage,
  FileSource,
  FileWebPage,
  kindOf,
  useFileContent,
  withPdfView,
  type FilePreviewContent,
  type FilePreviewSourceProps,
  type PreviewFile,
} from "./filePreviewContent.js";
import { SegmentedControl } from "./SegmentedControl.js";
import { useAnimatedPresence } from "./useAnimatedPresence.js";
import { useBlurBehind } from "./useBlurBehind.js";
import { useModalLayer } from "./useModalLayer.js";
import { MOTION_MARGIN_MS, MOTION_MS } from "../core/motionMs.js";

const EXIT_MS = MOTION_MS["dialog-out"] + MOTION_MARGIN_MS;
/** Controls fade once the pointer has been still this long. */
const STILL_MS = 2000;
/** Least time between two files with the wheel, so one flick of a touchpad doesn't run through them all. */
const WHEEL_STEP_MS = 220;
const WHEEL_STEP_PX = 40;
const KEY_ZOOM = 1.25;

export interface FilePreviewerProps<File extends PreviewFile = PreviewFile> extends FilePreviewSourceProps<File> {
  files: readonly File[];
  /** The file shown, or `null` while closed. */
  currentId: string | null;
  onChange: (id: string) => void;
  onClose: () => void;
  /** Shows Open in Default App. */
  onOpenExternal?: (file: File) => void;
  /** Shows Show in Folder. */
  onShowInFolder?: (file: File) => void;
  /** The app's own buttons, before Open in Default App. */
  renderActions?: (file: File) => ReactNode;
  /** The last file goes back to the first (default `true`). */
  loop?: boolean;
  /** Room left for the title bar, which stays usable. By default, the height of Fuzen-Kit's own `TitleBar`, if the window has one. */
  top?: string;
  portalTarget?: Element | null;
  className?: string;
}

/**
 * Files over the dimmed app: pictures, video and audio without a frame, documents on a floating sheet. The arrow keys,
 * the wheel and the whole edges go from one to the next. The app reads the files and opens them outside.
 */
export function FilePreviewer<File extends PreviewFile = PreviewFile>({ files, currentId, portalTarget, ...rest }: FilePreviewerProps<File>) {
  const index = files.findIndex((file) => file.id === currentId);
  // Kept while it closes, so the file fades out instead of vanishing.
  const [shown, setShown] = useState<{ files: readonly File[]; index: number } | null>(null);
  if (index >= 0 && (shown?.files !== files || shown.index !== index)) setShown({ files, index });
  const open = index >= 0;
  const { mounted, closing } = useAnimatedPresence(open, EXIT_MS);

  const target = portalTarget === undefined ? (typeof document === "undefined" ? null : document.body) : portalTarget;
  if (!mounted || !shown || !target) return null;
  return createPortal(<PreviewerWindow {...rest} files={shown.files} index={shown.index} open={open} closing={closing} />, target);
}

interface PreviewerWindowProps<File extends PreviewFile> extends Omit<FilePreviewerProps<File>, "currentId" | "portalTarget"> {
  index: number;
  open: boolean;
  closing: boolean;
}

/** What belongs to one file, and starts over with the next. */
interface FileView {
  id: string;
  picture: PictureView;
  /** Scale at which one pixel of the picture is one of the window's. */
  actualScale: number;
  isSource: boolean;
  isBroken: boolean;
  attempt: number;
}

const startView = (id: string): FileView => ({ id, picture: FITTED_PICTURE, actualScale: 1, isSource: false, isBroken: false, attempt: 0 });

function PreviewerWindow<File extends PreviewFile>({
  files,
  index,
  open,
  closing,
  onChange,
  onClose,
  loadContent,
  renderMarkdown,
  highlightCode,
  renderCustom,
  onOpenExternal,
  onShowInFolder,
  renderActions,
  loop = true,
  top = "var(--fui-window-top, 0px)",
  className,
}: PreviewerWindowProps<File>) {
  const file = files[index];
  const kind = kindOf(file);
  const rootRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLElement>(null);
  const pictureRef = useRef<HTMLImageElement>(null);
  const layerRef = useModalLayer(open);
  const overPage = useBlurBehind(open, rootRef, "page");
  const [view, setView] = useState(() => startView(file.id));
  const [direction, setDirection] = useState(0);
  const [isGrid, setIsGrid] = useState(false);
  const [wraps, setWraps] = useState(true);
  const [isStill, setIsStill] = useState(false);
  if (view.id !== file.id) setView(startView(file.id));

  const load = useFileContent(file, loadContent, view.attempt);
  const content: FilePreviewContent | null = load.status === "ready" ? load.content : null;
  const isBroken = view.isBroken || load.status === "failed";
  const isReady = content !== null && !isBroken;
  const change = (next: Partial<FileView>) => setView((current) => (current.id === file.id ? { ...current, ...next } : current));

  const pictures = files.filter((other) => kindOf(other) === "image" && other.thumbnailUrl);
  const hasGrid = kind === "image" && pictures.length > 1;
  const showsGrid = isGrid && hasGrid;
  const isPicture = isReady && kind === "image" && !showsGrid;
  const hasText = isReady && content.text !== undefined;
  const hasPage = hasText && (kind === "html" || (kind === "markdown" && renderMarkdown !== undefined));
  const showsSource = hasText && !showsGrid && (kind === "text" || ((kind === "markdown" || kind === "html") && (!hasPage || view.isSource)));

  const text = hasText ? content.text : undefined;
  const hasScripts = useMemo(() => kind === "html" && text !== undefined && hasPageScripts(text), [kind, text]);
  const isCut = isReady && content.truncated && !showsGrid;
  const missesScripts = hasScripts && !showsSource;

  const show = (next: number, step: number) => {
    setDirection(step);
    setIsGrid(false);
    if (next !== index) onChange(files[next].id);
  };
  const go = (step: -1 | 1) => {
    const next = getAdjacentFileIndex(index, step, files.length, loop);
    if (next !== null) show(next, step);
  };

  /** From the middle of the picture's frame, as `zoomPicture` counts. */
  const pointFrom = (clientX: number, clientY: number) => {
    const frame = pictureRef.current?.parentElement?.getBoundingClientRect();
    return frame ? { x: clientX - frame.x - frame.width / 2, y: clientY - frame.y - frame.height / 2 } : undefined;
  };
  const setPicture = (next: PictureView) => {
    const picture = pictureRef.current;
    const frame = picture?.parentElement;
    if (!picture || !frame) return;
    change({ picture: keepPictureInFrame(next, { width: picture.offsetWidth, height: picture.offsetHeight }, { width: frame.clientWidth, height: frame.clientHeight }) });
  };
  const zoomTo = (scale: number, point?: { x: number; y: number }) => setPicture(zoomPicture(view.picture, scale, point));
  const isZoomed = view.picture.scale > 1;
  const isLargerThanWindow = view.actualScale > 1.02;
  const toggleZoom = (point?: { x: number; y: number }) => zoomTo(isZoomed ? 1 : isLargerThanWindow ? view.actualScale : 2, point);

  const onKeyDown = (event: KeyboardEvent) => {
    const root = rootRef.current;
    if (!root || !layerRef.current?.isTop() || event.defaultPrevented) return;
    setIsStill(false);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (showsGrid) setIsGrid(false);
      else onClose();
      return;
    }
    trapFocusInContainer(event, root);
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.closest("input, textarea, select, video, audio, [contenteditable='true']")) return;
    const scroller = target?.closest<HTMLElement>(".fui-scroll");
    const isScrolledSideways = scroller && !stripRef.current?.contains(scroller) && scroller.scrollWidth > scroller.clientWidth + 1;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      if (isScrolledSideways) return;
      event.preventDefault();
      go(event.key === "ArrowLeft" ? -1 : 1);
    } else if (isPicture && (event.key === "+" || event.key === "=")) zoomTo(view.picture.scale * KEY_ZOOM);
    else if (isPicture && event.key === "-") zoomTo(view.picture.scale / KEY_ZOOM);
    else if (isPicture && event.key === "0") zoomTo(1);
  };

  const wheel = useRef({ moved: 0, steppedAt: 0 });
  const onWheel = (event: WheelEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    // Over the other files, the wheel always goes through them: when they all fit, there is nothing to scroll.
    const isOverOthers = stripRef.current?.contains(target) ?? false;
    if (isOverOthers && Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    if (event.ctrlKey && isPicture && !isOverOthers) {
      event.preventDefault();
      zoomTo(view.picture.scale * Math.exp(-event.deltaY / 400), pointFrom(event.clientX, event.clientY));
      return;
    }
    if (event.ctrlKey || (!isOverOthers && target.closest(".fui-scroll"))) return;
    // The page behind must not scroll.
    event.preventDefault();
    if (showsGrid || (!isOverOthers && kind !== "image" && kind !== "video" && kind !== "audio")) return;
    const now = performance.now();
    const state = wheel.current;
    if (now - state.steppedAt < WHEEL_STEP_MS) return;
    state.moved = Math.sign(state.moved) === Math.sign(event.deltaY) ? state.moved + event.deltaY : event.deltaY;
    // A mouse that counts in lines moves by 3 at a time.
    if (event.deltaMode === 0 && Math.abs(state.moved) < WHEEL_STEP_PX) return;
    state.moved = 0;
    state.steppedAt = now;
    go(event.deltaY > 0 ? 1 : -1);
  };

  const latest = useRef({ onKeyDown, onWheel });
  useEffect(() => {
    latest.current = { onKeyDown, onWheel };
  });

  useEffect(() => {
    const root = rootRef.current;
    if (!open || !root) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root.focus({ preventScroll: true });
    const releaseRecede = acquireModalRecede();
    const detachTooltips = attachTooltipHost(root);
    const handleKey = (event: KeyboardEvent) => latest.current.onKeyDown(event);
    // React's own wheel listener can't stop the page from scrolling.
    const handleWheel = (event: WheelEvent) => latest.current.onWheel(event);
    document.addEventListener("keydown", handleKey);
    root.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      document.removeEventListener("keydown", handleKey);
      root.removeEventListener("wheel", handleWheel);
      detachTooltips();
      releaseRecede();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    const strip = stripRef.current;
    const current = strip?.querySelector<HTMLElement>("[aria-current]");
    if (!strip || !current) return;
    strip.scrollTo?.({ left: current.offsetLeft - (strip.clientWidth - current.offsetWidth) / 2, behavior: isReducedMotionActive(strip) ? "auto" : "smooth" });
  }, [index, files.length]);

  const stillTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastPoint = useRef({ x: -1, y: -1 });
  const waitForStill = () => {
    clearTimeout(stillTimer.current);
    stillTimer.current = setTimeout(() => {
      const isUsed = rootRef.current?.querySelector(".fui-fp-bar > :hover, .fui-fp-others:hover, .fui-fp-bar :focus-visible, .fui-fp-others :focus-visible");
      if (isUsed) waitForStill();
      else setIsStill(true);
    }, STILL_MS);
  };
  const wake = (event: PointerEvent) => {
    // A page or a PDF keeps the keyboard once clicked. Moving off it gives it back.
    if (document.activeElement?.tagName === "IFRAME") rootRef.current?.focus({ preventScroll: true });
    // The browser also sends this when something moves under a pointer that doesn't.
    if (event.clientX === lastPoint.current.x && event.clientY === lastPoint.current.y) return;
    lastPoint.current = { x: event.clientX, y: event.clientY };
    setIsStill(false);
    if (event.pointerType === "mouse") waitForStill();
  };
  useEffect(() => () => clearTimeout(stillTimer.current), []);

  // A press that started on the file, such as a text selection, must not close it where it ends.
  const pressedOutside = useRef(false);
  const isOutside = (event: MouseEvent | PointerEvent) => event.target instanceof HTMLElement && event.target.dataset.fpOutside !== undefined;
  const handleClick = (event: MouseEvent) => {
    // Page and Source would keep the arrow keys for themselves. With the keyboard alone, they do.
    if (event.detail > 0 && event.target instanceof Element && event.target.closest(".fui-fp-bar [role='radio']")) rootRef.current?.focus({ preventScroll: true });
    if (pressedOutside.current && isOutside(event)) onClose();
  };

  const outsideButtons = (
    <>
      {onShowInFolder && <Button size="sm" variant="secondary" onClick={() => onShowInFolder(file)}>Show in Folder</Button>}
      {onOpenExternal && <Button size="sm" variant="primary" onClick={() => onOpenExternal(file)}>Open in Default App</Button>}
    </>
  );
  const fail = () => change({ isBroken: true });

  let layout: "media" | "sheet" | "message" | "grid" = "sheet";
  let body: ReactNode;
  if (showsGrid) {
    layout = "grid";
    body = (
      <div className="fui-fp-grid fui-scroll" data-fp-outside="">
        {pictures.map((other) => (
          <button key={other.id} type="button" aria-label={other.name} aria-current={other === file || undefined} onClick={() => show(files.indexOf(other), 0)}>
            <img src={other.thumbnailUrl} alt="" loading="lazy" decoding="async" />
          </button>
        ))}
      </div>
    );
  } else if (kind === "other") {
    layout = "message";
    body = (
      <FileMessage icon={<FileIcon name="other" size={24} />} title="No Preview for This Kind of File" actions={outsideButtons}>
        {onOpenExternal ? "Open it in its own app instead." : null}
      </FileMessage>
    );
  } else if (isBroken) {
    layout = "message";
    body = (
      <FileMessage
        icon={<FileIcon name="other" size={24} />}
        title="Couldn't Open This File"
        actions={<><Button size="sm" variant="secondary" onClick={() => change({ isBroken: false, attempt: view.attempt + 1 })}>Try Again</Button>{outsideButtons}</>}
      >
        {(load.status === "failed" && load.message) || "It may be damaged, or in a format that can't be shown here."}
      </FileMessage>
    );
  } else if (!content) {
    layout = "message";
    body = <FileMessage icon={<span className="fui-fp-spinner" />} title="Opening…" />;
  } else if (kind === "image") {
    layout = "media";
    body = (
      <Picture
        ref={pictureRef}
        url={content.url}
        name={file.name}
        view={view.picture}
        onLoad={(picture) => change({ actualScale: picture.offsetWidth > 0 ? picture.naturalWidth / picture.offsetWidth : 1 })}
        onError={fail}
        onMove={setPicture}
        onDoubleClick={(event) => toggleZoom(pointFrom(event.clientX, event.clientY))}
      />
    );
  } else if (kind === "video") {
    layout = "media";
    body = <video src={content.url} controls autoPlay playsInline aria-label={file.name} onError={fail} />;
  } else if (kind === "audio") {
    layout = "message";
    body = (
      <FileMessage icon={<FileIcon name="audio" size={24} />} title={file.name}>
        <audio src={content.url} controls autoPlay aria-label={file.name} onError={fail} />
      </FileMessage>
    );
  } else if (kind === "custom") {
    body = <div className="fui-fp-custom fui-scroll">{renderCustom?.(file, content)}</div>;
  } else if (showsSource) {
    body = <FileSource text={content.text ?? ""} name={file.name} wrap={wraps} highlightCode={highlightCode} />;
  } else if (kind === "markdown") {
    body = <div className="fui-fp-page fui-scroll" tabIndex={0} role="region" aria-label={file.name}><div>{renderMarkdown?.(content.text ?? "", file)}</div></div>;
  } else if (kind === "html") {
    body = <FileWebPage content={content} title={file.name} />;
  } else {
    body = <iframe className="fui-fp-frame" src={withPdfView(content.url, "navpanes=0")} aria-label={file.name} />;
  }

  const hasSteps = files.length > 1;
  const canStep = (step: -1 | 1) => getAdjacentFileIndex(index, step, files.length, loop) !== null;
  const hasOutsideTools = Boolean(onOpenExternal || onShowInFolder);

  return (
    <div
      ref={rootRef}
      className={`fui-fp${overPage}${className ? ` ${className}` : ""}`}
      role={closing ? undefined : "dialog"}
      aria-modal={closing ? undefined : "true"}
      aria-hidden={closing || undefined}
      aria-label={closing ? undefined : file.name}
      tabIndex={-1}
      data-layout={layout}
      data-kind={kind}
      data-closing={closing || undefined}
      data-still={isStill || undefined}
      data-zoomed={(isPicture && isZoomed) || undefined}
      data-alone={!hasSteps || undefined}
      style={{ top }}
      onPointerMove={wake}
      onPointerDown={(event) => {
        setIsStill(false);
        pressedOutside.current = isOutside(event);
      }}
      onClick={handleClick}
    >
      <div className="fui-fp-stage" data-fp-outside="">
        <div
          key={`${file.id}${showsGrid ? ":grid" : ""}`}
          className="fui-fp-body"
          data-fp-outside=""
          data-step={direction || undefined}
          style={{ "--fui-fp-step": direction } as CSSProperties}
        >
          {isCut || missesScripts ? (
            <div className="fui-fp-sheet">
              {isCut && <p className="fui-fp-notice" data-tone="warning">Only the start of this file is shown.</p>}
              {missesScripts && (
                <div className="fui-fp-notice">
                  <span>Scripts are off in previews, so parts of this page may be missing.</span>
                  {onOpenExternal && <Button size="sm" variant="secondary" onClick={() => onOpenExternal(file)}>Open in Default App</Button>}
                </div>
              )}
              {body}
            </div>
          ) : layout === "sheet" ? <div className="fui-fp-sheet">{body}</div> : body}
        </div>
        {hasSteps && !showsGrid && ([-1, 1] as const).map((step) => canStep(step) && (
          <button key={step} type="button" className="fui-fp-edge" data-side={step < 0 ? "left" : "right"} aria-label={step < 0 ? "Previous File" : "Next File"} onClick={() => go(step)}>
            <FileIcon name={step < 0 ? "left" : "right"} size={22} />
          </button>
        ))}
        <header className="fui-fp-bar">
          <div className="fui-fp-name">
            <strong className="fui-truncate">{file.name}</strong>
            {file.detail && <span>{file.detail}</span>}
          </div>
          <div className="fui-fp-tools">
            {hasSteps && (
              <>
                <Button className="fui-fp-step" variant="ghost" size="icon-sm" tooltip="Previous File" disabled={!canStep(-1)} onClick={() => go(-1)}><FileIcon name="left" /></Button>
                <span className="fui-fp-count">{index + 1} / {files.length}</span>
                <Button className="fui-fp-step" variant="ghost" size="icon-sm" tooltip="Next File" disabled={!canStep(1)} onClick={() => go(1)}><FileIcon name="right" /></Button>
              </>
            )}
            {isPicture && (
              <Button variant="ghost" size="icon-sm" tooltip={isZoomed ? "Fit to Window" : isLargerThanWindow ? "Actual Size" : "Zoom In"} onClick={() => toggleZoom()}>
                <FileIcon name={isZoomed ? "fit" : "actual"} />
              </Button>
            )}
            {hasGrid && !isBroken && (
              <Button variant="ghost" size="icon-sm" tooltip="All Pictures" active={showsGrid} onClick={() => setIsGrid(!showsGrid)}><FileIcon name="grid" /></Button>
            )}
            {hasPage && (
              <SegmentedControl
                size="sm"
                ariaLabel="View"
                value={view.isSource ? "source" : "page"}
                onChange={(next) => change({ isSource: next === "source" })}
                options={[{ value: "page", label: "Page" }, { value: "source", label: "Source" }]}
              />
            )}
            {showsSource && (
              <Button variant="ghost" size="icon-sm" tooltip="Wrap Lines" active={wraps} onClick={() => setWraps(!wraps)}><FileIcon name="wrap" /></Button>
            )}
            {hasText && <CopyButton variant="ghost" size="sm" iconOnly tooltip="Copy Text" value={content.text} />}
            {renderActions?.(file)}
            {onOpenExternal && (
              <Button variant="ghost" size="icon-sm" tooltip="Open in Default App" onClick={() => onOpenExternal(file)}><FileIcon name="open" /></Button>
            )}
            {onShowInFolder && (
              <Button variant="ghost" size="icon-sm" tooltip="Show in Folder" onClick={() => onShowInFolder(file)}><FileIcon name="folder" /></Button>
            )}
            {(hasOutsideTools || hasSteps) && <i aria-hidden="true" />}
            <Button variant="ghost" size="icon-sm" tooltip="Close" onClick={onClose}><FileIcon name="close" /></Button>
          </div>
        </header>
        {hasSteps && !showsGrid && (
          <nav ref={stripRef} className="fui-fp-others fui-scroll" aria-label="Files">
            {files.map((other, position) => (
              <button
                key={other.id}
                type="button"
                aria-label={other.name}
                aria-current={position === index || undefined}
                data-tooltip={other.name}
                // The arrow keys already go through the files, so Tab only stops once here.
                tabIndex={position === index ? 0 : -1}
                onClick={() => show(position, Math.sign(position - index))}
              >
                {other.thumbnailUrl ? <img src={other.thumbnailUrl} alt="" loading="lazy" decoding="async" /> : <FileIcon name={kindOf(other)} size={16} />}
              </button>
            ))}
          </nav>
        )}
      </div>
    </div>
  );
}

interface PictureProps {
  ref: React.Ref<HTMLImageElement>;
  url: string | undefined;
  name: string;
  view: PictureView;
  onLoad: (picture: HTMLImageElement) => void;
  onError: () => void;
  onMove: (view: PictureView) => void;
  onDoubleClick: (event: MouseEvent) => void;
}

function Picture({ ref, url, name, view, onLoad, onError, onMove, onDoubleClick }: PictureProps) {
  const grabbed = useRef<{ x: number; y: number } | null>(null);
  const [isGrabbed, setIsGrabbed] = useState(false);
  const release = () => {
    grabbed.current = null;
    setIsGrabbed(false);
  };
  return (
    <img
      ref={ref}
      src={url}
      alt={name}
      draggable={false}
      data-grabbed={isGrabbed || undefined}
      style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
      onLoad={(event) => onLoad(event.currentTarget)}
      onError={onError}
      onDoubleClick={onDoubleClick}
      onPointerDown={(event) => {
        if (view.scale === 1 || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        grabbed.current = { x: event.clientX - view.x, y: event.clientY - view.y };
        setIsGrabbed(true);
      }}
      onPointerMove={(event) => {
        if (grabbed.current) onMove({ scale: view.scale, x: event.clientX - grabbed.current.x, y: event.clientY - grabbed.current.y });
      }}
      onPointerUp={release}
      onPointerCancel={release}
    />
  );
}
