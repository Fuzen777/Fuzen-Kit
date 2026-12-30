/** Placement shared by popover panels and hover cards: near their anchor, always inside the window. */

export interface FloatingAnchorRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface FloatingSize {
  width: number;
  height: number;
}

export type FloatingAlign = "start" | "end";

export interface FloatingPosition {
  left: number;
  top: number;
  /** Most height the panel can take before it has to scroll inside. */
  maxHeight: number;
  side: "below" | "above" | "right" | "left";
}

export interface FloatingOptions {
  gapPx?: number;
  edgePx?: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

/** Under the anchor, or over it when there is more room there; lined up with its start or its end. */
export function computePanelPosition(
  anchor: FloatingAnchorRect,
  panel: FloatingSize,
  viewport: FloatingSize,
  { gapPx = 4, edgePx = 8, align = "start" }: FloatingOptions & { align?: FloatingAlign } = {},
): FloatingPosition {
  const spaceBelow = Math.max(0, viewport.height - anchor.bottom - gapPx - edgePx);
  const spaceAbove = Math.max(0, anchor.top - gapPx - edgePx);
  const side = spaceBelow >= panel.height || spaceBelow >= spaceAbove ? "below" : "above";
  const maxHeight = Math.max(80, side === "below" ? spaceBelow : spaceAbove);
  const height = Math.min(panel.height, maxHeight);
  const preferredLeft = align === "end" ? anchor.right - panel.width : anchor.left;
  return {
    left: clamp(preferredLeft, edgePx, viewport.width - panel.width - edgePx),
    top: side === "below" ? anchor.bottom + gapPx : anchor.top - gapPx - height,
    maxHeight,
    side,
  };
}

/** Beside the anchor when it fits there, so what is under the pointer stays visible; else under or over it. */
export function computeHoverCardPosition(
  anchor: FloatingAnchorRect,
  card: FloatingSize,
  viewport: FloatingSize,
  { gapPx = 10, edgePx = 12 }: FloatingOptions = {},
): FloatingPosition {
  const maxHeight = Math.max(80, viewport.height - edgePx * 2);
  const top = clamp(anchor.top, edgePx, viewport.height - Math.min(card.height, maxHeight) - edgePx);
  if (anchor.right + gapPx + card.width <= viewport.width - edgePx) {
    return { left: anchor.right + gapPx, top, maxHeight, side: "right" };
  }
  if (anchor.left - gapPx - card.width >= edgePx) {
    return { left: anchor.left - gapPx - card.width, top, maxHeight, side: "left" };
  }
  return computePanelPosition(anchor, card, viewport, { gapPx: 6, edgePx });
}
