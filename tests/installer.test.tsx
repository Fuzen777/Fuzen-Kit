import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SetupApp } from "../crates/fuzen-installer/ui/SetupApp.js";
import {
  formatSize,
  type Ask,
  type FolderInfo,
  type SetupState,
  type Told,
  type UninstallState,
} from "../crates/fuzen-installer/ui/bridge.js";

const common = {
  title: "Kagen Setup",
  name: "Kagen",
  version: "0.3.25",
  image: "",
  signature: { fill: "#8f6b14", fillHover: "#a87e18", text: "#e0bf62" },
  size: 19_000_000,
  integrations: [],
};

const folder = (path: string, more: Partial<FolderInfo> = {}): FolderInfo => ({
  path,
  freeBytes: 1e9,
  needsAdmin: false,
  problem: null,
  dataLocation: null,
  ...more,
});

function setup(more: Partial<SetupState> = {}): SetupState {
  return {
    ...common,
    mode: "setup",
    startPortable: false,
    startAllUsers: false,
    existing: null,
    folders: {
      user: folder("C:\\Local\\Kagen"),
      machine: folder("C:\\Program Files\\Kagen", { needsAdmin: true }),
      portable: folder("D:\\Kagen"),
    },
    ...more,
  };
}

let asked: Ask[] = [];
const tell = (message: Told) => act(() => window.fuzenSetup?.(message));
const click = (name: string | RegExp, role = "button") => fireEvent.click(screen.getByRole(role, { name }));
const started = () => asked.filter((message) => message.type === "start").at(-1);

beforeEach(() => {
  asked = [];
  window.ipc = { postMessage: (message) => asked.push(JSON.parse(message) as Ask) };
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("setup window", () => {
  it("installs for one user in one click, then opens the app", () => {
    render(<SetupApp state={setup()} />);
    click("Install");
    expect(started()).toMatchObject({
      action: "install",
      install: { portable: false, scope: "user", folder: "C:\\Local\\Kagen", dataLocation: "appdata", startMenu: true, desktop: false },
    });
    tell({ type: "progress", percent: 40, file: "Kagen.exe", canCancel: true });
    click("Cancel");
    expect(asked.at(-1)).toEqual({ type: "cancel" });
    tell({ type: "done", notes: [] });
    expect(asked.at(-1)).toEqual({ type: "openApp" });
  });

  it("offers the data location for a portable copy too", () => {
    render(<SetupApp state={setup()} />);
    click("Options");
    fireEvent.click(screen.getByText("Extract Portable"));
    fireEvent.click(screen.getByText("AppData"));
    click("Extract");
    expect(started()).toMatchObject({ install: { portable: true, scope: "user", folder: "D:\\Kagen", dataLocation: "appdata" } });
  });

  it("keeps data in AppData for all users, and switches to it for a protected folder", () => {
    render(<SetupApp state={setup()} />);
    click("Options");
    fireEvent.click(screen.getByText("App Folder"));
    tell({ type: "folder", portable: false, folder: folder("C:\\Program Files\\Kagen", { needsAdmin: true }) });
    expect(screen.getByText("Windows will ask for administrator permission.")).toBeInTheDocument();
    click("Install");
    expect(started()).toMatchObject({ install: { scope: "machine", dataLocation: "appdata" } });
  });

  it("leaves existing data where it is and refuses a bad folder", () => {
    render(<SetupApp state={setup()} />);
    tell({ type: "folder", portable: false, folder: folder("D:\\Kagen", { dataLocation: "local" }) });
    click("Install");
    expect(started()).toMatchObject({ install: { folder: "D:\\Kagen", dataLocation: "local" } });
    tell({ type: "cancelled" });
    tell({ type: "folder", portable: false, folder: folder("C:\\Windows\\Kagen", { problem: "That folder belongs to Windows." }) });
    expect(screen.getByRole("alert")).toHaveTextContent("belongs to Windows");
    expect(screen.getByRole("button", { name: "Install" })).toBeDisabled();
  });

  it("asks before closing the open app, then goes on", () => {
    render(<SetupApp state={setup({ existing: { version: "0.3.18", folder: "C:\\Local\\Kagen", needsAdmin: false, relation: "older" } })} />);
    click("Upgrade");
    expect(started()).toMatchObject({ action: "upgrade" });
    tell({ type: "running", stillOpen: false, hasWindow: true });
    click("Close and Continue");
    expect(started()).toMatchObject({ action: "upgrade", closeApp: true });
    tell({ type: "running", stillOpen: true, hasWindow: true });
    expect(screen.getByRole("status")).toHaveTextContent("Close it yourself");
    tell({ type: "running", stillOpen: true, hasWindow: false });
    expect(screen.getByRole("status")).toHaveTextContent("Kagen Is Still Running");
    expect(screen.getByRole("status")).toHaveTextContent("Task Manager");
    tell({ type: "done", notes: [] });
    expect(screen.getByText("Version 0.3.25 is installed.")).toBeInTheDocument();
  });

  it("keeps data unless deleting it is picked", () => {
    const state: UninstallState = {
      ...common,
      mode: "uninstall",
      needsAdmin: false,
      data: { folders: ["C:\\Roaming\\kagen"], size: 4_400_000, elsewhere: [], description: "budgets and settings" },
    };
    render(<SetupApp state={state} />);
    click("Uninstall");
    expect(started()).toMatchObject({ action: "uninstall", deleteData: false });
    tell({ type: "failed", message: "Couldn't remove Kagen.exe.", detail: "denied" });
    click("Try Again");
    fireEvent.click(screen.getByRole("radio", { name: /Delete My Data/ }));
    expect(document.querySelector(".setup-sig-size")?.textContent).toBe("4.2 MB");
    click("Uninstall and Delete Data");
    expect(started()).toMatchObject({ action: "uninstall", deleteData: true });
    tell({ type: "done", notes: [] });
    expect(screen.getByText("Its data is deleted too.")).toBeInTheDocument();
  });

  it("writes sizes the way Windows does", () => {
    expect([formatSize(500), formatSize(19_300_000), formatSize(2.2e11)]).toEqual(["1 KB", "18.4 MB", "205 GB"]);
  });
});
