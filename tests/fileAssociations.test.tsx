import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  resolveAssociationBadge,
  summarizeFileAssociations,
  type FileAssociationsStatus,
} from "../src/core/fileAssociations.js";
import { FileAssociationsPicker } from "../src/react/FileAssociationsPicker.js";
import { createFileAssociationsPicker } from "../src/vanilla/fileAssociations.js";

const SMALL_STATUS: FileAssociationsStatus = {
  registered: true,
  ownedByThisCopy: true,
  holderPath: "C:\\Apps\\Tsundoku\\Tsundoku.exe",
  defaultAppsUri: "ms-settings:defaultapps?registeredAppUser=Tsundoku",
  effectiveIds: [".torrent", "magnet"],
  entries: [
    {
      id: ".torrent",
      kind: "fileExtension",
      target: ".torrent",
      label: ".torrent",
      ownerKind: "thisAppDirect",
      ownerLabel: "Tsundoku",
      canDirectClaim: true,
    },
    {
      id: "magnet",
      kind: "urlScheme",
      target: "magnet",
      label: "magnet:",
      ownerKind: "other",
      ownerLabel: "qBittorrent",
      canDirectClaim: false,
    },
  ],
};

const GROUPED_STATUS: FileAssociationsStatus = {
  registered: true,
  ownedByThisCopy: false,
  holderPath: "D:\\Portable\\Hodoku\\Hodoku.exe",
  defaultAppsUri: "ms-settings:defaultapps?registeredAppUser=Hodoku",
  effectiveIds: [".zip", ".7z"],
  entries: [
    {
      id: ".zip",
      kind: "fileExtension",
      target: ".zip",
      label: ".zip",
      group: "common",
      ownerKind: "thisApp",
      ownerLabel: "Hodoku",
      canDirectClaim: false,
    },
    {
      id: ".7z",
      kind: "fileExtension",
      target: ".7z",
      label: ".7z",
      group: "common",
      ownerKind: "other",
      ownerLabel: "Bandizip",
      canDirectClaim: false,
    },
    {
      id: ".tar",
      kind: "fileExtension",
      target: ".tar",
      label: ".tar",
      group: "unix",
      ownerKind: "unclaimed",
      canDirectClaim: true,
    },
  ],
};

describe("FileAssociations core helpers", () => {
  it("summarizes counts and resolves owner badge states", () => {
    const summary = summarizeFileAssociations(
      SMALL_STATUS.entries,
      new Set([".torrent", "magnet"]),
      true,
    );
    expect(summary).toEqual({ activeCount: 1, instantCount: 1, needsWindowsCount: 1 });

    const directBadge = resolveAssociationBadge(SMALL_STATUS.entries[0], true, true, "Tsundoku");
    expect(directBadge.showCheck).toBe(true);
    expect(directBadge.isAmber).toBe(false);
    expect(directBadge.label).toBe("Active");

    const otherBadge = resolveAssociationBadge(SMALL_STATUS.entries[1], true, true, "Tsundoku");
    expect(otherBadge.showCheck).toBe(false);
    expect(otherBadge.isAmber).toBe(true);
    expect(otherBadge.label).toBe("qBittorrent");
  });
});

describe("FileAssociationsPicker (React)", () => {
  it("renders flat checklist for small extension + URL-scheme apps with zero title=", () => {
    const onChangeSelected = vi.fn();
    const onRefreshStatus = vi.fn();
    const onOpenDefaultApps = vi.fn();
    const { container } = render(
      <FileAssociationsPicker
        appName="Tsundoku"
        selectedIds={[".torrent", "magnet"]}
        status={SMALL_STATUS}
        onChangeSelected={onChangeSelected}
        onRefreshStatus={onRefreshStatus}
        onOpenDefaultApps={onOpenDefaultApps}
      />,
    );

    expect(screen.getByText(".torrent")).toBeInTheDocument();
    expect(screen.getByText("magnet:")).toBeInTheDocument();
    expect(screen.getByText("1 Active")).toBeInTheDocument();
    expect(screen.getByText("1 Needs Windows")).toBeInTheDocument();
    expect(container.querySelectorAll(".fui-fa-more-toggle")).toHaveLength(0);
    expect(container.querySelectorAll("[title]")).toHaveLength(0);

    fireEvent.click(screen.getByText("magnet:"));
    expect(onChangeSelected).toHaveBeenCalledWith([".torrent"]);

    fireEvent.click(screen.getByRole("button", { name: "Refresh Association Status" }));
    expect(onRefreshStatus).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Open Windows Default Apps" }));
    expect(onOpenDefaultApps).toHaveBeenCalledTimes(1);
  });

  it("renders grouped presets, collapsible More Formats, owned-elsewhere warning, and filter", () => {
    const onChangeSelected = vi.fn();
    render(
      <FileAssociationsPicker
        appName="Hodoku"
        selectedIds={[".zip", ".7z"]}
        status={GROUPED_STATUS}
        groups={[
          { id: "common", label: "Common" },
          { id: "unix", label: "Unix & Compressed", collapsible: true },
        ]}
        presets={[
          { id: "common", label: "Common", ids: [".zip", ".7z"] },
          { id: "all", label: "All", ids: [".zip", ".7z", ".tar"] },
        ]}
        onChangeSelected={onChangeSelected}
        onRefreshStatus={vi.fn()}
        onOpenDefaultApps={vi.fn()}
      />,
    );

    expect(screen.getByRole("alert").textContent).toContain("D:\\Portable\\Hodoku\\Hodoku.exe");
    expect(screen.queryByText(".tar")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /More Formats \(1\)/ }));
    expect(screen.getByText(".tar")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Select All Unix & Compressed" }));
    expect(onChangeSelected).toHaveBeenCalledWith([".7z", ".tar", ".zip"]);

    fireEvent.click(screen.getByRole("button", { name: "Needs Windows (1)" }));
    expect(screen.queryByText(".zip")).not.toBeInTheDocument();
    expect(screen.getByText(".7z")).toBeInTheDocument();
  });
});

describe("FileAssociationsPicker (Vanilla)", () => {
  it("matches React parity for toggling, presets, collapsible groups, and zero title=", () => {
    const onChangeSelected = vi.fn();
    const onOpenDefaultApps = vi.fn();
    const picker = createFileAssociationsPicker({
      appName: "Hodoku",
      selectedIds: [".zip", ".7z"],
      status: GROUPED_STATUS,
      groups: [
        { id: "common", label: "Common" },
        { id: "unix", label: "Unix & Compressed", collapsible: true },
      ],
      presets: [{ id: "all", label: "All", ids: [".zip", ".7z", ".tar"] }],
      onChangeSelected,
      onRefreshStatus: vi.fn(),
      onOpenDefaultApps,
    });
    document.body.appendChild(picker.element);

    expect(picker.element.querySelectorAll("[title]")).toHaveLength(0);
    expect(picker.element.querySelector("[role='alert']")?.textContent).toContain("Hodoku.exe");

    const moreBtn = picker.element.querySelector(".fui-fa-more-toggle") as HTMLButtonElement;
    moreBtn.click();
    expect(picker.element.textContent).toContain(".tar");

    const openBtn = picker.element.querySelector(".fui-fa-footer button") as HTMLButtonElement;
    openBtn.click();
    expect(onOpenDefaultApps).toHaveBeenCalledTimes(1);

    picker.destroy();
  });
});
