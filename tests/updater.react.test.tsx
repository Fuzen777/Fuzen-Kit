import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { UpdaterSnapshot } from "../src/core/updater.js";
import { BetaMark, TitleBarUpdateButton, WhatsNewAboutCard, WhatsNewAboutRow } from "../src/react/index.js";

function makeSnapshot(overrides: Partial<UpdaterSnapshot> = {}): UpdaterSnapshot {
  return {
    phase: "available",
    mode: "download",
    copyKind: "installed",
    canSelfUpdate: true,
    blockedReason: null,
    currentVersion: "0.3.0",
    targetVersion: "0.4.0",
    releaseDate: "2026-12-26",
    notes: "### Features\n\n- **Auto** - Quiet updates.",
    sizeBytes: 10_000_000,
    downloadedBytes: 4_300_000,
    sourceLabel: "Signed Installer",
    lastCheckedAt: "2026-12-26T00:00:00Z",
    errorMessage: null,
    errorDetail: null,
    lastResult: null,
    ...overrides,
  };
}

describe("WhatsNewAboutRow / WhatsNewAboutCard", () => {
  it("stays backward-compatible when updater prop is omitted", () => {
    render(
      <WhatsNewAboutRow
        appName="Tsundoku"
        version="0.3.0"
        autoOpen
        onOpenWhatsNew={() => {}}
        onToggleAutoOpen={() => {}}
      />,
    );
    expect(screen.getByText("v0.3.0")).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "Automatic Updates" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Check Now" })).not.toBeInTheDocument();
  });

  it("renders Unified Card with segmented control, copy badge, and phase actions", () => {
    const onChangeMode = vi.fn();
    const onCheckNow = vi.fn();
    const onDownloadAndInstall = vi.fn();
    const onViewUpdate = vi.fn();

    render(
      <WhatsNewAboutCard
        appName="Tsundoku"
        version="0.3.0"
        autoOpen
        onOpenWhatsNew={() => {}}
        onToggleAutoOpen={() => {}}
        updater={{
          snapshot: makeSnapshot({ copyKind: "portable", sourceLabel: "Signed Portable Zip" }),
          idleActivityDetail: "no active downloads",
          onCheckNow,
          onViewUpdate,
          onDownloadAndInstall,
          onCancelDownload: () => {},
          onRestartToUpdate: () => {},
          onRetry: () => {},
          onChangeMode,
        }}
      />,
    );

    expect(screen.getByText("v0.3.0")).toBeInTheDocument();
    expect(screen.getByText("Portable")).toBeInTheDocument();
    expect(screen.getByText("Tsundoku v0.4.0 is available")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Download" })).toHaveAttribute("aria-checked", "true");

    fireEvent.click(screen.getByRole("radio", { name: "Auto" }));
    expect(onChangeMode).toHaveBeenCalledWith("auto");

    fireEvent.click(screen.getByRole("button", { name: "Check Now" }));
    expect(onCheckNow).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "View Update" }));
    expect(onViewUpdate).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "Download & Install" }));
    expect(onDownloadAndInstall).toHaveBeenCalledOnce();
  });

  it("disables Download and Auto and clamps selection on read-only copies", () => {
    render(
      <WhatsNewAboutCard
        appName="Hodoku"
        version="0.1.21"
        autoOpen={false}
        onOpenWhatsNew={() => {}}
        onToggleAutoOpen={() => {}}
        updater={{
          snapshot: makeSnapshot({
            canSelfUpdate: false,
            mode: "auto",
            blockedReason: "Folder C:\\Program Files\\Hodoku is not writable.",
          }),
          onCheckNow: () => {},
          onViewUpdate: () => {},
          onDownloadAndInstall: () => {},
          onCancelDownload: () => {},
          onRestartToUpdate: () => {},
          onRetry: () => {},
          onOpenReleasePage: () => {},
          onChangeMode: () => {},
        }}
      />,
    );

    expect(screen.getByText("Read-Only")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Manual" })).toBeEnabled();
    expect(screen.getByRole("radio", { name: "Notify" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Download" })).toBeDisabled();
    expect(screen.getByRole("radio", { name: "Auto" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Release Page" })).toBeInTheDocument();
  });

  it("renders dynamic idleTimeoutSecs copy in ready banner and Auto mode description", () => {
    render(
      <WhatsNewAboutCard
        appName="Kagen"
        version="0.1.0"
        autoOpen
        onOpenWhatsNew={() => {}}
        onToggleAutoOpen={() => {}}
        updater={{
          snapshot: makeSnapshot({
            phase: "ready",
            mode: "auto",
            idleTimeoutSecs: 45,
          }),
          idleActivityDetail: "Google Drive sync",
          onCheckNow: () => {},
          onViewUpdate: () => {},
          onDownloadAndInstall: () => {},
          onCancelDownload: () => {},
          onRestartToUpdate: () => {},
          onRetry: () => {},
          onChangeMode: () => {},
        }}
      />,
    );

    expect(
      screen.getByText("Will install on next launch, or quietly after 45s unfocused."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Downloads in the background and restarts quietly after 45s unfocused once Google Drive sync is idle (never steals focus).",
      ),
    ).toBeInTheDocument();
  });

  it("renders orphaned install recovery actions, download progress, and failure fallback", () => {
    const onSwitchToPortable = vi.fn();
    const onRepairInstallation = vi.fn();

    const { rerender } = render(
      <WhatsNewAboutCard
        appName="Kagen"
        version="0.1.3"
        autoOpen
        onOpenWhatsNew={() => {}}
        onToggleAutoOpen={() => {}}
        updater={{
          snapshot: makeSnapshot({
            copyKind: "orphanedInstall",
            canSelfUpdate: false,
            phase: "upToDate",
            blockedReason: "This folder has an uninstaller, but Windows no longer lists it as installed.",
          }),
          onCheckNow: () => {},
          onViewUpdate: () => {},
          onDownloadAndInstall: () => {},
          onCancelDownload: () => {},
          onRestartToUpdate: () => {},
          onRetry: () => {},
          onSwitchToPortable,
          onRepairInstallation,
          onChangeMode: () => {},
        }}
      />,
    );

    expect(screen.getByText("Repair Needed")).toBeInTheDocument();
    expect(screen.getByText("Installation registration is missing.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Switch to Portable" }));
    expect(onSwitchToPortable).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Repair Install" }));
    expect(onRepairInstallation).toHaveBeenCalledOnce();

    rerender(
      <WhatsNewAboutCard
        appName="Kagen"
        version="0.1.3"
        autoOpen
        onOpenWhatsNew={() => {}}
        onToggleAutoOpen={() => {}}
        updater={{
          snapshot: makeSnapshot({
            copyKind: "orphanedInstall",
            canSelfUpdate: false,
            phase: "downloading",
            targetVersion: "0.1.3",
            downloadedBytes: 5_000_000,
            sizeBytes: 10_000_000,
          }),
          onCheckNow: () => {},
          onViewUpdate: () => {},
          onDownloadAndInstall: () => {},
          onCancelDownload: () => {},
          onRestartToUpdate: () => {},
          onRetry: () => {},
          onSwitchToPortable,
          onRepairInstallation,
          onChangeMode: () => {},
        }}
      />,
    );
    expect(screen.getAllByText("Downloading v0.1.3…")).toHaveLength(2);

    rerender(
      <WhatsNewAboutCard
        appName="Kagen"
        version="0.1.3"
        autoOpen
        onOpenWhatsNew={() => {}}
        onToggleAutoOpen={() => {}}
        updater={{
          snapshot: makeSnapshot({
            copyKind: "orphanedInstall",
            canSelfUpdate: false,
            phase: "failed",
            errorMessage: "Couldn't download the installer to repair this installation.",
          }),
          onCheckNow: () => {},
          onViewUpdate: () => {},
          onDownloadAndInstall: () => {},
          onCancelDownload: () => {},
          onRestartToUpdate: () => {},
          onRetry: () => {},
          onSwitchToPortable,
          onRepairInstallation,
          onChangeMode: () => {},
        }}
      />,
    );
    expect(screen.getByRole("button", { name: "Switch to Portable" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRepairInstallation).toHaveBeenCalledTimes(2);
  });
});

describe("TitleBarUpdateButton (Option B)", () => {
  it("hides on upToDate and checking, and renders icon+dot, %, Restart, and failed states", () => {
    const onClick = vi.fn();
    const { rerender, container } = render(
      <TitleBarUpdateButton snapshot={makeSnapshot({ phase: "upToDate" })} onClick={onClick} />,
    );
    expect(container.firstChild).toBeNull();

    rerender(
      <TitleBarUpdateButton snapshot={makeSnapshot({ phase: "checking" })} onClick={onClick} />,
    );
    expect(container.firstChild).toBeNull();

    rerender(
      <TitleBarUpdateButton snapshot={makeSnapshot({ phase: "available" })} onClick={onClick} />,
    );
    expect(screen.getByRole("button", { name: /v0\.4\.0 available/i })).toBeInTheDocument();
    expect(container.querySelector(".fui-titlebar-update-dot")).not.toBeNull();

    rerender(
      <TitleBarUpdateButton snapshot={makeSnapshot({ phase: "downloading" })} onClick={onClick} />,
    );
    expect(screen.getByText("43%")).toBeInTheDocument();

    rerender(
      <TitleBarUpdateButton snapshot={makeSnapshot({ phase: "ready" })} onClick={onClick} />,
    );
    const restartBtn = screen.getByRole("button", { name: "Restart" });
    fireEvent.click(restartBtn);
    expect(onClick).toHaveBeenCalledOnce();

    rerender(
      <TitleBarUpdateButton snapshot={makeSnapshot({ phase: "failed" })} onClick={onClick} />,
    );
    expect(screen.getByRole("button", { name: "Update failed" })).toBeInTheDocument();
  });

  it("warns about permission questions when Auto is on for an all-users copy", () => {
    const card = (overrides: Partial<UpdaterSnapshot>) => (
      <WhatsNewAboutCard
        appName="Hodoku"
        version="0.1.21"
        autoOpen={false}
        onOpenWhatsNew={() => {}}
        onToggleAutoOpen={() => {}}
        updater={{
          snapshot: makeSnapshot({ needsElevation: true, ...overrides }),
          onCheckNow: () => {},
          onViewUpdate: () => {},
          onDownloadAndInstall: () => {},
          onCancelDownload: () => {},
          onRestartToUpdate: () => {},
          onRetry: () => {},
          onOpenReleasePage: () => {},
          onChangeMode: () => {},
        }}
      />
    );
    const { rerender } = render(card({ mode: "auto" }));
    expect(screen.getByText(/asks for administrator permission/)).toBeInTheDocument();
    rerender(card({ mode: "download" }));
    expect(screen.queryByText(/asks for administrator permission/)).toBeNull();
    rerender(card({ mode: "auto", needsElevation: false }));
    expect(screen.queryByText(/asks for administrator permission/)).toBeNull();
  });

  it("renders GitHub Token row only when requiresToken is true and supports save plus two-step remove", async () => {
    const onSaveToken = vi.fn().mockResolvedValue(undefined);
    const onClearToken = vi.fn().mockResolvedValue(undefined);
    const card = (overrides: Partial<UpdaterSnapshot>) => (
      <WhatsNewAboutCard
        appName="Fuzen-Demo"
        version="0.1.0"
        autoOpen
        onOpenWhatsNew={() => {}}
        onToggleAutoOpen={() => {}}
        updater={{
          snapshot: makeSnapshot({ phase: "upToDate", ...overrides }),
          onCheckNow: () => {},
          onViewUpdate: () => {},
          onDownloadAndInstall: () => {},
          onCancelDownload: () => {},
          onRestartToUpdate: () => {},
          onRetry: () => {},
          onSaveToken,
          onClearToken,
          onChangeMode: () => {},
        }}
      />
    );

    const { rerender } = render(card({ requiresToken: false, tokenSaved: false }));
    expect(screen.queryByText("GitHub Token")).not.toBeInTheDocument();

    rerender(card({ requiresToken: true, tokenSaved: false }));
    expect(screen.getByText("GitHub Token")).toBeInTheDocument();
    const input = screen.getByLabelText("GitHub Token");
    fireEvent.change(input, { target: { value: "  ghp_example123  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSaveToken).toHaveBeenCalledWith("ghp_example123");
    await waitFor(() => expect(screen.getByLabelText("GitHub Token")).toHaveValue(""));

    rerender(card({ requiresToken: true, tokenSaved: true }));
    expect(screen.getByText("Token Saved")).toBeInTheDocument();
    const removeBtn = screen.getByRole("button", { name: "Remove" });
    await waitFor(() => expect(removeBtn).toBeEnabled());
    fireEvent.click(removeBtn);
    expect(onClearToken).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm Remove" }));
    await waitFor(() => expect(onClearToken).toHaveBeenCalledOnce());
  });
});

describe("Beta channel", () => {
  const renderCard = (overrides: Partial<UpdaterSnapshot>) => {
    const handlers = { onChangeChannel: vi.fn(), onGoBackToStable: vi.fn(), onReportProblem: vi.fn() };
    const ignore = () => {};
    render(
      <WhatsNewAboutCard
        appName="Hodoku" version="0.4.0" autoOpen onOpenWhatsNew={ignore} onToggleAutoOpen={ignore}
        updater={{ snapshot: makeSnapshot(overrides), onCheckNow: ignore, onViewUpdate: ignore, onDownloadAndInstall: ignore, onCancelDownload: ignore, onRestartToUpdate: ignore, onRetry: ignore, onChangeMode: ignore, ...handlers }}
      />,
    );
    return handlers;
  };
  const getSwitch = () => screen.getByRole("switch", { name: "Get Beta Versions" });
  const beta = { currentVersion: "0.5.0-beta.2", targetVersion: null, phase: "upToDate" } as const;

  it("shows nothing in an app without a beta channel", () => {
    renderCard({});
    expect(screen.queryByRole("switch", { name: "Get Beta Versions" })).not.toBeInTheDocument();
  });

  it("asks in place before turning it on, and only mentions a backup that exists", () => {
    const { onChangeChannel } = renderCard({ channel: "stable", savesDataBeforeBeta: true });
    fireEvent.click(getSwitch());
    expect(onChangeChannel).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Your data is backed up before the first one.");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(getSwitch()).not.toBeChecked();
    fireEvent.click(getSwitch());
    fireEvent.click(screen.getByRole("button", { name: "Get Beta Versions" }));
    expect(onChangeChannel).toHaveBeenCalledWith("beta");
  });

  it("asks how to leave while running a beta", () => {
    const { onChangeChannel, onGoBackToStable } = renderCard({ ...beta, channel: "beta", canGoBack: true, savesDataBeforeBeta: true, stableVersion: "0.4.0" });
    fireEvent.click(getSwitch());
    expect(onChangeChannel).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toHaveTextContent("What you added since is lost.");
    fireEvent.click(screen.getByRole("button", { name: "Go Back to 0.4.0" }));
    expect(onGoBackToStable).toHaveBeenCalledOnce();
    fireEvent.click(getSwitch());
    fireEvent.click(screen.getAllByRole("button", { name: "Wait for 0.5.0" }).at(-1)!);
    expect(onChangeChannel).toHaveBeenCalledWith("stable");
  });

  it("only waits when the copy can't go back, and says so", () => {
    const { onChangeChannel, onReportProblem } = renderCard({ ...beta, channel: "beta" });
    fireEvent.click(getSwitch());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onChangeChannel).toHaveBeenCalledWith("stable");
    fireEvent.click(screen.getByRole("button", { name: "Report a Problem" }));
    expect(onReportProblem).toHaveBeenCalledOnce();
  });

  it("says what is waited for once it is off", () => {
    renderCard({ ...beta, channel: "stable" });
    expect(screen.getByText(/You keep 0\.5\.0-beta\.2 until 0\.5\.0 is out/)).toBeInTheDocument();
  });

  it("marks betas in the title bar", () => {
    const { rerender } = render(<BetaMark version="0.5.0" />);
    expect(screen.queryByText("Beta")).not.toBeInTheDocument();
    rerender(<BetaMark version="v0.5.0-beta.2" />);
    expect(screen.getByText("Beta")).toBeInTheDocument();
    rerender(<TitleBarUpdateButton snapshot={makeSnapshot({ targetVersion: "0.5.0-beta.2" })} onClick={() => {}} />);
    expect(screen.getByRole("button")).toHaveTextContent("Beta");
    rerender(<TitleBarUpdateButton snapshot={makeSnapshot()} onClick={() => {}} />);
    expect(screen.getByRole("button")).toHaveTextContent("");
  });
});
