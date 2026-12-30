/** Clicks after which a button that shrinks to its icon counts as learned. */
export const LEARNED_LABEL_USES = 3;

export interface LearnedLabelState {
  /** Clicks counted so far. */
  uses: number;
  /** The user asked for labels to always show. */
  alwaysShowLabel?: boolean;
  hoveredOrFocused?: boolean;
}

/** Whether a button that shrinks to its icon shows its label right now. */
export function isLearnedLabelShown({ uses, alwaysShowLabel, hoveredOrFocused }: LearnedLabelState): boolean {
  return Boolean(alwaysShowLabel || hoveredOrFocused) || uses < LEARNED_LABEL_USES;
}
