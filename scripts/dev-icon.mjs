// Draws the icon of an app's Dev version from its normal one: the same tile, its glyph smaller, over a DEV ribbon.
//
//   node scripts/dev-icon.mjs <icon.svg> --fill <#signature fill> --out <folder>
//
// Writes icon-dev.svg, and dev-icon.json with its Android layers for `tauri icon`:
//
//   npx tauri icon <folder>/dev-icon.json --output <folder>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { fill: { type: "string" }, out: { type: "string" } },
});
const [source] = positionals;
if (!source || !values.out || !/^#[0-9a-f]{6}$/i.test(values.fill ?? "")) {
  console.error("Usage: node scripts/dev-icon.mjs <icon.svg> --fill <#rrggbb> --out <folder>");
  process.exit(1);
}

const drawing = /<svg\b[^>]*viewBox="0 0 1024 1024"[^>]*>([\s\S]*)<\/svg>/.exec(
  readFileSync(source, "utf8").replace(/<!--[\s\S]*?-->/g, ""),
)?.[1];
if (!drawing) throw new Error(`${source} isn't drawn on the shared 1024 × 1024 canvas.`);

// The tile every app icon shares (DESIGN.md, App Icons): its fill and its outline.
const tilePattern = /<rect\b[^>]*\bwidth="896"[^>]*\/>/g;
const tile = drawing.match(tilePattern)?.join("");
if (!tile) throw new Error(`${source} doesn't have the shared 896 × 896 tile.`);
const glyph = drawing.replace(tilePattern, "").trim();
const tileColor = /\bfill="(#[0-9a-f]{6})"/i.exec(tile)?.[1] ?? "#0c0c0c";

const place = (content, scale, centerY) =>
  `<g transform="translate(${512 - 512 * scale} ${centerY - 512 * scale}) scale(${scale})">${content}</g>`;

// Drawn as lines, so it looks the same whatever fonts the machine has. Centered on 512, 512.
const lettering =
  '<g fill="none" stroke="#ffffff" stroke-width="36" stroke-linejoin="round" stroke-linecap="round">' +
  '<path d="M274 434V590H322A78 78 0 0 0 322 434Z"/>' +
  '<path d="M561 434H460V590H561M460 512H545"/>' +
  '<path d="M622 434L686 590L750 434"/></g>';

const svg = (content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${content}</svg>\n`;

const ribbon = `<path d="M64 664H960V760A200 200 0 0 1 760 960H264A200 200 0 0 1 64 760Z" fill="${values.fill}"/>`;
const icon = svg(tile + place(glyph, 0.8, 364) + ribbon + place(lettering, 1, 812));

// Android shows the middle two thirds of the layer, cut to the launcher's shape, often a circle.
const foreground = svg(
  place(glyph, 0.56, 415) +
    `<rect y="622" width="1024" height="402" fill="${values.fill}"/>` +
    place(lettering, 0.62, 712),
);
const background = svg(`<rect width="1024" height="1024" fill="${tileColor}"/>`);

mkdirSync(values.out, { recursive: true });
const write = (name, content) => writeFileSync(path.join(values.out, name), content);
write("icon-dev.svg", icon);
write("android-foreground.svg", foreground);
write("android-background.svg", background);
write(
  "dev-icon.json",
  `${JSON.stringify(
    {
      default: "icon-dev.svg",
      bg_color: tileColor,
      android_bg: "android-background.svg",
      android_fg: "android-foreground.svg",
      android_fg_scale: 100,
    },
    null,
    2,
  )}\n`,
);
console.log(`Wrote ${path.join(values.out, "icon-dev.svg")}`);
