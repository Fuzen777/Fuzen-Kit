import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { triggerElementShake } from "../src/core/primitives.js";
import { motionSpeedContext } from "../src/react/motionSpeed.js";
import { useAnimatedPresence } from "../src/react/useAnimatedPresence.js";

function Panel({ open }: { open: boolean }) {
  const { mounted, closing } = useAnimatedPresence(open, 100);
  return mounted ? <div data-testid="panel" data-closing={closing} /> : null;
}

describe("playback speed for design tools", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("removes a closing panel on time without a speed", () => {
    const { rerender } = render(<Panel open />);
    rerender(<Panel open={false} />);
    expect(screen.getByTestId("panel").dataset.closing).toBe("true");
    act(() => vi.advanceTimersByTime(101));
    expect(screen.queryByTestId("panel")).toBeNull();
  });

  it("keeps a closing panel until its slowed animation has ended", () => {
    const at = (open: boolean) => (
      <motionSpeedContext.Provider value={0.25}>
        <Panel open={open} />
      </motionSpeedContext.Provider>
    );
    const { rerender } = render(at(true));
    rerender(at(false));
    act(() => vi.advanceTimersByTime(390));
    expect(screen.queryByTestId("panel")).not.toBeNull();
    act(() => vi.advanceTimersByTime(20));
    expect(screen.queryByTestId("panel")).toBeNull();
  });

  it("lets a slowed shake play out, and ends a normal one on time", () => {
    const field = document.createElement("div");
    triggerElementShake(field);
    vi.advanceTimersByTime(1000);
    expect(field.classList.contains("fui-shake")).toBe(false);

    field.getAnimations = () => [{ playbackRate: 0.1, playState: "running" } as Animation];
    triggerElementShake(field);
    vi.advanceTimersByTime(1000);
    expect(field.classList.contains("fui-shake")).toBe(true);
    field.dispatchEvent(new Event("animationend"));
    expect(field.classList.contains("fui-shake")).toBe(false);
  });
});
