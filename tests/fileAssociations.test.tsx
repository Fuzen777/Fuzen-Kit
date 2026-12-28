import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildFileAssociationsView,
  isAssociationNeedsWindows,
  resolveAssociationBadge,
  summarizeFileAssociations,
  type AssociationEntryStatus,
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

function entry(id: string, state: Partial<AssociationEntryStatus>): AssociationEntryStatus {
  return {
    id,
    kind: "fileExtension",
    target: id,
    label: id,
    ownerKind: "unclaimed",
    canDirectClaim: true,
    ...state,
  };
}

/** One format per situation: instant, protected by Windows, and mounted by Windows. */
function mixedStatus(changes: Record<string, Partial<AssociationEntryStatus>> = {}) {
  const entries = [
    entry(".7z", { ownerKind: "thisAppDirect", ownerLabel: "Hodoku" }),
    entry(".rar", { ownerKind: "other", ownerLabel: "WinRAR", canDirectClaim: false }),
    entry(".cab", { ownerKind: "other", ownerLabel: "Windows", canDirectClaim: false }),
    entry(".iso", {
      ownerKind: "other",
      ownerLabel: "Windows",
      canDirectClaim: false,
      mountedByWindows: true,
    }),
    entry(".xz", {}),
  ];
  return {
    registered: true,
    ownedByThisCopy: true,
    defaultAppsUri: "ms-settings:defaultapps?registeredAppUser=Hodoku",
    effectiveIds: [],
    entries: entries.map((item) => ({ ...item, ...changes[item.id] })),
  } satisfies FileAssociationsStatus;
}

const SET_IN_WINDOWS = { ownerKind: "thisApp", ownerLabel: "Hodoku" } as const;

/** The format list, without the chips of the guided steps. */
function rowLabels(container: HTMLElement): (string | null)[] {
  return [...container.querySelectorAll(".fui-fa-row .fui-fa-ext")].map((node) => node.textContent);
}

afterEach(() => {
  vi.useRealTimers();
});

describe("FileAssociations core helpers", () => {
  it("summarizes counts and resolves owner badge states", () => {
    const summary = summarizeFileAssociations(
      SMALL_STATUS.entries,
      new Set([".torrent", "magnet"]),
      true,
    );
    expect(summary).toEqual({
      activeCount: 1,
      instantCount: 1,
      needsWindowsCount: 1,
      reclaimCount: 0,
    });

    const directBadge = resolveAssociationBadge(SMALL_STATUS.entries[0], true, true, "Tsundoku");
    expect(directBadge.showCheck).toBe(true);
    expect(directBadge.isAmber).toBe(false);
    expect(directBadge.label).toBe("Active");

    const otherBadge = resolveAssociationBadge(SMALL_STATUS.entries[1], true, true, "Tsundoku");
    expect(otherBadge.showCheck).toBe(false);
    expect(otherBadge.isAmber).toBe(true);
    expect(otherBadge.label).toBe("qBittorrent");
  });

  it("says before ticking whether a format is set at once or in Windows", () => {
    const { entries } = mixedStatus();
    const claims = entries.map((item) => resolveAssociationBadge(item, false, true, "Hodoku").claim);
    expect(claims).toEqual([undefined, "needsWindows", "needsWindows", "needsWindows", "instant"]);
  });

  it("explains an unticked format that Windows still opens with the app", () => {
    const held = resolveAssociationBadge(entry(".md", SET_IN_WINDOWS), false, true, "Editor");
    expect(held.label).toBe("Set in Windows");

    const status = { ...mixedStatus({ ".rar": SET_IN_WINDOWS }) };
    const view = buildFileAssociationsView({ appName: "Hodoku", selectedIds: [], status });
    expect(view.canOpenDefaultApps).toBe(true);
    expect(view.footerText).toContain("still open with Hodoku");
  });

  it("counts formats that applying again fixes apart from those that need Windows", () => {
    const taken = entry(".7z", { ownerKind: "other", ownerLabel: "Bandizip" });
    const otherCopy = entry(".zip", { ownerKind: "otherCopy" });
    const selected = new Set([".7z", ".zip"]);
    expect(isAssociationNeedsWindows(taken, true, true)).toBe(false);
    expect(summarizeFileAssociations([taken, otherCopy], selected, true)).toMatchObject({
      reclaimCount: 2,
      needsWindowsCount: 0,
    });
  });

  it("offers an instant preset without protected or mounted formats", () => {
    const presets = [{ id: "all", label: "All", ids: [".7z"] }];
    const options = { appName: "Hodoku", selectedIds: [".7z"], status: mixedStatus() };
    expect(buildFileAssociationsView({ ...options, presets }).instantPreset?.ids).toEqual([
      ".7z",
      ".xz",
    ]);
    expect(buildFileAssociationsView(options).instantPreset).toBeUndefined();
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

    expect(rowLabels(container)).toEqual([".torrent", "magnet:"]);
    expect(screen.getByText("1 Active")).toBeInTheDocument();
    expect(screen.getByText("1 Needs Windows")).toBeInTheDocument();
    expect(container.querySelectorAll(".fui-fa-more-toggle")).toHaveLength(0);
    expect(container.querySelectorAll("[title]")).toHaveLength(0);

    fireEvent.click(screen.getByRole("checkbox", { name: /magnet:/ }));
    expect(onChangeSelected).toHaveBeenCalledWith([".torrent"]);

    fireEvent.click(screen.getByRole("button", { name: "Refresh Association Status" }));
    expect(onRefreshStatus).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Open Windows Default Apps" }));
    expect(onOpenDefaultApps).toHaveBeenCalledTimes(1);
  });

  it("renders grouped presets, collapsible More Formats, owned-elsewhere warning, and filter", () => {
    const onChangeSelected = vi.fn();
    const { container } = render(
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
    expect(rowLabels(container)).toEqual([".7z"]);

    fireEvent.click(screen.getByRole("button", { name: "Use This Copy" }));
    expect(onChangeSelected).toHaveBeenLastCalledWith([".zip", ".7z"]);
  });
});

/** Mounts either picker, keeping the selection and status the way an app does. */
function mountPicker(kind: "React" | "Vanilla", initial: FileAssociationsStatus, ticked: string[]) {
  const onChangeSelected = vi.fn();
  const onRefreshStatus = vi.fn();
  const onReapply = vi.fn();
  const props = {
    appName: "Hodoku",
    presets: [{ id: "all", label: "All", ids: initial.entries.map((item) => item.id) }],
    onChangeSelected,
    onRefreshStatus,
    onOpenDefaultApps: vi.fn(),
    onReapply,
  };
  if (kind === "React") {
    const view = (status: FileAssociationsStatus, selectedIds: string[]) => (
      <FileAssociationsPicker {...props} status={status} selectedIds={selectedIds} />
    );
    const { container, rerender, unmount } = render(view(initial, ticked));
    const show = (status: FileAssociationsStatus, ids: string[]) => rerender(view(status, ids));
    return { container, show, unmount, onChangeSelected, onRefreshStatus, onReapply };
  }
  const picker = createFileAssociationsPicker({ ...props, status: initial, selectedIds: ticked });
  document.body.appendChild(picker.element);
  return {
    container: picker.element,
    show: (status: FileAssociationsStatus, selectedIds: string[]) =>
      picker.update({ status, selectedIds }),
    unmount: picker.destroy,
    onChangeSelected,
    onRefreshStatus,
    onReapply,
  };
}

describe.each(["React", "Vanilla"] as const)("FileAssociationsPicker flows (%s)", (kind) => {
  it("applies the rest of a preset and asks before replacing Windows' drive mounting", () => {
    const picker = mountPicker(kind, mixedStatus(), [".7z"]);
    const ui = within(picker.container);

    fireEvent.click(ui.getByRole("button", { name: "All" }));
    expect(picker.onChangeSelected).toHaveBeenCalledWith([".7z", ".cab", ".rar", ".xz"]);
    expect(picker.container.textContent).toContain("Windows opens .iso files as a drive.");

    picker.show(mixedStatus(), [".7z", ".cab", ".rar", ".xz"]);
    fireEvent.click(ui.getByRole("button", { name: "Replace" }));
    expect(picker.onChangeSelected).toHaveBeenLastCalledWith([".7z", ".cab", ".iso", ".rar", ".xz"]);

    // Ticking it alone changes nothing until confirmed.
    picker.onChangeSelected.mockClear();
    fireEvent.click(ui.getByRole("checkbox", { name: /\.iso/ }));
    expect(ui.getByRole<HTMLInputElement>("checkbox", { name: /\.iso/ }).checked).toBe(false);
    fireEvent.click(ui.getByRole("button", { name: "Keep Windows" }));
    expect(ui.queryByRole("button", { name: "Replace" })).toBeNull();
    expect(picker.onChangeSelected).not.toHaveBeenCalled();
    picker.unmount();
  });

  it("takes back formats another app claimed", () => {
    const status = mixedStatus({ ".7z": { ownerKind: "other", ownerLabel: "Bandizip" } });
    const picker = mountPicker(kind, status, [".7z"]);
    const ui = within(picker.container);
    expect(picker.container.querySelector(".fui-fa-guide")).toBeNull();
    fireEvent.click(ui.getByRole("button", { name: "Take Back 1 Format" }));
    expect(picker.onReapply).toHaveBeenCalledTimes(1);
    picker.unmount();
  });

  it("ticks formats off live while the user confirms them in Windows", () => {
    vi.useFakeTimers();
    const ticked = [".rar", ".cab"];
    const picker = mountPicker(kind, mixedStatus(), ticked);
    const doneItems = () =>
      [...picker.container.querySelectorAll(".fui-fa-guide-item--done")].map((n) => n.textContent);
    const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

    wait(10_000);
    expect(picker.onRefreshStatus).not.toHaveBeenCalled();
    fireEvent.click(picker.container.querySelector(".fui-fa-footer button")!);
    wait(3000);
    expect(picker.onRefreshStatus).toHaveBeenCalledTimes(2);

    picker.show(mixedStatus({ ".rar": SET_IN_WINDOWS }), ticked);
    expect(doneItems()).toEqual([".rar"]);
    expect(picker.container.textContent).toContain("1 of 2 Done");

    picker.show(mixedStatus({ ".rar": SET_IN_WINDOWS, ".cab": SET_IN_WINDOWS }), ticked);
    expect(picker.container.textContent).toContain("All Set in Windows");
    picker.onRefreshStatus.mockClear();
    wait(10_000);
    expect(picker.onRefreshStatus).not.toHaveBeenCalled();
    picker.unmount();
  });

  it("stops checking after five minutes and once removed", () => {
    vi.useFakeTimers();
    const picker = mountPicker(kind, mixedStatus(), [".rar"]);
    const open = () => fireEvent.click(picker.container.querySelector(".fui-fa-footer button")!);
    const callsDuring = (ms: number) => {
      picker.onRefreshStatus.mockClear();
      act(() => vi.advanceTimersByTime(ms));
      return picker.onRefreshStatus.mock.calls.length;
    };
    open();
    expect(callsDuring(6 * 60_000)).toBeGreaterThan(190);
    expect(callsDuring(10_000)).toBe(0);
    expect(picker.container.querySelector(".fui-spin")).toBeNull();

    open();
    expect(callsDuring(3000)).toBe(2);
    picker.unmount();
    expect(callsDuring(10_000)).toBe(0);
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

    // An unchanged status redraws nothing, so the focus stays put while the user is in Windows.
    const checkbox = picker.element.querySelector("input");
    picker.update({ status: structuredClone(GROUPED_STATUS) });
    expect(picker.element.querySelector("input")).toBe(checkbox);

    picker.destroy();
  });
});
