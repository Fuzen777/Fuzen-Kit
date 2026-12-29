/**
 * Pure SVG app-icon tile builders shared across Fuzen apps, previews, and `scripts/dev-icon.mjs`.
 * Matches `DESIGN.md › Icons › App Icons` (`3B` tile on a `1024 × 1024` canvas).
 */

export const APP_ICON_TILE = {
  canvas: 1024,
  inset: 64,
  size: 896,
  rx: 200,
  fill: "#0c0c0c",
  stroke: "#404040",
  strokeWidth: 16,
} as const;

/** Stroke-drawn "DEV" lettering centered on `(512, 512)` so it never depends on installed fonts. */
export const DEV_LETTERING_SVG =
  '<g fill="none" stroke="#ffffff" stroke-width="36" stroke-linejoin="round" stroke-linecap="round">' +
  '<path d="M274 434V590H322A78 78 0 0 0 322 434Z"/>' +
  '<path d="M561 434H460V590H561M460 512H545"/>' +
  '<path d="M622 434L686 590L750 434"/></g>';

export interface AppIconGlyphPathOptions {
  /** Single SVG path `d` attribute drawn in a square `glyphViewBox` (default `24`). */
  glyphPath: string;
  /** Stroke color for the glyph path (typically the app's Signature Text hex). */
  color: string;
  strokeWidth?: number;
  glyphViewBox?: number;
  tileFill?: string;
  tileStroke?: string;
  ariaHidden?: boolean;
}

export interface AppIconGlyphSvgOptions {
  /** Raw SVG elements positioned inside the shared `1024 × 1024` canvas. */
  glyphSvg: string;
  tileFill?: string;
  tileStroke?: string;
  ariaHidden?: boolean;
}

export type AppIconOptions = AppIconGlyphPathOptions | AppIconGlyphSvgOptions;

export interface ExtractedAppIconParts {
  tile: string;
  glyphSvg: string;
  tileColor: string;
}

export interface DevAppIconResult {
  iconSvg: string;
  androidForegroundSvg: string;
  androidBackgroundSvg: string;
  tileColor: string;
}

export interface AndroidAdaptiveIconResult {
  foregroundSvg: string;
  backgroundSvg: string;
  tileColor: string;
}

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

function wrapSvg(content: string, ariaHidden?: boolean): string {
  const hiddenAttr = ariaHidden ? ' aria-hidden="true"' : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${APP_ICON_TILE.canvas}" height="${APP_ICON_TILE.canvas}" viewBox="0 0 ${APP_ICON_TILE.canvas} ${APP_ICON_TILE.canvas}"${hiddenAttr}>${content}</svg>\n`;
}

function placeCentered(content: string, scale: number, centerY: number): string {
  const half = APP_ICON_TILE.canvas / 2;
  return `<g transform="translate(${half - half * scale} ${centerY - half * scale}) scale(${scale})">${content}</g>`;
}

function buildTileRects(fill: string, stroke: string): string {
  const { inset, size, rx, strokeWidth } = APP_ICON_TILE;
  return (
    `<rect x="${inset}" y="${inset}" width="${size}" height="${size}" rx="${rx}" fill="${fill}"/>` +
    `<rect x="${inset}" y="${inset}" width="${size}" height="${size}" rx="${rx}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}"/>`
  );
}

function resolveGlyphSvg(options: AppIconOptions): string {
  if ("glyphSvg" in options) {
    return options.glyphSvg.trim();
  }
  const viewBox = options.glyphViewBox ?? 24;
  if (!Number.isFinite(viewBox) || viewBox <= 0) {
    throw new Error("glyphViewBox must be a positive finite number.");
  }
  const scale = 576 / viewBox;
  const offset = (APP_ICON_TILE.canvas - viewBox * scale) / 2;
  const strokeWidth = options.strokeWidth ?? 2.2;
  return `<g transform="translate(${offset} ${offset}) scale(${scale})" fill="none"><path d="${options.glyphPath}" stroke="${options.color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/></g>`;
}

/**
 * Builds a complete `1024 × 1024` `3B` Fuzen app icon SVG from either a scaled `24 × 24`
 * (or custom `glyphViewBox`) `glyphPath` or raw `1024 × 1024` `glyphSvg` markup.
 */
export function buildAppIconSvg(options: AppIconOptions): string {
  const tileFill = options.tileFill ?? APP_ICON_TILE.fill;
  const tileStroke = options.tileStroke ?? APP_ICON_TILE.stroke;
  const tile = buildTileRects(tileFill, tileStroke);
  const glyph = resolveGlyphSvg(options);
  return wrapSvg(tile + glyph, options.ariaHidden);
}

/**
 * Extracts the shared `896 × 896` tile rects, inner glyph markup, and tile fill color
 * from an existing `1024 × 1024` app icon SVG.
 */
export function extractAppIconParts(sourceSvg: string, sourceLabel = "icon.svg"): ExtractedAppIconParts {
  const drawing = /<svg\b[^>]*viewBox="0 0 1024 1024"[^>]*>([\s\S]*)<\/svg>/.exec(
    sourceSvg.replace(/<!--[\s\S]*?-->/g, ""),
  )?.[1];
  if (!drawing) {
    throw new Error(`${sourceLabel} isn't drawn on the shared 1024 × 1024 canvas.`);
  }

  const tilePattern = /<rect\b[^>]*\bwidth="896"[^>]*\/>/g;
  const tile = drawing.match(tilePattern)?.join("");
  if (!tile) {
    throw new Error(`${sourceLabel} doesn't have the shared 896 × 896 tile.`);
  }
  const glyphSvg = drawing.replace(tilePattern, "").trim();
  const tileColor = /\bfill="(#[0-9a-f]{6})"/i.exec(tile)?.[1] ?? APP_ICON_TILE.fill;
  return { tile, glyphSvg, tileColor };
}

export type DevAppIconOptions = { fill: string; sourceLabel?: string } & (
  | { sourceSvg: string }
  | AppIconOptions
);

/**
 * Builds the Dev-version icon SVGs (base tile with shrunk glyph + `DEV` signature ribbon,
 * plus matching Android adaptive foreground/background layers).
 */
export function buildDevAppIconSvg(options: DevAppIconOptions): DevAppIconResult {
  if (!HEX_COLOR_RE.test(options.fill)) {
    throw new Error(`Invalid hex fill color "${options.fill}" (expected #rrggbb).`);
  }

  const { tile, glyphSvg, tileColor } =
    "sourceSvg" in options
      ? extractAppIconParts(options.sourceSvg, options.sourceLabel)
      : {
          tile: buildTileRects(
            options.tileFill ?? APP_ICON_TILE.fill,
            options.tileStroke ?? APP_ICON_TILE.stroke,
          ),
          glyphSvg: resolveGlyphSvg(options),
          tileColor: options.tileFill ?? APP_ICON_TILE.fill,
        };

  const ribbon = `<path d="M64 664H960V760A200 200 0 0 1 760 960H264A200 200 0 0 1 64 760Z" fill="${options.fill}"/>`;
  const iconSvg = wrapSvg(
    tile + placeCentered(glyphSvg, 0.8, 364) + ribbon + placeCentered(DEV_LETTERING_SVG, 1, 812),
  );
  const androidForegroundSvg = wrapSvg(
    placeCentered(glyphSvg, 0.56, 415) +
      `<rect y="622" width="1024" height="402" fill="${options.fill}"/>` +
      placeCentered(DEV_LETTERING_SVG, 0.62, 712),
  );
  const androidBackgroundSvg = wrapSvg(
    `<rect width="1024" height="1024" fill="${tileColor}"/>`,
  );

  return { iconSvg, androidForegroundSvg, androidBackgroundSvg, tileColor };
}

export type AndroidAdaptiveIconOptions = { sourceLabel?: string } & (
  | { sourceSvg: string }
  | AppIconOptions
);

/**
 * Builds Android adaptive launcher layers: full-bleed background fill and a centered
 * glyph scaled inside Android's circular safe zone (`0.66`).
 */
export function buildAndroidAdaptiveIconSvg(
  options: AndroidAdaptiveIconOptions,
): AndroidAdaptiveIconResult {
  const { glyphSvg, tileColor } =
    "sourceSvg" in options
      ? extractAppIconParts(options.sourceSvg, options.sourceLabel)
      : {
          glyphSvg: resolveGlyphSvg(options),
          tileColor: options.tileFill ?? APP_ICON_TILE.fill,
        };

  const foregroundSvg = wrapSvg(placeCentered(glyphSvg, 0.66, 512));
  const backgroundSvg = wrapSvg(`<rect width="1024" height="1024" fill="${tileColor}"/>`);
  return { foregroundSvg, backgroundSvg, tileColor };
}
