import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getFilePreviewKind, type FilePreviewKind } from "../core/filePreview.js";

export interface PreviewFile {
  id: string;
  name: string;
  /** Guessed from the name when left out. */
  kind?: FilePreviewKind;
  /** Quiet text after the name, such as the file's size. */
  detail?: string;
  /** A small picture for the other files' strip. Files without one show an icon. */
  thumbnailUrl?: string;
}

export interface FilePreviewContent {
  /** Where pictures, video, audio, PDF and web pages are read from. */
  url?: string;
  /** What text, code, Markdown and web pages hold. */
  text?: string;
  /** The text is only the start of the file. */
  truncated?: boolean;
  /** Frees what `url` holds, such as with `URL.revokeObjectURL`. Called once the file is no longer shown. */
  release?: () => void;
}

/** Reads a file. `signal` is aborted when the user has moved on. A rejection's message is shown. */
export type LoadFilePreview<File extends PreviewFile = PreviewFile> = (file: File, signal: AbortSignal) => FilePreviewContent | Promise<FilePreviewContent>;

export interface FilePreviewSourceProps<File extends PreviewFile = PreviewFile> {
  loadContent: LoadFilePreview<File>;
  /** Draws Markdown, such as with `MarkdownView` and its `lineNumbers`. Without it, Markdown shows as plain text. */
  renderMarkdown?: (text: string, file: File) => ReactNode;
  /** Colors code, such as with `highlightCode` of `@fuzen/ui/markdown`: one line of safe HTML for each line, from the file's extension. */
  highlightCode?: (code: string, extension: string) => readonly string[];
  /** Draws the files whose `kind` is `custom`. */
  renderCustom?: (file: File, content: FilePreviewContent) => ReactNode;
}

/** Asks the browser's own PDF reader for less around the page. */
export const withPdfView = (url: string | undefined, view: string) => url && (url.includes("#") ? url : `${url}#${view}`);

export const kindOf = (file: PreviewFile): FilePreviewKind => file.kind ?? getFilePreviewKind(file.name);

export type FileLoad = { status: "loading" } | { status: "ready"; content: FilePreviewContent } | { status: "failed"; message: string };

const LOADING: FileLoad = { status: "loading" };

/** What the file holds, read again only when the file or `attempt` changes. */
export function useFileContent<File extends PreviewFile>(file: File | null, loadContent: LoadFilePreview<File>, attempt = 0): FileLoad {
  const [loaded, setLoaded] = useState<{ key: string; load: FileLoad } | null>(null);
  const latest = useRef({ file, loadContent });
  useEffect(() => {
    latest.current = { file, loadContent };
  });

  const key = file && kindOf(file) !== "other" ? `${attempt}:${file.id}` : null;
  useEffect(() => {
    const { file: current, loadContent: read } = latest.current;
    if (key === null || !current) return;
    const controller = new AbortController();
    let content: FilePreviewContent | null = null;
    void (async () => {
      try {
        const result = await read(current, controller.signal);
        if (controller.signal.aborted) {
          result.release?.();
          return;
        }
        content = result;
        setLoaded({ key, load: { status: "ready", content: result } });
      } catch (error) {
        if (controller.signal.aborted) return;
        setLoaded({ key, load: { status: "failed", message: error instanceof Error ? error.message : typeof error === "string" ? error : "" } });
      }
    })();
    return () => {
      controller.abort();
      content?.release?.();
    };
  }, [key]);

  return loaded && loaded.key === key ? loaded.load : LOADING;
}

const ICON_PATHS = {
  left: "m15 18-6-6 6-6",
  right: "m9 18 6-6-6-6",
  close: "M18 6 6 18M6 6l12 12",
  fit: "M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3",
  actual: "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z",
  wrap: "M3 6h18M3 12h15a3 3 0 0 1 0 6h-4M3 18h7M16 16l-2 2 2 2",
  open: "M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
  folder: "M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z",
  image: "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM9 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4M21 15l-3-3L6 21",
  video: "m6 4 14 8-14 8Z",
  audio: "M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  markdown: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8ZM14 2v6h6M8 13h8M8 17h5",
  text: "m16 18 6-6-6-6M8 6l-6 6 6 6",
  html: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20",
  pdf: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8ZM14 2v6h6",
  custom: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8ZM14 2v6h6",
  other: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8ZM14 2v6h6M12 12v3M12 18h.01",
} as const;

export function FileIcon({ name, size = 15 }: { name: keyof typeof ICON_PATHS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

const LINES_PER_BLOCK = 100;

function FileLine({ number, text, html }: { number: number; text: string; html: string | undefined }) {
  if (!html) return <div className="fui-fp-line" data-line={number}>{text || "\n"}</div>;
  return <div className="fui-fp-line" data-line={number} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Numbered lines. They are drawn in blocks, so the browser skips those out of sight in a long file. */
export function FileSource({ text, name, wrap, highlightCode }: { text: string; name: string; wrap: boolean; highlightCode?: FilePreviewSourceProps["highlightCode"] }) {
  const lines = useMemo(() => text.replace(/\r?\n$/, "").split(/\r\n|\r|\n/), [text]);
  const colored = useMemo(() => highlightCode?.(lines.join("\n"), /[^.\\/]*$/.exec(name)![0]), [lines, name, highlightCode]);
  const blocks = Array.from({ length: Math.ceil(lines.length / LINES_PER_BLOCK) }, (_, block) => lines.slice(block * LINES_PER_BLOCK, (block + 1) * LINES_PER_BLOCK));
  return (
    <div
      className="fui-fp-source fui-scroll"
      data-wrap={wrap || undefined}
      tabIndex={0}
      role="region"
      aria-label="File Text"
      style={{ ["--fui-fp-gutter" as string]: `${Math.max(2, String(lines.length).length)}ch` }}
    >
      {blocks.map((block, blockIndex) => (
        <div key={blockIndex} className="fui-fp-source-block" style={{ containIntrinsicHeight: `auto ${block.length * 20}px` }}>
          {block.map((line, index) => (
            <FileLine key={index} number={blockIndex * LINES_PER_BLOCK + index + 1} text={line} html={colored?.[blockIndex * LINES_PER_BLOCK + index]} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function FileMessage({ icon, title, children, actions }: { icon: ReactNode; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="fui-fp-message">
      <span className="fui-fp-message-icon">{icon}</span>
      <strong>{title}</strong>
      {children ? <p>{children}</p> : null}
      {actions ? <div className="fui-fp-message-actions">{actions}</div> : null}
    </div>
  );
}

/** A page from a file never runs scripts, opens windows or reaches the app. */
export function FileWebPage({ content, title, inert, onLoad }: { content: FilePreviewContent; title: string; inert?: boolean; onLoad?: () => void }) {
  return <iframe className="fui-fp-frame fui-fp-web" sandbox="" srcDoc={content.text} src={content.text === undefined ? content.url : undefined} aria-label={title} tabIndex={inert ? -1 : undefined} onLoad={onLoad} />;
}
