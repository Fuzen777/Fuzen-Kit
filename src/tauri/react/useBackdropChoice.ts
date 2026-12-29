import { useCallback, useSyncExternalStore } from "react";
import {
  getBackdropChoices,
  saveBackdropChoice,
  watchBackdropChoices,
  type BackdropChoice,
  type BackdropTheme,
} from "../../core/backdrop.js";

/** What `theme` shows behind the window, and what saves another choice for that theme only. */
export function useBackdropChoice(theme: BackdropTheme): [BackdropChoice, (next: BackdropChoice) => void] {
  const choices = useSyncExternalStore(watchBackdropChoices, getBackdropChoices, getBackdropChoices);
  const save = useCallback((next: BackdropChoice) => saveBackdropChoice(theme, next), [theme]);
  return [choices[theme], save];
}
