import type { StatusTone } from "./primitives.js";

export type BadgeTone = StatusTone | "signature";

/** `square` when several badges sit together, `round` when only one is expected. */
export type BadgeShape = "square" | "round";
