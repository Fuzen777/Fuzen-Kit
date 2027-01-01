import { useState, type CSSProperties, type ReactNode } from "react";
import { DRAWN_CHECK_SVG } from "../core/primitives.js";
import { MOTION_MS } from "../core/motionMs.js";

export type WizardPace = "repeat" | "onboarding";

export interface WizardStep {
  id: string;
  label: string;
  description?: string;
}

export interface WizardStepperProps {
  steps: readonly WizardStep[];
  activeIndex: number;
  /** Animation duration preset: `"repeat"` (`520 ms`, default) or `"onboarding"` (`800 ms`). */
  pace?: WizardPace;
  /** Explicit duration override in milliseconds (overrides `pace`). */
  durationMs?: number;
  /** Optional callback allowing users to click completed steps (`index < activeIndex`) to go back. */
  onStepSelect?: (index: number) => void;
  /** Optional body content wrapped in a directional `±18 px` horizontal slide container. */
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  "aria-label"?: string;
}

export function resolveWizardDurationMs(
  pace: WizardPace = "repeat",
  durationMs?: number,
): number {
  if (typeof durationMs === "number" && Number.isFinite(durationMs) && durationMs >= 0) {
    return durationMs;
  }
  return pace === "onboarding" ? 800 : MOTION_MS.step;
}

/**
 * Shared `DESIGN.md` Wizard Stepper (`1C` Semantic Green progress + crisp neutral active circle).
 * Tracks step transitions for parallel connector sweep + checkmark draw and directional `±18 px`
 * step body slides.
 */
export function WizardStepper({
  steps,
  activeIndex,
  pace = "repeat",
  durationMs,
  onStepSelect,
  children,
  className,
  style,
  "aria-label": ariaLabel = "Progress Steps",
}: WizardStepperProps) {
  const clampedActive = Math.max(0, Math.min(activeIndex, Math.max(0, steps.length - 1)));
  const resolvedMs = resolveWizardDurationMs(pace, durationMs);

  const [navState, setNavState] = useState<{
    index: number;
    direction: "next" | "prev";
    transitioned: boolean;
  }>({ index: clampedActive, direction: "next", transitioned: false });

  if (navState.index !== clampedActive) {
    setNavState({
      index: clampedActive,
      direction: clampedActive >= navState.index ? "next" : "prev",
      transitioned: true,
    });
  }

  const direction =
    navState.index !== clampedActive
      ? clampedActive >= navState.index
        ? "next"
        : "prev"
      : navState.direction;
  const hasTransitioned = navState.transitioned || navState.index !== clampedActive;

  const mergedStyle: CSSProperties = {
    ...style,
    ["--fui-wizard-dur" as string]: `${resolvedMs}ms`,
  };

  return (
    <div
      className={className ? `fui-wizard ${className}` : "fui-wizard"}
      style={mergedStyle}
      data-pace={pace}
    >
      <ol className="fui-wizard-stepper" aria-label={ariaLabel}>
        {steps.map((step, index) => {
          const state =
            index < clampedActive ? "done" : index === clampedActive ? "active" : "upcoming";
          const clickable = Boolean(onStepSelect && state === "done");
          const isLast = index === steps.length - 1;
          const fillActive = index < clampedActive;

          const circleContent =
            state === "done" ? (
              <span
                className="fui-wizard-check"
                dangerouslySetInnerHTML={{ __html: DRAWN_CHECK_SVG }}
              />
            ) : (
              String(index + 1)
            );

          return (
            <li
              key={step.id}
              className={isLast ? "fui-wizard-item fui-wizard-item--last" : "fui-wizard-item"}
              data-state={state}
              aria-current={state === "active" ? "step" : undefined}
            >
              <div className="fui-wizard-node" data-state={state}>
                {clickable ? (
                  <button
                    type="button"
                    className="fui-wizard-circle fui-wizard-circle--btn"
                    data-state={state}
                    aria-label={`Go back to ${step.label}`}
                    onClick={() => onStepSelect?.(index)}
                  >
                    {circleContent}
                  </button>
                ) : (
                  <span
                    className="fui-wizard-circle"
                    data-state={state}
                    data-pop={state === "active" && hasTransitioned ? "true" : undefined}
                  >
                    {circleContent}
                  </span>
                )}
                <span className="fui-wizard-label fui-truncate-lines">{step.label}</span>
              </div>
              {!isLast && (
                <div className="fui-wizard-track" aria-hidden="true">
                  <div
                    className="fui-wizard-fill"
                    data-filled={fillActive ? "true" : "false"}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {children !== undefined && children !== null && (
        <div className="fui-wizard-body-wrap">
          <div
            key={steps[clampedActive]?.id ?? clampedActive}
            className={
              hasTransitioned
                ? direction === "next"
                  ? "fui-wizard-body fui-wizard-slide-next"
                  : "fui-wizard-body fui-wizard-slide-prev"
                : "fui-wizard-body"
            }
            data-direction={direction}
          >
            {children}
          </div>
        </div>
      )}
    </div>
  );
}
