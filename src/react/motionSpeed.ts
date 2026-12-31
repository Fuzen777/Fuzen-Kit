import { createContext, useContext } from "react";

/**
 * Playback speed of the components inside it, for design tools that show animations in slow motion
 * (`0.25` is a quarter of the normal speed). It only stretches the timers that wait for an animation
 * to end, so the tool slows the animations themselves. Apps never set it: without it, the speed is 1.
 */
export const motionSpeedContext = createContext(1);

/** The playback speed, 1 in every app. Divide a wait for an animation by it. */
export function useMotionSpeed(): number {
  const speed = useContext(motionSpeedContext);
  return speed > 0 ? speed : 1;
}
