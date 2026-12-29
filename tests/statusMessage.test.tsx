import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StatusMessage } from "../src/react/index.js";
import { createStatusMessage } from "../src/vanilla/index.js";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("StatusMessage (React & Vanilla)", () => {
  it("renders all four tones with correct ARIA roles, selectable detail, and ordered actions", () => {
    const onFix = vi.fn();
    const onSkip = vi.fn();
    const onDismiss = vi.fn();

    const { rerender } = render(
      <StatusMessage
        tone="error"
        title="Sync Failed"
        message="Couldn't reach GitHub. Check your connection, then try again."
        detail="ERR_CONNECTION_TIMED_OUT"
        secondaryAction={{ label: "Dismiss Later", onClick: onSkip }}
        primaryAction={{ label: "Retry Sync", onClick: onFix }}
        onDismiss={onDismiss}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert.dataset.tone).toBe("error");
    expect(screen.getByText("Sync Failed")).toBeInTheDocument();
    const detail = screen.getByText("ERR_CONNECTION_TIMED_OUT");
    expect(detail.dataset.mono).toBe("true");

    const actionButtons = alert.querySelectorAll<HTMLButtonElement>(".fui-status-message-actions button");
    expect(actionButtons).toHaveLength(2);
    expect(actionButtons[0].className).toContain("fui-btn-boxless");
    expect(actionButtons[0].textContent).toBe("Dismiss Later");
    expect(actionButtons[1].className).toContain("fui-btn-fix");
    expect(actionButtons[1].dataset.tone).toBe("error");
    expect(actionButtons[1].textContent).toBe("Retry Sync");

    fireEvent.click(actionButtons[0]);
    fireEvent.click(actionButtons[1]);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onFix).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll("[title]")).toHaveLength(0);

    for (const tone of ["warning", "success", "neutral"] as const) {
      rerender(
        <StatusMessage
          tone={tone}
          message={`Notice (${tone})`}
          detail="Proportional note"
          detailMono={false}
          primaryAction={{ label: "Fix Now", onClick: onFix }}
        />,
      );
      const status = screen.getByRole("status");
      expect(status.dataset.tone).toBe(tone);
      expect(screen.getByText("Proportional note").dataset.mono).toBe("false");
      expect(status.querySelector<HTMLElement>(".fui-btn-fix")?.dataset.tone).toBe(tone);
    }
  });

  it("supports vanilla createStatusMessage parity and dynamic updates", () => {
    const onRetry = vi.fn();
    const onIgnore = vi.fn();
    const msg = createStatusMessage({
      tone: "warning",
      message: "Two files were skipped.",
      detail: "C:\\Temp\\locked.bin",
      secondaryAction: { label: "Ignore", onClick: onIgnore },
      primaryAction: { label: "Retry", onClick: onRetry },
    });
    document.body.appendChild(msg.element);

    expect(msg.element.getAttribute("role")).toBe("status");
    expect(msg.element.dataset.tone).toBe("warning");
    fireEvent.click(screen.getByRole("button", { name: "Ignore" }));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onIgnore).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledTimes(1);

    msg.update({ tone: "error", message: "Permission denied.", primaryAction: { label: "Retry", loading: true, onClick: onRetry } });
    expect(msg.element.getAttribute("role")).toBe("alert");
    expect(msg.element.querySelector(".fui-btn-spinner")).not.toBeNull();
    expect(document.querySelectorAll("[title]")).toHaveLength(0);
    msg.destroy();
  });
});
