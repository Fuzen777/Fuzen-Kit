import type { ReactNode } from "react";

/** Kept here instead of in `ICONS`, so a change to one doesn't touch the components that use those. */
const draw = (path: string, strokeWidth = 2): ReactNode => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={path} />
  </svg>
);

export const EDITOR_ICONS = {
  bold: draw("M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"),
  italic: draw("M19 4h-9M14 20H5M15 4 9 20"),
  // As tall as the letters beside it, with its line below them.
  underline: draw("M6 4v9a6 6 0 0 0 12 0V4M6 23h12"),
  strike: draw("M16 4H9a3 3 0 0 0-2.83 4M14 12a4 4 0 0 1 0 8H6M4 12h16"),
  code: draw("m16 18 6-6-6-6M8 6l-6 6 6 6"),
  link: draw("M9 17H7A5 5 0 0 1 7 7h2M15 7h2a5 5 0 1 1 0 10h-2M8 12h8"),
  highlight: draw("m9 11-6 6v3h9l3-3M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"),
  sub: draw("m4 5 8 8M12 5l-8 8M20 19h-4c0-1.5.4-2 1.5-2.5S20 15.3 20 14c0-.5-.2-.9-.5-1.2a2 2 0 0 0-3.4.7"),
  sup: draw("m4 19 8-8M12 19l-8-8M20 12h-4c0-1.5.4-2 1.5-2.5S20 8.3 20 7c0-.5-.2-.9-.5-1.2a2 2 0 0 0-3.4.7"),
  key: draw("M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M9 8v8M15 8l-5 4 5 4"),
  clear: draw("M4 7V4h16v3M5 20h6M13 4 8 20M15 15l5 5M20 15l-5 5"),
  heading: draw("M6 4v16M18 4v16M6 12h12"),
  bullet: draw("M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"),
  numbered: draw("M10 6h11M10 12h11M10 18h11M4 4h1v6M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"),
  checklist: draw("m9 11 3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"),
  quote: draw("M4 17c3 0 5-2 5-6V6H4v6h3M14 17c3 0 5-2 5-6V6h-5v6h3"),
  codeblock: draw("M4 3h16v18H4zM10 9l-3 3 3 3M14 9l3 3-3 3"),
  table: draw("M3 3h18v18H3zM3 9h18M3 15h18M12 3v18"),
  callout: draw("M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"),
  plus: draw("M12 5v14M5 12h14"),
  more: draw("M5 12h.01M12 12h.01M19 12h.01", 3.5),
  fold: draw("m7 20 5-5 5 5M7 4l5 5 5-5"),
  chevron: draw("m6 9 6 6 6-6"),
  up: draw("M12 19V5M5 12l7-7 7 7"),
  down: draw("M12 5v14M19 12l-7 7-7-7"),
  left: draw("M19 12H5M12 19l-7-7 7-7"),
  right: draw("M5 12h14M12 5l7 7-7 7"),
  bin: draw("M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"),
  align: draw("M3 6h18M3 12h10M3 18h14"),
} as const;
