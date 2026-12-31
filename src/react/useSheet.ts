import { useCallback, useEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import { attachSheetSwipe, isSheetWidth, watchKeyboardInset, watchSheetWidth } from "../core/sheet.js";

export interface SheetOptions {
  /** Whether this dialog may be a bottom sheet at all. */
  enabled: boolean;
  /** It is one in windows narrower than this. */
  belowPx: number;
  open: boolean;
  /** Leave it out where swiping must not close the dialog. */
  onSwipeAway?: () => void;
  backdropRef: RefObject<HTMLElement | null>;
  sheetRef: RefObject<HTMLElement | null>;
}

/** Whether a dialog is a bottom sheet now. While it is one, it can be swiped away and stays above the keyboard. */
export function useSheet({ enabled, belowPx, open, onSwipeAway, backdropRef, sheetRef }: SheetOptions): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => (enabled ? watchSheetWidth(belowPx, onChange) : () => {}),
    [enabled, belowPx],
  );
  const read = () => enabled && isSheetWidth(belowPx);
  const isSheet = useSyncExternalStore(subscribe, read, () => false);

  const onSwipeAwayRef = useRef(onSwipeAway);
  useEffect(() => {
    onSwipeAwayRef.current = onSwipeAway;
  }, [onSwipeAway]);

  const canSwipe = onSwipeAway !== undefined;
  useEffect(() => {
    if (!open || !isSheet || !canSwipe || !sheetRef.current) return;
    return attachSheetSwipe(sheetRef.current, { onDismiss: () => onSwipeAwayRef.current?.() });
  }, [open, isSheet, canSwipe, sheetRef]);

  useEffect(() => {
    if (!open || !isSheet || !backdropRef.current) return;
    return watchKeyboardInset(backdropRef.current);
  }, [open, isSheet, backdropRef]);

  return isSheet;
}
