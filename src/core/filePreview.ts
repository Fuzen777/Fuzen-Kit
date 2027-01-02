/** What a previewed file is, and where things go around it. Shared by the files previewer and its preview on hover. */

/** `custom` is drawn by the app itself, and `other` can't be previewed. */
export type FilePreviewKind = "image" | "video" | "audio" | "markdown" | "text" | "html" | "pdf" | "custom" | "other";

const KIND_EXTENSIONS: Partial<Record<FilePreviewKind, string>> = {
  image: "apng avif bmp gif ico jfif jpeg jpg png svg webp",
  video: "m4v mov mp4 ogv webm",
  audio: "aac flac m4a mp3 oga ogg opus wav",
  markdown: "markdown md",
  html: "htm html",
  pdf: "pdf",
  text: "bat bash c cc cfg cmd conf cpp cs css csv diff env go gql graphql h hpp ini java js json jsonc jsx kt kts less lock log lrc lua mjs cjs patch php ps1 psm1 py r rb rs sass scss sh sql srt svelte swift toml ts tsv tsx txt vtt vue xml yaml yml zsh",
};

const KIND_OF_EXTENSION = new Map(
  Object.entries(KIND_EXTENSIONS).flatMap(([kind, extensions]) => extensions.split(" ").map((extension) => [extension, kind as FilePreviewKind] as const)),
);

const TEXT_FILE_NAMES = new Set(["changelog", "dockerfile", "license", "makefile", "notice", "readme"]);

/** Guessed from the name alone. An app that knows better sets the file's `kind`. */
export function getFilePreviewKind(name: string): FilePreviewKind {
  const fileName = name.split(/[\\/]/).at(-1)!.toLowerCase();
  // ".gitignore" and the like have no name before their dot.
  if (TEXT_FILE_NAMES.has(fileName) || /^\.[^.]+$/.test(fileName)) return "text";
  return KIND_OF_EXTENSION.get(/\.([^.]+)$/.exec(fileName)?.[1] ?? "") ?? "other";
}

/** Whether a web page has scripts, which a preview never runs, so parts of it may be missing. Data kept in a script tag doesn't count. */
export function hasPageScripts(html: string): boolean {
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, "");
  return [...withoutComments.matchAll(/<script\b([^>]*)>/gi)].some(([, attributes]) => {
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attributes)?.[1].toLowerCase() ?? "";
    return type === "" || type === "module" || /\b(java|ecma)script\b/.test(type);
  });
}

/** The file before or after this one, or null at an end of the list that doesn't loop. */
export function getAdjacentFileIndex(index: number, step: -1 | 1, count: number, loop: boolean): number | null {
  if (count < 2 || index < 0) return null;
  const next = index + step;
  if (next >= 0 && next < count) return next;
  return loop ? (next + count) % count : null;
}

/** How a picture is shown: `scale` 1 fits it in the window, and `x` and `y` move it from the middle. */
export interface PictureView {
  scale: number;
  x: number;
  y: number;
}

export const FITTED_PICTURE: PictureView = { scale: 1, x: 0, y: 0 };
export const MAX_PICTURE_SCALE = 16;

/** Zooms while what is under the pointer stays there. `point` is from the middle of the picture's frame. */
export function zoomPicture(view: PictureView, scale: number, point: { x: number; y: number } = { x: 0, y: 0 }): PictureView {
  const next = Math.min(MAX_PICTURE_SCALE, Math.max(1, scale));
  if (next === 1) return FITTED_PICTURE;
  const ratio = next / view.scale;
  return { scale: next, x: point.x - (point.x - view.x) * ratio, y: point.y - (point.y - view.y) * ratio };
}

/** Keeps a moved picture over its frame, so it can't be lost. `picture` is its fitted size. */
export function keepPictureInFrame(view: PictureView, picture: { width: number; height: number }, frame: { width: number; height: number }): PictureView {
  const limit = (size: number, room: number, offset: number) => {
    const most = Math.max(0, (size * view.scale - room) / 2);
    return Math.min(most, Math.max(-most, offset));
  };
  return { scale: view.scale, x: limit(picture.width, frame.width, view.x), y: limit(picture.height, frame.height, view.y) };
}

export interface FileHoverBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

const HOVER_GAP = 10;
const HOVER_CARD = { width: 360, height: 270 };
/** A card that fits its picture: narrower for an upright one, and never so tall or so flat that it stops being a small card. */
const PICTURE_CARD = { width: 360, uprightWidth: 250, minHeight: 150, maxHeight: 340 };
/** What the card adds around its picture: its padding and borders, then the line with the file's name too. */
const PICTURE_FRAME = { width: 18, height: 49 };
const POINTER_GAP = 24;
/** How far inside the card's top and bottom a row still counts as beside it. */
const BESIDE_INSET = 16;
/** Under this window width, or beside a drawer that leaves less room than this, there is no side to use. */
const NARROW_WINDOW = 700;
const LEAST_ROOM_BESIDE = 240;

/** What decides where a preview on hover goes. */
export interface FileHoverPlace {
  pointer: { x: number; y: number };
  viewport: { width: number; height: number };
  /** Room taken by the title bar. */
  top?: number;
  /** The drawer that holds the list, if it is in one. */
  drawer?: { left: number; right: number } | null;
}

function sizeHoverCard(picture: { width: number; height: number } | null, room: number) {
  let { width, height } = HOVER_CARD;
  if (picture && picture.width > 0 && picture.height > 0) {
    width = picture.width < picture.height ? PICTURE_CARD.uprightWidth : PICTURE_CARD.width;
    // A picture smaller than the card isn't enlarged, so it needs less height.
    const drawnWidth = Math.min(picture.width, width - PICTURE_FRAME.width);
    const fitted = Math.round((drawnWidth * picture.height) / picture.width) + PICTURE_FRAME.height;
    height = Math.min(PICTURE_CARD.maxHeight, Math.max(PICTURE_CARD.minHeight, fitted));
  }
  return { width, height: Math.min(height, room - HOVER_GAP * 2) };
}

/** Whether the preview is the small card by the pointer, the only one that moves and changes size. */
export function isFileHoverCard({ viewport, drawer = null }: FileHoverPlace): boolean {
  return viewport.width >= NARROW_WINDOW && !drawer;
}

/**
 * Where a preview on hover goes, always clear of the row pointed at: the space beside the drawer that holds the list,
 * a small card by the pointer when the list is in the page, or the other half of a narrow window.
 * The card takes the shape of `picture`, and stays where `previous` was while the row pointed at is still beside it.
 */
export function computeFileHoverBox({
  pointer,
  viewport,
  top = 0,
  drawer = null,
  picture = null,
  previous = null,
}: FileHoverPlace & {
  /** The size of the picture the card shows, once known. */
  picture?: { width: number; height: number } | null;
  /** Where the card is now, if it already shows. */
  previous?: FileHoverBox | null;
}): FileHoverBox {
  const room = viewport.height - top;
  const roomLeft = drawer ? drawer.left : 0;
  const roomRight = drawer ? viewport.width - drawer.right : 0;
  const free = Math.max(roomLeft, roomRight);

  if (viewport.width < NARROW_WINDOW || (drawer && free < LEAST_ROOM_BESIDE)) {
    const half = room / 2;
    const isInTopHalf = pointer.y < top + half;
    return { left: HOVER_GAP, top: (isInTopHalf ? top + half : top) + HOVER_GAP, width: viewport.width - HOVER_GAP * 2, height: half - HOVER_GAP * 2 };
  }
  if (drawer) {
    return {
      left: (roomLeft >= roomRight ? 0 : drawer.right) + HOVER_GAP,
      top: top + HOVER_GAP,
      width: free - HOVER_GAP * 2,
      height: room - HOVER_GAP * 2,
    };
  }

  const { width, height } = sizeHoverCard(picture, room);
  const keepInside = (wantedTop: number) => Math.round(Math.max(top + HOVER_GAP, Math.min(viewport.height - height - HOVER_GAP, wantedTop)));
  if (previous) {
    // It keeps the edge nearest to the pointer, whatever its new width.
    const isRightOfPointer = previous.left > pointer.x;
    const isLeftOfPointer = previous.left + previous.width < pointer.x;
    const left = isRightOfPointer ? previous.left : previous.left + previous.width - width;
    const keptTop = keepInside(previous.top);
    // At the top and bottom of the window, moving couldn't bring it closer.
    const isBeside = (pointer.y >= keptTop + BESIDE_INSET && pointer.y <= keptTop + height - BESIDE_INSET) || keptTop === keepInside(pointer.y - height / 2);
    if ((isRightOfPointer || isLeftOfPointer) && isBeside && left >= HOVER_GAP && left + width <= viewport.width - HOVER_GAP) return { left, top: keptTop, width, height };
  }
  const right = pointer.x + POINTER_GAP;
  return {
    left: Math.round(right + width <= viewport.width - HOVER_GAP ? right : Math.max(HOVER_GAP, pointer.x - POINTER_GAP - width)),
    top: keepInside(pointer.y - height / 2),
    width,
    height,
  };
}
