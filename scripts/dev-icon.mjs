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
import { buildDevAppIconSvg } from "../dist/core/appIcon.js";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { fill: { type: "string" }, out: { type: "string" } },
});
const [source] = positionals;
if (!source || !values.out || !/^#[0-9a-f]{6}$/i.test(values.fill ?? "")) {
  console.error("Usage: node scripts/dev-icon.mjs <icon.svg> --fill <#rrggbb> --out <folder>");
  process.exit(1);
}

const { iconSvg, androidForegroundSvg, androidBackgroundSvg, tileColor } = buildDevAppIconSvg({
  sourceSvg: readFileSync(source, "utf8"),
  sourceLabel: source,
  fill: values.fill,
});

mkdirSync(values.out, { recursive: true });
const write = (name, content) => writeFileSync(path.join(values.out, name), content);
write("icon-dev.svg", iconSvg);
write("android-foreground.svg", androidForegroundSvg);
write("android-background.svg", androidBackgroundSvg);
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
