import { describe, expect, it } from "vitest";
import {
  APP_ICON_TILE,
  buildAndroidAdaptiveIconSvg,
  buildAppIconSvg,
  buildDevAppIconSvg,
  DEV_LETTERING_SVG,
  extractAppIconParts,
} from "../src/core/appIcon.js";

describe("App Icon Tile Builders (APPS-063)", () => {
  it("builds 3B app icons from both glyphPath (24×24) and raw glyphSvg (1024×1024)", () => {
    const fromPath = buildAppIconSvg({
      glyphPath: "M12 2L2 22h20z",
      color: "#60a5fa",
      ariaHidden: true,
    });
    expect(fromPath).toContain(`width="${APP_ICON_TILE.size}"`);
    expect(fromPath).toContain(`rx="${APP_ICON_TILE.rx}"`);
    expect(fromPath).toContain('fill="#0c0c0c"');
    expect(fromPath).toContain('stroke="#404040"');
    expect(fromPath).toContain('stroke-width="16"');
    expect(fromPath).toContain("translate(224 224) scale(24)");
    expect(fromPath).toContain('stroke="#60a5fa"');
    expect(fromPath).toContain('aria-hidden="true"');

    const fromRaw = buildAppIconSvg({
      glyphSvg: '<circle cx="512" cy="512" r="200" fill="#05df72"/>',
    });
    expect(fromRaw).toContain('<circle cx="512" cy="512" r="200" fill="#05df72"/>');
  });

  it("extracts tile parts and builds Dev and Android adaptive icon SVGs", () => {
    const base = buildAppIconSvg({
      glyphPath: "M5 12h14",
      color: "#c084fc",
    });
    const parts = extractAppIconParts(base, "demo.svg");
    expect(parts.tileColor).toBe("#0c0c0c");
    expect(parts.glyphSvg).toContain("M5 12h14");

    const dev = buildDevAppIconSvg({ sourceSvg: base, fill: "#7c3aed" });
    expect(dev.iconSvg).toContain('fill="#7c3aed"');
    expect(dev.iconSvg).toContain(DEV_LETTERING_SVG);
    expect(dev.androidForegroundSvg).toContain("scale(0.56)");
    expect(dev.androidBackgroundSvg).toContain('fill="#0c0c0c"');

    const adaptive = buildAndroidAdaptiveIconSvg({ sourceSvg: base });
    expect(adaptive.foregroundSvg).toContain("scale(0.66)");
    expect(adaptive.backgroundSvg).toContain('fill="#0c0c0c"');
  });

  it("rejects invalid hex colors, missing viewBox, or missing 896 tile", () => {
    expect(() =>
      buildDevAppIconSvg({
        glyphSvg: "<circle/>",
        fill: "red",
      }),
    ).toThrow(/Invalid hex fill color/);

    expect(() => extractAppIconParts('<svg viewBox="0 0 24 24"></svg>', "bad.svg")).toThrow(
      /1024 × 1024/,
    );
    expect(() =>
      extractAppIconParts('<svg viewBox="0 0 1024 1024"><circle/></svg>', "notile.svg"),
    ).toThrow(/896 × 896/);
  });
});
