import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { computeFileHoverBox, getAdjacentFileIndex, getFilePreviewKind, hasPageScripts, keepPictureInFrame, zoomPicture } from "../src/core/index.js";
import { renderMarkdown } from "../src/markdown/index.js";
import { FileHoverPreview, FilePreviewer, useFileHover, type FilePreviewContent, type FilePreviewerProps, type PreviewFile } from "../src/react/index.js";

const FILES: PreviewFile[] = [
  { id: "harbor", name: "Harbor.png", detail: "2.4 MB", thumbnailUrl: "harbor-small.png" },
  { id: "market", name: "Market.jpg", thumbnailUrl: "market-small.png" },
  { id: "notes", name: "Notes.md" },
  { id: "code", name: "rename.ts" },
  { id: "page", name: "Mockup.html" },
  { id: "disk", name: "Server.iso" },
];
const CONTENT: Record<string, FilePreviewContent> = {
  harbor: { url: "harbor.png" },
  market: { url: "market.png" },
  notes: { text: "# Title" },
  code: { text: "one\r\ntwo\nthree\n" },
  page: { text: "<script>alert(1)</script><p>Hello</p>" },
};

function Harness({ start = "harbor", ...props }: { start?: string } & Partial<FilePreviewerProps>) {
  const [currentId, setCurrentId] = useState<string | null>(start);
  return (
    <>
      <button type="button">Opener</button>
      <FilePreviewer
        files={FILES}
        currentId={currentId}
        onChange={setCurrentId}
        onClose={() => setCurrentId(null)}
        loadContent={(file) => CONTENT[file.id] ?? {}}
        renderMarkdown={(text) => <div data-testid="markdown">{text}</div>}
        {...props}
      />
    </>
  );
}

const dialogName = () => screen.getByRole("dialog").getAttribute("aria-label");
const press = (key: string, target: Element | Document = document) => fireEvent.keyDown(target, { key });

afterEach(() => vi.useRealTimers());

describe("file preview rules", () => {
  it("guesses what a file is from its name", () => {
    const kinds = ["A.PNG", "clip.mp4", "song.flac", "README.md", "x.html", "a.pdf", "D:\\code\\main.rs", ".gitignore", "LICENSE", "disk.iso", "no-extension"].map(getFilePreviewKind);
    expect(kinds).toEqual(["image", "video", "audio", "markdown", "html", "pdf", "text", "text", "text", "other", "other"]);
  });

  it("only counts scripts that would run", () => {
    expect(["<script>a()</script>", "<SCRIPT src='a.js'></SCRIPT>", '<script type="module">a()</script>', "<script type=text/javascript>a()</script>"].every(hasPageScripts)).toBe(true);
    expect(["<p>A script</p>", '<script type="application/ld+json">{}</script>', "<!-- <script>a()</script> -->", "<scripted>"].some(hasPageScripts)).toBe(false);
  });

  it("goes to the next file, and around only when it loops", () => {
    expect(getAdjacentFileIndex(0, 1, 3, false)).toBe(1);
    expect(getAdjacentFileIndex(2, 1, 3, false)).toBeNull();
    expect(getAdjacentFileIndex(0, -1, 3, true)).toBe(2);
    expect(getAdjacentFileIndex(0, 1, 1, true)).toBeNull();
  });

  it("keeps what is under the pointer in place while zooming, and the picture over its frame", () => {
    expect(zoomPicture({ scale: 1, x: 0, y: 0 }, 2, { x: 100, y: -50 })).toEqual({ scale: 2, x: -100, y: 50 });
    expect(zoomPicture({ scale: 2, x: 40, y: 0 }, 0.5)).toEqual({ scale: 1, x: 0, y: 0 });
    expect(keepPictureInFrame({ scale: 2, x: 999, y: -999 }, { width: 400, height: 100 }, { width: 600, height: 300 })).toEqual({ scale: 2, x: 100, y: -0 });
  });

  it("puts a preview on hover clear of the row, inside the window", () => {
    const viewport = { width: 1200, height: 800 };
    expect(computeFileHoverBox({ pointer: { x: 900, y: 300 }, viewport, top: 40, drawer: { left: 640, right: 1200 } })).toEqual({ left: 10, top: 50, width: 620, height: 740 });
    expect(computeFileHoverBox({ pointer: { x: 100, y: 300 }, viewport, drawer: { left: 0, right: 500 } }).left).toBe(510);
    expect(computeFileHoverBox({ pointer: { x: 200, y: 790 }, viewport })).toEqual({ left: 224, top: 520, width: 360, height: 270 });
    expect(computeFileHoverBox({ pointer: { x: 1100, y: 10 }, viewport })).toMatchObject({ left: 716, top: 10 });
    const narrow = { width: 400, height: 800 };
    expect(computeFileHoverBox({ pointer: { x: 50, y: 100 }, viewport: narrow })).toEqual({ left: 10, top: 410, width: 380, height: 380 });
    expect(computeFileHoverBox({ pointer: { x: 50, y: 700 }, viewport: narrow }).top).toBe(10);
  });

  it("gives the card by the pointer the shape of its picture", () => {
    const sizeFor = (width: number, height: number) => computeFileHoverBox({ pointer: { x: 200, y: 400 }, viewport: { width: 1200, height: 800 }, picture: { width, height } });
    expect(sizeFor(1600, 1000)).toMatchObject({ width: 360, height: 263 });
    expect(sizeFor(1000, 1500)).toMatchObject({ width: 250, height: 340 });
    expect(sizeFor(6000, 120)).toMatchObject({ width: 360, height: 150 });
    expect(sizeFor(16, 16)).toMatchObject({ width: 360, height: 150 });
    expect(sizeFor(0, 0)).toMatchObject({ width: 360, height: 270 });
    const inDrawer = { pointer: { x: 900, y: 300 }, viewport: { width: 1200, height: 800 }, drawer: { left: 640, right: 1200 } };
    expect(computeFileHoverBox({ ...inDrawer, picture: { width: 10, height: 10 } })).toEqual(computeFileHoverBox(inDrawer));
  });

  it("keeps the card where it is while the row is beside it", () => {
    const viewport = { width: 1200, height: 800 };
    const previous = computeFileHoverBox({ pointer: { x: 200, y: 400 }, viewport });
    expect(computeFileHoverBox({ pointer: { x: 210, y: 480 }, viewport, previous })).toEqual(previous);
    expect(computeFileHoverBox({ pointer: { x: 210, y: 560 }, viewport, previous }).top).toBe(425);
    // Over the card itself, it would cover the row.
    expect(computeFileHoverBox({ pointer: { x: 300, y: 400 }, viewport, previous }).left).toBe(324);
    // On the left of the pointer, the edge nearest to it stays.
    const onLeft = computeFileHoverBox({ pointer: { x: 1100, y: 400 }, viewport });
    const upright = computeFileHoverBox({ pointer: { x: 1100, y: 400 }, viewport, previous: onLeft, picture: { width: 2, height: 3 } });
    expect(upright.left + upright.width).toBe(onLeft.left + onLeft.width);
    // At the bottom of the window, the last rows keep it still too.
    const atBottom = computeFileHoverBox({ pointer: { x: 200, y: 780 }, viewport });
    expect(computeFileHoverBox({ pointer: { x: 230, y: 795 }, viewport, previous: atBottom }).left).toBe(atBottom.left > 230 ? 224 : 254);
  });
});

describe("FilePreviewer", () => {
  it("goes through the files with the arrow keys and the edges", async () => {
    render(<Harness />);
    expect(await screen.findByAltText("Harbor.png")).toHaveAttribute("src", "harbor.png");
    press("ArrowRight");
    expect(dialogName()).toBe("Market.jpg");
    press("ArrowLeft");
    press("ArrowLeft");
    expect(dialogName()).toBe("Server.iso");
    expect(screen.getByText("No Preview for This Kind of File")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Next File" })[0]);
    expect(dialogName()).toBe("Harbor.png");
  });

  it("stops at the ends when it doesn't loop", () => {
    render(<Harness loop={false} />);
    press("ArrowLeft");
    expect(dialogName()).toBe("Harbor.png");
    expect(document.querySelector('.fui-fp-edge[data-side="left"]')).toBeNull();
  });

  it("goes through pictures with the wheel, one file at a time", async () => {
    render(<Harness />);
    const picture = await screen.findByAltText("Harbor.png");
    fireEvent.wheel(picture, { deltaY: 100 });
    fireEvent.wheel(screen.getByRole("dialog"), { deltaY: 100 });
    expect(dialogName()).toBe("Market.jpg");
  });

  it("goes through any files with the wheel over the small pictures, and scrolls a document elsewhere", async () => {
    render(<Harness start="notes" />);
    const text = await screen.findByTestId("markdown");
    fireEvent.wheel(text, { deltaY: 100 });
    expect(dialogName()).toBe("Notes.md");
    fireEvent.wheel(document.querySelector(".fui-fp-others")!, { deltaX: 100 });
    expect(dialogName()).toBe("Notes.md");
    fireEvent.wheel(screen.getByRole("button", { name: "Server.iso" }), { deltaY: 100 });
    expect(dialogName()).toBe("rename.ts");
  });

  it("closes with Escape or a press outside, not on the file, and gives the keyboard back", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const onClose = vi.fn();
    const { unmount } = render(<Harness onClose={onClose} />);
    expect(screen.getByRole("dialog")).toHaveFocus();
    const picture = await screen.findByAltText("Harbor.png");
    fireEvent.pointerDown(picture);
    fireEvent.click(picture);
    expect(onClose).not.toHaveBeenCalled();
    const outside = document.querySelector(".fui-fp-body")!;
    // A selection that started on the text and ended outside it.
    fireEvent.pointerDown(picture);
    fireEvent.click(outside);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerDown(outside);
    fireEvent.click(outside);
    press("Escape");
    expect(onClose).toHaveBeenCalledTimes(2);
    unmount();
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it("shows Markdown as a page or its source, and code with numbers", async () => {
    render(<Harness start="notes" />);
    expect(await screen.findByTestId("markdown")).toHaveTextContent("# Title");
    fireEvent.click(screen.getByRole("radio", { name: "Source" }));
    expect(document.querySelectorAll(".fui-fp-line")).toHaveLength(1);
    press("ArrowRight");
    await waitFor(() => expect([...document.querySelectorAll(".fui-fp-line")].map((line) => [line.getAttribute("data-line"), line.textContent])).toEqual([["1", "one"], ["2", "two"], ["3", "three"]]));
    expect(screen.queryByRole("radio", { name: "Source" })).toBeNull();
  });

  it("keeps the arrow keys for the files after a click on Page or Source", async () => {
    render(<Harness start="notes" />);
    await screen.findByTestId("markdown");
    const source = screen.getByRole("radio", { name: "Source" });
    source.focus();
    fireEvent.click(source, { detail: 1 });
    expect(screen.getByRole("dialog")).toHaveFocus();
  });

  it("never lets a web page run anything", async () => {
    render(<Harness start="page" />);
    const frame = await screen.findByLabelText("Mockup.html", { selector: "iframe" });
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.getAttribute("srcdoc")).toContain("Hello");
  });

  it("says that a page's scripts are off, and opens it outside", async () => {
    const onOpenExternal = vi.fn();
    render(<Harness start="page" onOpenExternal={onOpenExternal} />);
    const notice = (await screen.findByText(/Scripts are off in previews/)).parentElement!;
    fireEvent.click(notice.querySelector("button")!);
    expect(onOpenExternal).toHaveBeenCalledWith(expect.objectContaining({ id: "page" }));
    fireEvent.click(screen.getByRole("radio", { name: "Source" }));
    expect(screen.queryByText(/Scripts are off in previews/)).toBeNull();
  });

  it("says why a file failed, and can try again", async () => {
    const loadContent = vi.fn().mockRejectedValueOnce(new Error("It was moved.")).mockResolvedValue({ url: "harbor.png" });
    render(<Harness loadContent={loadContent} />);
    expect(await screen.findByText("It was moved.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try Again" }));
    fireEvent.error(await screen.findByAltText("Harbor.png"));
    expect(screen.getByText("Couldn't Open This File")).toBeInTheDocument();
  });

  it("ignores a slow file the user has left, and frees each one", async () => {
    const release = vi.fn();
    const lateRelease = vi.fn();
    let finish = (_content: FilePreviewContent) => {};
    const loadContent = (file: PreviewFile) => (file.id === "harbor" ? new Promise<FilePreviewContent>((resolve) => { finish = resolve; }) : { url: "market.png", release });
    const { unmount } = render(<Harness loadContent={loadContent} />);
    await act(async () => {});
    press("ArrowRight");
    await screen.findByAltText("Market.jpg");
    await act(async () => finish({ url: "late.png", release: lateRelease }));
    expect(lateRelease).toHaveBeenCalledTimes(1);
    expect(dialogName()).toBe("Market.jpg");
    expect(release).not.toHaveBeenCalled();
    unmount();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("shows every picture at once, and Escape only leaves that", async () => {
    render(<Harness />);
    await screen.findByAltText("Harbor.png");
    fireEvent.click(screen.getByRole("button", { name: "All Pictures" }));
    press("Escape");
    expect(document.querySelector(".fui-fp-grid")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "All Pictures" }));
    fireEvent.click(document.querySelectorAll(".fui-fp-grid > button")[1]);
    expect(dialogName()).toBe("Market.jpg");
  });

  it("draws the app's own files and buttons", async () => {
    render(
      <Harness
        files={[{ id: "book", name: "Book.epub", kind: "custom" }]}
        start="book"
        renderCustom={(file) => <p>Chapters of {file.name}</p>}
        renderActions={() => <button type="button">Open Link</button>}
      />,
    );
    expect(await screen.findByText("Chapters of Book.epub")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Link" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next File" })).toBeNull();
  });

  it("hides its controls while the pointer is still", () => {
    vi.useFakeTimers();
    render(<Harness />);
    const dialog = screen.getByRole("dialog");
    fireEvent.pointerMove(dialog, { clientX: 5, clientY: 5, pointerType: "mouse" });
    act(() => void vi.advanceTimersByTime(2100));
    expect(dialog).toHaveAttribute("data-still");
    press("ArrowRight");
    expect(dialog).not.toHaveAttribute("data-still");
  });
});

describe("FileHoverPreview", () => {
  function HoverList({ enabled = true }: { enabled?: boolean }) {
    const drawerRef = useRef<HTMLDivElement>(null);
    const { hover, getRowProps } = useFileHover({ enabled, drawerRef });
    return (
      <div ref={drawerRef}>
        {FILES.map((file) => <button key={file.id} type="button" {...getRowProps(file)}>{file.name}</button>)}
        <FileHoverPreview hover={hover} loadContent={(file) => CONTENT[file.id] ?? {}} />
      </div>
    );
  }
  const hoverName = () => document.querySelector('.fui-fp-hover:not([data-closing]) [data-phase="shown"] .fui-fp-hover-name strong')?.textContent;
  const layerOf = (phase: string) => document.querySelector<HTMLElement>(`.fui-fp-hover-layer[data-phase="${phase}"]`);
  const openPicture = (phase: string, width: number, height: number) => {
    const picture = layerOf(phase)!.querySelector("img")!;
    Object.defineProperties(picture, { naturalWidth: { value: width }, naturalHeight: { value: height } });
    fireEvent.load(picture);
  };
  const rest = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const enter = (name: string, pointerType = "mouse") => fireEvent.pointerEnter(screen.getByRole("button", { name }), { pointerType, clientX: 10, clientY: 10 });

  it("keeps the last file until the next is ready, then fades it in with its name", async () => {
    vi.useFakeTimers();
    render(<HoverList />);
    enter("Harbor.png");
    await rest(310);
    openPicture("shown", 1600, 1000);
    await rest(300);
    expect(screen.queryByText("Opening…")).toBeNull();
    enter("Market.jpg");
    await rest(50);
    expect(hoverName()).toBe("Harbor.png");
    openPicture("waiting", 1000, 1500);
    expect(hoverName()).toBe("Market.jpg");
    expect(layerOf("leaving")).toHaveTextContent("Harbor.png");
    await rest(300);
    expect(layerOf("leaving")).toBeNull();
  });

  it("gives way to Opening when the next file is slow, and forgets the files crossed on the way", async () => {
    vi.useFakeTimers();
    render(<HoverList />);
    enter("Notes.md");
    await rest(310);
    expect(hoverName()).toBe("Notes.md");
    enter("Market.jpg");
    enter("Harbor.png");
    expect(document.querySelectorAll('[data-phase="waiting"]')).toHaveLength(1);
    await rest(550);
    expect(hoverName()).toBe("Notes.md");
    await rest(60);
    expect(hoverName()).toBe("Harbor.png");
    expect(layerOf("shown")).toHaveTextContent("Opening…");
    openPicture("shown", 1600, 1000);
    await rest(300);
    expect(screen.queryByText("Opening…")).toBeNull();
    // Back on the file that shows before the next one is ready: nothing changes.
    enter("Market.jpg");
    enter("Harbor.png");
    expect(layerOf("waiting")).toBeNull();
    expect(hoverName()).toBe("Harbor.png");
  });

  it("shows after a rest, follows the rows, and goes away on a press, Escape or scrolling", async () => {
    vi.useFakeTimers();
    render(<HoverList />);
    enter("Harbor.png");
    act(() => void vi.advanceTimersByTime(250));
    expect(hoverName()).toBeUndefined();
    act(() => void vi.advanceTimersByTime(100));
    expect(hoverName()).toBe("Harbor.png");
    fireEvent.pointerLeave(screen.getByRole("button", { name: "Harbor.png" }));
    enter("Market.jpg");
    await rest(10);
    openPicture("waiting", 1600, 1000);
    expect(hoverName()).toBe("Market.jpg");
    for (const dismiss of [() => fireEvent.pointerDown(screen.getByRole("button", { name: "Market.jpg" })), () => press("Escape"), () => fireEvent.scroll(window)]) {
      enter("Market.jpg");
      act(() => void vi.advanceTimersByTime(350));
      expect(hoverName()).toBe("Market.jpg");
      dismiss();
      expect(hoverName()).toBeUndefined();
    }
  });

  it("waits for the pointer to move after the previewer closes over a row", () => {
    vi.useFakeTimers();
    const { rerender } = render(<HoverList enabled={false} />);
    rerender(<HoverList />);
    enter("Harbor.png");
    fireEvent.pointerMove(screen.getByRole("button", { name: "Harbor.png" }), { clientX: 10, clientY: 10 });
    act(() => void vi.advanceTimersByTime(500));
    expect(hoverName()).toBeUndefined();
    fireEvent.pointerMove(screen.getByRole("button", { name: "Harbor.png" }), { clientX: 12, clientY: 10 });
    act(() => void vi.advanceTimersByTime(350));
    expect(hoverName()).toBe("Harbor.png");
  });

  it("stays away on touch, and while turned off", () => {
    vi.useFakeTimers();
    const { rerender } = render(<HoverList />);
    enter("Harbor.png", "touch");
    act(() => void vi.advanceTimersByTime(500));
    expect(hoverName()).toBeUndefined();
    rerender(<HoverList enabled={false} />);
    enter("Harbor.png");
    act(() => void vi.advanceTimersByTime(500));
    expect(hoverName()).toBeUndefined();
  });
});

describe("Markdown for the previewer", () => {
  it("numbers code blocks of several lines", () => {
    const html = renderMarkdown("```ts\na < b\nc\n```\n\n```\nalone\n```", { lineNumbers: true });
    expect(html).toContain('<span class="fui-code-line" data-line="1">a &lt; b\n</span><span class="fui-code-line" data-line="2">c\n</span>');
    expect(html.match(/data-numbers/g)).toHaveLength(1);
    expect(renderMarkdown("```\na\nb\n```")).not.toContain("data-numbers");
  });

  it("asks the app for pictures given by a path, and only takes safe addresses", () => {
    const resolveImage = (path: string) => (path === "bad.png" ? "javascript:alert(1)" : `http://preview.localhost/${path}`);
    expect(renderMarkdown("![A](img/a.png)", { resolveImage })).toContain('src="http://preview.localhost/img/a.png"');
    expect(renderMarkdown("![A](https://a.test/b.png)", { resolveImage })).toContain('src="https://a.test/b.png"');
    expect(renderMarkdown("![A](bad.png)", { resolveImage })).not.toContain("javascript:");
  });
});
