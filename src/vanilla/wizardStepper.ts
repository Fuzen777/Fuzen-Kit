import { DRAWN_CHECK_SVG } from "../core/primitives.js";

export type VanillaWizardPace = "repeat" | "onboarding";

export interface VanillaWizardStep {
  id: string;
  label: string;
  description?: string;
}

export interface VanillaWizardStepperOptions {
  steps: readonly VanillaWizardStep[];
  activeIndex: number;
  pace?: VanillaWizardPace;
  durationMs?: number;
  onStepSelect?: (index: number) => void;
  renderBody?: (step: VanillaWizardStep, index: number) => Node | string | null;
  ariaLabel?: string;
  className?: string;
}

export interface VanillaWizardStepperHandle {
  el: HTMLDivElement;
  update(next: Partial<VanillaWizardStepperOptions>): void;
  destroy(): void;
}

function getDurationMs(pace: VanillaWizardPace = "repeat", durationMs?: number): number {
  if (typeof durationMs === "number" && Number.isFinite(durationMs) && durationMs >= 0) {
    return durationMs;
  }
  return pace === "onboarding" ? 400 : 260;
}

/**
 * Vanilla DOM `WizardStepper` matching the React `1C` Semantic Green progress + neutral active bar.
 */
export function createWizardStepper(
  initial: VanillaWizardStepperOptions,
): VanillaWizardStepperHandle {
  const opts: VanillaWizardStepperOptions = { ...initial };
  const root = document.createElement("div");
  const list = document.createElement("ol");
  list.className = "fui-wizard-stepper";
  const bodyWrap = document.createElement("div");
  bodyWrap.className = "fui-wizard-body-wrap";
  root.appendChild(list);

  let prevActive = Math.max(0, Math.min(opts.activeIndex, Math.max(0, opts.steps.length - 1)));
  let hasTransitioned = false;
  let lastDirection: "next" | "prev" = "next";
  let cleanups: Array<() => void> = [];

  const clearListeners = () => {
    for (const fn of cleanups) fn();
    cleanups = [];
  };

  function render(): void {
    clearListeners();
    const clamped = Math.max(0, Math.min(opts.activeIndex, Math.max(0, opts.steps.length - 1)));
    if (clamped !== prevActive) {
      lastDirection = clamped >= prevActive ? "next" : "prev";
      hasTransitioned = true;
      prevActive = clamped;
    }

    const pace = opts.pace ?? "repeat";
    const dur = getDurationMs(pace, opts.durationMs);
    root.className = opts.className ? `fui-wizard ${opts.className}` : "fui-wizard";
    root.dataset.pace = pace;
    root.style.setProperty("--fui-wizard-dur", `${dur}ms`);
    list.setAttribute("aria-label", opts.ariaLabel ?? "Progress Steps");

    const frag = document.createDocumentFragment();
    opts.steps.forEach((step, index) => {
      const state = index < clamped ? "done" : index === clamped ? "active" : "upcoming";
      const isLast = index === opts.steps.length - 1;
      const li = document.createElement("li");
      li.className = isLast ? "fui-wizard-item fui-wizard-item--last" : "fui-wizard-item";
      li.dataset.state = state;
      if (state === "active") li.setAttribute("aria-current", "step");

      const node = document.createElement("div");
      node.className = "fui-wizard-node";
      node.dataset.state = state;

      const clickable = Boolean(opts.onStepSelect && state === "done");
      const circle = document.createElement(clickable ? "button" : "span");
      circle.className = clickable
        ? "fui-wizard-circle fui-wizard-circle--btn"
        : "fui-wizard-circle";
      circle.dataset.state = state;
      if (state === "active" && hasTransitioned) {
        circle.dataset.pop = "true";
      }
      if (clickable && circle instanceof HTMLButtonElement) {
        circle.type = "button";
        circle.setAttribute("aria-label", `Go back to ${step.label}`);
        const handler = () => opts.onStepSelect?.(index);
        circle.addEventListener("click", handler);
        cleanups.push(() => circle.removeEventListener("click", handler));
      }
      if (state === "done") {
        const check = document.createElement("span");
        check.className = "fui-wizard-check";
        check.innerHTML = DRAWN_CHECK_SVG;
        circle.appendChild(check);
      } else {
        circle.textContent = String(index + 1);
      }

      const label = document.createElement("span");
      label.className = "fui-wizard-label fui-truncate-lines";
      label.textContent = step.label;
      node.append(circle, label);
      li.appendChild(node);

      if (!isLast) {
        const track = document.createElement("div");
        track.className = "fui-wizard-track";
        track.setAttribute("aria-hidden", "true");
        const fill = document.createElement("div");
        fill.className = "fui-wizard-fill";
        fill.dataset.filled = index < clamped ? "true" : "false";
        track.appendChild(fill);
        li.appendChild(track);
      }

      frag.appendChild(li);
    });
    list.replaceChildren(frag);

    if (opts.renderBody && opts.steps[clamped]) {
      const content = opts.renderBody(opts.steps[clamped]!, clamped);
      if (content !== null && content !== undefined) {
        const body = document.createElement("div");
        body.className = hasTransitioned
          ? lastDirection === "next"
            ? "fui-wizard-body fui-wizard-slide-next"
            : "fui-wizard-body fui-wizard-slide-prev"
          : "fui-wizard-body";
        body.dataset.direction = lastDirection;
        if (typeof content === "string") body.textContent = content;
        else body.appendChild(content);
        bodyWrap.replaceChildren(body);
        if (!bodyWrap.parentNode) root.appendChild(bodyWrap);
      } else {
        bodyWrap.remove();
      }
    } else {
      bodyWrap.remove();
    }
  }

  render();

  return {
    el: root,
    update(next) {
      Object.assign(opts, next);
      render();
    },
    destroy() {
      clearListeners();
      root.remove();
    },
  };
}
