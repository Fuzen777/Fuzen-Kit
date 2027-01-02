import { useLayoutEffect, useState, type RefObject } from "react";
import { blurBehind, type BlurScope, type BlurStrength } from "../core/pageBlur.js";

/**
 * Blurs what is behind an overlay while it is `open`. Returns what goes at the end of the class of its dark layer,
 * which then drops its own blur. It is kept while the overlay closes.
 */
export function useBlurBehind(open: boolean, overlayRef: RefObject<Element | null>, scope: BlurScope, strength: BlurStrength = "strong"): "" | " fui-over-page" {
  const [coversAll, setCoversAll] = useState(false);
  useLayoutEffect(() => {
    if (!open) return;
    const blur = blurBehind(overlayRef.current, scope, strength);
    setCoversAll(blur.coversAll);
    return blur.release;
  }, [open, overlayRef, scope, strength]);
  return coversAll ? " fui-over-page" : "";
}
