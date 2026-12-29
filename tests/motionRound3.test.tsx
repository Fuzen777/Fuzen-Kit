import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { WizardStepper } from "../src/react/WizardStepper.js";
import {
  ActiveRunStatus,
  Lightbox,
  Skeleton,
  SkeletonReveal,
  StreamingText,
} from "../src/react/MotionRound3.js";
import { createWizardStepper } from "../src/vanilla/wizardStepper.js";
import {
  createActiveRunStatus,
  createLightbox,
  createSkeletonReveal,
  createStreamingText,
} from "../src/vanilla/motionRound3.js";

const STEPS = [
  { id: "source", label: "Source" },
  { id: "options", label: "Options" },
  { id: "review", label: "Review" },
];

describe("Motion Round 3 Primitives (APPS-108)", () => {
  it("renders React WizardStepper with pacing vars, click-back on done steps, and directional slide", () => {
    const onSelect = vi.fn();
    const { container, rerender } = render(
      <WizardStepper steps={STEPS} activeIndex={0} pace="repeat" onStepSelect={onSelect}>
        <p>Step 1 Body</p>
      </WizardStepper>,
    );
    const root = container.querySelector(".fui-wizard") as HTMLElement;
    expect(root.style.getPropertyValue("--fui-wizard-dur")).toBe("260ms");

    rerender(
      <WizardStepper steps={STEPS} activeIndex={1} pace="onboarding" onStepSelect={onSelect}>
        <p>Step 2 Body</p>
      </WizardStepper>,
    );
    expect(root.style.getPropertyValue("--fui-wizard-dur")).toBe("400ms");
    expect(container.querySelector(".fui-wizard-slide-next")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Go back to Source" }));
    expect(onSelect).toHaveBeenCalledWith(0);

    rerender(
      <WizardStepper steps={STEPS} activeIndex={0} durationMs={180} onStepSelect={onSelect}>
        <p>Step 1 Body</p>
      </WizardStepper>,
    );
    expect(root.style.getPropertyValue("--fui-wizard-dur")).toBe("180ms");
    expect(container.querySelector(".fui-wizard-slide-prev")).not.toBeNull();
  });

  it("renders ActiveRunStatus, StreamingText (stable keys + newlines), and SkeletonReveal", () => {
    const { container } = render(<ActiveRunStatus label="Translating…" variant="pill" />);
    expect(screen.getByRole("status").dataset.variant).toBe("pill");
    expect(container.querySelector(".fui-shimmer-text")?.textContent).toBe("Translating…");

    const stream = render(<StreamingText text={"Hello world"} />);
    expect(stream.container.querySelectorAll(".fui-stream-word--enter")).toHaveLength(0);
    stream.rerender(<StreamingText text={"Hello world\nnext line"} />);
    expect(stream.container.querySelectorAll("br")).toHaveLength(1);
    const entered = Array.from(
      stream.container.querySelectorAll(".fui-stream-word--enter"),
    ).map((n) => n.textContent);
    expect(entered).toEqual(["next", "line"]);

    const skel = render(
      <SkeletonReveal loading={true} skeleton={<Skeleton width={120} height={24} />}>
        <div>Loaded Content</div>
      </SkeletonReveal>,
    );
    expect(skel.container.querySelector(".fui-skeleton")).not.toBeNull();
    skel.rerender(
      <SkeletonReveal loading={false} skeleton={<Skeleton width={120} height={24} />}>
        <div>Loaded Content</div>
      </SkeletonReveal>,
    );
    expect(skel.container.querySelector(".fui-skeleton-content--reveal")).not.toBeNull();
    expect(skel.getByText("Loaded Content")).toBeTruthy();
  });

  it("renders portaled Lightbox with Escape/backdrop close and focus restore", () => {
    const onClose = vi.fn();
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();

    const { rerender } = render(
      <Lightbox open={true} onClose={onClose} ariaLabel="Cover Preview">
        <img alt="Cover" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" />
      </Lightbox>,
    );
    const dialog = screen.getByRole("dialog", { name: "Cover Preview" });
    expect(document.activeElement).toBe(dialog);
    expect(document.documentElement.dataset.fuiModalOpen).toBe("true");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    const scrim = dialog.parentElement as HTMLElement;
    fireEvent.mouseDown(scrim);
    expect(onClose).toHaveBeenCalledTimes(2);

    rerender(
      <Lightbox open={false} onClose={onClose}>
        <div />
      </Lightbox>,
    );
    expect(document.activeElement).toBe(opener);
    expect(document.documentElement.dataset.fuiModalOpen).toBeUndefined();
    opener.remove();
  });

  it("supports Vanilla Round 3 factories", () => {
    const wizard = createWizardStepper({
      steps: STEPS,
      activeIndex: 0,
      renderBody: (step) => step.label,
    });
    document.body.appendChild(wizard.el);
    wizard.update({ activeIndex: 1 });
    expect(wizard.el.querySelector(".fui-wizard-slide-next")).not.toBeNull();
    wizard.destroy();

    const run = createActiveRunStatus({ label: "Running…", variant: "inline" });
    document.body.appendChild(run.el);
    expect(run.el.textContent).toBe("Running…");
    run.destroy();

    const stream = createStreamingText({ text: "One" });
    document.body.appendChild(stream.el);
    stream.setText("One two");
    expect(stream.el.querySelectorAll(".fui-stream-word--enter")).toHaveLength(1);
    stream.destroy();

    const content = document.createElement("span");
    content.textContent = "Ready";
    const skel = createSkeletonReveal({
      loading: true,
      skeleton: document.createElement("div"),
      content,
    });
    document.body.appendChild(skel.el);
    skel.setLoading(false);
    expect(skel.el.querySelector(".fui-skeleton-content--reveal")).not.toBeNull();
    skel.destroy();

    const lbContent = document.createElement("p");
    lbContent.textContent = "Zoomed";
    const lb = createLightbox({ content: lbContent });
    lb.open();
    expect(lb.isOpen()).toBe(true);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(lb.isOpen()).toBe(false);
    lb.destroy();
  });
});
