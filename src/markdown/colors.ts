export interface TextColor {
  id: string;
  name: string;
  /** What is written in the Markdown, the same as in Markdown BBCode. */
  saved: string;
  /** What is shown, readable on fields and cards. `styles.css` holds the same values under `.fui-text-color`. */
  dark: string;
  light: string;
}

export const TEXT_COLORS: readonly TextColor[] = [
  { id: "red", name: "Red", saved: "#dc4c4c", dark: "#ff6467", light: "#b3261e" },
  { id: "orange", name: "Orange", saved: "#d96926", dark: "#ff8a4c", light: "#a8440c" },
  { id: "amber", name: "Amber", saved: "#c27e13", dark: "#ffb900", light: "#8a5200" },
  { id: "yellow", name: "Yellow", saved: "#a38a0c", dark: "#f0d33c", light: "#756200" },
  { id: "lime", name: "Lime", saved: "#63991e", dark: "#a3d94f", light: "#47720f" },
  { id: "green", name: "Green", saved: "#2c9655", dark: "#05df72", light: "#0f7b0f" },
  { id: "teal", name: "Teal", saved: "#1a9486", dark: "#2dd4bf", light: "#0f766e" },
  { id: "cyan", name: "Cyan", saved: "#1c8bb3", dark: "#4cc9f0", light: "#0b6e91" },
  { id: "blue", name: "Blue", saved: "#3d7be6", dark: "#60a5fa", light: "#1d4ed8" },
  { id: "purple", name: "Purple", saved: "#8b5ce6", dark: "#c084fc", light: "#7e22ce" },
  { id: "pink", name: "Pink", saved: "#d64c93", dark: "#fb7ab8", light: "#b01868" },
  { id: "gray", name: "Gray", saved: "#7c828d", dark: "#a1a1a1", light: "#636363" },
];

/** The palette color saved with this code, if it is one. */
export function findTextColor(saved: string): TextColor | undefined {
  const code = saved.trim().toLowerCase();
  return TEXT_COLORS.find((color) => color.saved === code);
}

/** The opening tag that gives text this color. `</span>` closes it. */
export function textColorTag(color: TextColor): string {
  return `<span style="color: ${color.saved}">`;
}
