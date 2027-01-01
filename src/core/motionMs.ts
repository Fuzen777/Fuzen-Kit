/**
 * How long the animations in `styles.css` last, in ms, for the code that waits for one to end. Each name is its
 * `--fui-motion-*` variable there, and a test keeps the two equal.
 */
export const MOTION_MS = {
  press: 80,
  fast: 120,
  exit: 220,
  "dialog-in": 380,
  "dialog-out": 240,
  swap: 390,
  "swap-out": 290,
  "fold-in": 370,
  "fold-out": 300,
  quick: 320,
  surface: 360,
  micro: 400,
  pop: 420,
  move: 440,
  glide: 450,
  toast: 460,
  step: 520,
  "sheet-in": 560,
  "panel-in": 680,
  "panel-out": 480,
  check: 660,
  shake: 390,
} as const;

/** What leaves is kept this much longer, because its animation only starts at the next frame, later still on a busy page. */
export const MOTION_MARGIN_MS = 40;
