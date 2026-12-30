import { describe, expect, it } from "vitest";
import { APP_SIGNATURES, resolveSignatureColors } from "../src/core/appSignatures.js";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrastWithWhite = (hex: string) => 1.05 / (luminance(hex) + 0.05);

describe("App signatures (APPS-155)", () => {
  it("lists each app once, with full hex colors", () => {
    expect(new Set(APP_SIGNATURES.map((app) => app.id)).size).toBe(APP_SIGNATURES.length);
    for (const app of APP_SIGNATURES) {
      for (const color of [app.fill, app.fillHover, app.text, app.lightFill, app.lightFillHover]) {
        if (color !== undefined) expect(color).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it("keeps white text readable on every fill, in both themes", () => {
    for (const app of APP_SIGNATURES) {
      for (const theme of ["dark", "light"] as const) {
        expect(contrastWithWhite(resolveSignatureColors(app, theme).fill), `${app.name}, ${theme}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("uses the light fill, also as text, on light surfaces", () => {
    const iconPicker = APP_SIGNATURES.find((app) => app.id === "icon-picker")!;
    expect(resolveSignatureColors(iconPicker, "light")).toEqual({ fill: "#875400", fillHover: "#6e4400", text: "#875400" });
    expect(resolveSignatureColors(iconPicker, "dark").text).toBe("#e0b062");
  });
});
