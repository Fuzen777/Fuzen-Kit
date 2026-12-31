import { useEffect, useRef, useState } from "react";
import { isReducedMotionActive } from "../core/primitives.js";
import { useMotionSpeed } from "./motionSpeed.js";

/**
 * Retains mounted state for `exitMs` after `open` flips `true -> false` so CSS exit
 * animations can complete cleanly. Skips retention immediately under Reduced Motion.
 */
export function useAnimatedPresence(
  open: boolean,
  exitMs: number,
  options?: { reducedMotion?: boolean; scopeRef?: React.RefObject<Element | null> },
): { mounted: boolean; closing: boolean } {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reduced = Boolean(options?.reducedMotion);
  const waitMs = exitMs / useMotionSpeed();

  if (open && (!mounted || closing)) {
    setMounted(true);
    setClosing(false);
  }

  useEffect(() => {
    if (open) {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    if (!mounted) return;
    if (reduced || isReducedMotionActive(options?.scopeRef?.current ?? null)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- immediate unmount under reduced motion
      setMounted(false);
      setClosing(false);
      return;
    }
    setClosing(true);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setMounted(false);
      setClosing(false);
    }, waitMs);
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [open, mounted, waitMs, reduced, options?.scopeRef]);

  return { mounted, closing };
}
