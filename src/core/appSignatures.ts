/**
 * Signature colors of every Fuzen app, matching the table in `DESIGN.md › Color › Signature Color`.
 * The only copy: previews such as Fuzen-Lab read it from here.
 */

export type AppSignatureId =
  | "kotodama"
  | "tsundoku"
  | "shirei"
  | "koma"
  | "markdown-bbcode"
  | "kagen"
  | "hodoku"
  | "icon-picker"
  | "karakuri"
  | "fuzen-demo";

export interface AppSignature {
  id: AppSignatureId;
  name: string;
  hue: string;
  fill: string;
  fillHover: string;
  /** The fill on light surfaces, for apps that need a darker one there. */
  lightFill?: string;
  lightFillHover?: string;
  text: string;
}

export interface AppSignatureColors {
  fill: string;
  fillHover: string;
  text: string;
}

export const APP_SIGNATURES: readonly AppSignature[] = [
  { id: "kotodama", name: "Kotodama", hue: "Pink", fill: "#e60076", fillHover: "#f6339a", text: "#fb64b6" },
  { id: "tsundoku", name: "Tsundoku", hue: "Ai-iro Indigo", fill: "#236e98", fillHover: "#2a7aa8", text: "#79b4da" },
  { id: "shirei", name: "Shirei", hue: "Blue", fill: "#155dfc", fillHover: "#2b7fff", text: "#51a2ff" },
  { id: "koma", name: "Koma", hue: "Blue", fill: "#155dfc", fillHover: "#2b7fff", text: "#51a2ff" },
  { id: "markdown-bbcode", name: "Markdown BBCode", hue: "Warm Amber", fill: "#b45309", fillHover: "#d97706", text: "#f4b570" },
  { id: "kagen", name: "Kagen", hue: "Gold", fill: "#8f6b14", fillHover: "#a87e18", text: "#e0bf62" },
  { id: "hodoku", name: "Hodoku", hue: "Murasaki Purple", fill: "#7e4a9e", fillHover: "#935cb6", text: "#c9a0e0" },
  {
    id: "icon-picker",
    name: "Icon Picker",
    hue: "Folder Amber",
    fill: "#8f5c00",
    fillHover: "#9e6700",
    lightFill: "#875400",
    lightFillHover: "#6e4400",
    text: "#e0b062",
  },
  { id: "karakuri", name: "Karakuri", hue: "Violet", fill: "#5b50d6", fillHover: "#6a60e0", text: "#aaa3ff" },
  { id: "fuzen-demo", name: "Fuzen-Demo", hue: "Teal", fill: "#0f766e", fillHover: "#118a80", text: "#2dd4bf" },
];

/** An app's signature colors on dark or light surfaces. Light reuses the fill as its text color. */
export function resolveSignatureColors(
  signature: Pick<AppSignature, "fill" | "fillHover" | "lightFill" | "lightFillHover" | "text">,
  theme: "dark" | "light",
): AppSignatureColors {
  if (theme === "dark") return { fill: signature.fill, fillHover: signature.fillHover, text: signature.text };
  const fill = signature.lightFill ?? signature.fill;
  return { fill, fillHover: signature.lightFillHover ?? signature.fillHover, text: fill };
}
