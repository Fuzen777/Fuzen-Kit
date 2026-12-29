import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, RadioCardGroup, SegmentedControl } from "../../../src/react/index.js";
import {
  ask,
  formatSize,
  type DataLocation,
  type FirstState,
  type FolderInfo,
  type SetupState,
  type StartRequest,
  type Told,
  type UninstallState,
} from "./bridge.js";

type Stage =
  | { name: "ready" }
  | { name: "running"; stillOpen: boolean; hasWindow: boolean }
  | { name: "working"; percent: number | null; file: string; canCancel: boolean; closing: boolean }
  | { name: "done"; notes: string[] }
  | { name: "failed"; message: string; detail: string | null };

const READY: Stage = { name: "ready" };
const STARTING: Stage = { name: "working", percent: null, file: "", canCancel: false, closing: false };

function stageAfter(message: Told): Stage | null {
  switch (message.type) {
    case "running":
      return { name: "running", stillOpen: message.stillOpen, hasWindow: message.hasWindow };
    case "closing":
      return { ...STARTING, closing: true } as Stage;
    case "progress":
      return { name: "working", percent: message.percent, file: message.file, canCancel: message.canCancel, closing: false };
    case "done":
      return { name: "done", notes: message.notes };
    case "failed":
      return { name: "failed", message: message.message, detail: message.detail };
    case "cancelled":
      return READY;
    default:
      return null;
  }
}

function TitleBar({ title }: { title: string }) {
  return (
    <div className="setup-titlebar" onMouseDown={(event) => event.button === 0 && ask({ type: "drag" })}>
      <span>{title}</span>
      <span className="setup-caption" onMouseDown={(event) => event.stopPropagation()}>
        <button type="button" tabIndex={-1} aria-label="Minimize" onClick={() => ask({ type: "minimize" })}>&#xE921;</button>
        <button type="button" tabIndex={-1} aria-label="Close" onClick={() => ask({ type: "close" })}>&#xE8BB;</button>
      </span>
    </div>
  );
}

function Frame({ title, footer, children }: { title: string; footer: ReactNode; children: ReactNode }) {
  return (
    <>
      <TitleBar title={title} />
      <main className="setup-body">{children}</main>
      {footer ? <footer className="setup-footer">{footer}</footer> : null}
    </>
  );
}

function Hero({ state, title, detail }: { state: FirstState; title: string; detail: string }) {
  return (
    <header className="setup-hero">
      <img src={state.image} width={40} height={40} alt="" />
      <div>
        <h1>{title}</h1>
        <p>{detail}</p>
      </div>
    </header>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <label className="setup-check">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

/** What the window is doing, in words. */
interface Words {
  working: string;
  done: string;
  doneDetail: string;
  failed: string;
}

function StageScreen({ state, stage, words, onContinue, onRetry, canOpen }: {
  state: FirstState;
  stage: Exclude<Stage, { name: "ready" }>;
  words: Words;
  onContinue: () => void;
  onRetry: (() => void) | null;
  canOpen: boolean;
}) {
  const close = <Button variant="boxless" onClick={() => ask({ type: "close" })}>Close</Button>;
  const hero = <Hero state={state} title={state.name} detail={`Version ${state.version}`} />;
  if (stage.name === "working") {
    const percent = stage.percent;
    return (
      <Frame title={state.title} footer={stage.canCancel ? <Button onClick={() => ask({ type: "cancel" })}>Cancel</Button> : null}>
        {hero}
        <div className="setup-stage">
          <p>{stage.closing ? `Waiting for ${state.name} to Close…` : words.working}</p>
          <div className="setup-progress" role="progressbar" aria-valuenow={percent ?? undefined} data-unknown={percent === null || undefined}>
            <span style={percent === null ? undefined : { transform: `scaleX(${percent / 100})` }} />
          </div>
          <small>{percent === null || stage.closing ? "\u00a0" : `${percent}%${stage.file ? ` · Copying ${stage.file}` : ""}`}</small>
        </div>
      </Frame>
    );
  }
  if (stage.name === "running") {
    return (
      <Frame
        title={state.title}
        footer={
          <>
            <Button variant="boxless" onClick={() => ask({ type: "close" })}>Cancel</Button>
            <Button variant="primary" onClick={onContinue}>{stage.stillOpen ? "Try Again" : "Close and Continue"}</Button>
          </>
        }
      >
        {hero}
        <div className="setup-notice" data-tone="warning" role="status">
          <b>{`${state.name} Is ${stage.stillOpen ? "Still " : ""}${stage.stillOpen && !stage.hasWindow ? "Running" : "Open"}`}</b>
          <p>
            {stage.stillOpen && !stage.hasWindow
              ? "It has no window left to close. Quit it from its tray icon, or end it in Task Manager, then try again."
              : stage.stillOpen
              ? "It may be asking you something, such as saving your work. Close it yourself, then try again."
              : "It has to close before its files can be changed. It closes the normal way, so nothing is lost."}
          </p>
        </div>
      </Frame>
    );
  }
  if (stage.name === "done") {
    return (
      <Frame
        title={state.title}
        footer={
          <>
            {close}
            {canOpen ? <Button variant="primary" onClick={() => ask({ type: "openApp" })}>Open {state.name}</Button> : null}
          </>
        }
      >
        {hero}
        <div className="setup-notice" data-tone="success" role="status">
          <b>{words.done}</b>
          <p>{words.doneDetail}</p>
        </div>
        {stage.notes.map((note) => (
          <div key={note} className="setup-notice" data-tone="warning"><p>{note}</p></div>
        ))}
      </Frame>
    );
  }
  return (
    <Frame title={state.title} footer={<>{close}{onRetry ? <Button variant="primary" onClick={onRetry}>Try Again</Button> : null}</>}>
      {hero}
      <div className="setup-notice" data-tone="error" role="alert">
        <b>{words.failed}</b>
        <p>{stage.message}</p>
        {stage.detail ? <code>{stage.detail}</code> : null}
      </div>
    </Frame>
  );
}

function useChoices(state: SetupState) {
  const [portable, setPortable] = useState(state.startPortable);
  const [wantsAllUsers, setAllUsers] = useState(state.startAllUsers);
  const [picked, setPicked] = useState<{ install?: FolderInfo; portable?: FolderInfo }>({});
  const [dataChoice, setDataChoice] = useState<Record<"install" | "portable", DataLocation>>({ install: "appdata", portable: "local" });
  const [startMenu, setStartMenu] = useState(true);
  const [desktop, setDesktop] = useState(false);
  const [openWhenDone, setOpenWhenDone] = useState(true);
  const [integrations, setIntegrations] = useState(() => state.integrations.filter((item) => item.default).map((item) => item.id));

  const pickedInstall = picked.install;
  const needsAllUsers = !portable && pickedInstall?.needsAdmin === true;
  const allUsers = !portable && (wantsAllUsers || needsAllUsers);
  const folder = portable
    ? (picked.portable ?? state.folders.portable)
    : (pickedInstall ?? (allUsers ? state.folders.machine : state.folders.user));
  const kind = portable ? "portable" : "install";
  // An earlier copy's data stays where it is, and an app can't write into Program Files.
  const data = folder.dataLocation ?? (allUsers ? "appdata" : dataChoice[kind]);
  const problem = folder.problem ?? (portable && folder.needsAdmin ? "A portable copy can't save anything there. Choose another folder." : null);
  return {
    portable, setPortable, allUsers, setAllUsers, needsAllUsers, folder, data, problem,
    dataReason: folder.dataLocation
      ? `${state.name}'s data is already there, so it stays.`
      : allUsers
        ? "Apps can't save into Program Files, so data stays in AppData."
        : null,
    setData: (next: DataLocation) => setDataChoice((current) => ({ ...current, [kind]: next })),
    pick: (next: FolderInfo, forPortable: boolean) => setPicked((current) => ({ ...current, [forPortable ? "portable" : "install"]: next })),
    startMenu, setStartMenu, desktop, setDesktop, openWhenDone, setOpenWhenDone, integrations, setIntegrations,
  };
}
type Choices = ReturnType<typeof useChoices>;

function summarize(choices: Choices): string {
  if (choices.portable) return choices.data === "local" ? "Portable copy, data kept beside the app" : "Portable copy, data kept in AppData";
  const places = [choices.startMenu && "Start Menu", choices.desktop && "Desktop"].filter(Boolean);
  const shortcuts = places.length === 0 ? "no shortcuts" : `${places.join(" and ")} shortcut${places.length > 1 ? "s" : ""}`;
  return `${choices.allUsers ? "For all users" : "Only for you"}, ${shortcuts}`;
}

function Options({ state, choices }: { state: SetupState; choices: Choices }) {
  const { folder, portable, allUsers } = choices;
  return (
    <>
      <SegmentedControl
        fullWidth
        ariaLabel="Setup Type"
        value={portable ? "portable" : "install"}
        onChange={(next) => choices.setPortable(next === "portable")}
        options={[{ value: "install", label: "Install" }, { value: "portable", label: "Extract Portable" }]}
      />
      <div className="setup-field">
        <span className="setup-label">{portable ? "Extract To" : "Install Folder"}</span>
        <div className="setup-folder">
          <code data-tooltip={folder.path}>{folder.path}</code>
          <Button onClick={() => ask({ type: "browse", folder: folder.path, portable })}>Browse…</Button>
        </div>
        {choices.problem ? (
          <small className="setup-problem" role="alert">{choices.problem}</small>
        ) : (
          <small>
            {portable
              ? `${formatSize(state.size)} · no shortcuts, nothing added to Windows`
              : `${formatSize(state.size)} needed${folder.freeBytes === null ? "" : ` · ${formatSize(folder.freeBytes)} free`}`}
          </small>
        )}
      </div>
      {portable ? null : (
        <div className="setup-field">
          <span className="setup-label">Install For</span>
          <SegmentedControl
            fullWidth
            ariaLabel="Install For"
            value={allUsers ? "machine" : "user"}
            onChange={(next) => choices.setAllUsers(next === "machine")}
            options={[{ value: "user", label: "Only Me", disabled: choices.needsAllUsers }, { value: "machine", label: "All Users" }]}
          />
          {allUsers ? <small>Windows will ask for administrator permission.</small> : null}
        </div>
      )}
      <div className="setup-field">
        <span className="setup-label">Keep Data In</span>
        <SegmentedControl
          fullWidth
          ariaLabel="Keep Data In"
          value={choices.data}
          onChange={choices.setData}
          options={[
            { value: "appdata", label: "AppData", disabled: choices.dataReason !== null && choices.data !== "appdata" },
            { value: "local", label: "App Folder", disabled: choices.dataReason !== null && choices.data !== "local" },
          ]}
        />
        {choices.dataReason ? <small>{choices.dataReason}</small> : null}
      </div>
      <div className="setup-checks">
        {portable ? null : (
          <>
            <Check label="Start Menu Shortcut" checked={choices.startMenu} onChange={choices.setStartMenu} />
            <Check label="Desktop Shortcut" checked={choices.desktop} onChange={choices.setDesktop} />
            {state.integrations.map((item) => (
              <Check
                key={item.id}
                label={item.label}
                checked={choices.integrations.includes(item.id)}
                onChange={(next) => choices.setIntegrations((current) => (next ? [...current, item.id] : current.filter((id) => id !== item.id)))}
              />
            ))}
          </>
        )}
        <Check label={`Open ${state.name} When Finished`} checked={choices.openWhenDone} onChange={choices.setOpenWhenDone} />
      </div>
    </>
  );
}

function InstallScreen({ state, choices, start }: { state: SetupState; choices: Choices; start: (request: StartRequest) => void }) {
  const [open, setOpen] = useState(false);
  const showOptions = open || choices.problem !== null;
  const begin = () =>
    start({
      action: "install",
      integrations: choices.portable ? [] : choices.integrations,
      install: {
        portable: choices.portable,
        scope: choices.allUsers ? "machine" : "user",
        folder: choices.folder.path,
        dataLocation: choices.data,
        startMenu: choices.startMenu,
        desktop: choices.desktop,
      },
    });
  return (
    <Frame
      title={state.title}
      footer={
        <>
          <Button variant="boxless" className="setup-left" aria-expanded={showOptions} onClick={() => setOpen(!showOptions)}>{showOptions ? "Hide Options" : "Options"}</Button>
          <Button variant="primary" autoFocus disabled={choices.problem !== null} onClick={begin}>{choices.portable ? "Extract" : "Install"}</Button>
        </>
      }
    >
      <div className="setup-center">
        <img src={state.image} width={72} height={72} alt="" />
        <h1>{state.name}</h1>
        <p>Version {state.version} · {formatSize(state.size)}</p>
      </div>
      {showOptions ? (
        <Options state={state} choices={choices} />
      ) : (
        <div className="setup-summary">
          <code>{choices.folder.path}</code>
          <small>{summarize(choices)}</small>
        </div>
      )}
    </Frame>
  );
}

const EXISTING_WORDS = {
  older: { heading: "Upgrade", button: "Upgrade", hint: "Your data and settings are kept." },
  same: { heading: "Repair", button: "Repair", hint: "Puts back missing files, the Start Menu shortcut and the Windows entry. Your data is kept." },
  newer: { heading: "Go Back to an Older", button: "Install Older Version", hint: "This setup is older than what you have. Data saved by the newer version may not open in it." },
};

function ExistingScreen({ state, start }: { state: SetupState & { existing: NonNullable<SetupState["existing"]> }; start: (request: StartRequest) => void }) {
  const { existing } = state;
  const words = EXISTING_WORDS[existing.relation];
  const isSame = existing.relation === "same";
  return (
    <Frame
      title={state.title}
      footer={
        <>
          <Button variant="ghost" className="setup-left" onClick={() => ask({ type: "openUninstaller" })}>Uninstall…</Button>
          {existing.relation === "older" ? (
            <Button variant="boxless" tooltip="Upgrades and puts the Start Menu shortcut back" onClick={() => start({ action: "repair" })}>Repair</Button>
          ) : null}
          <Button variant="primary" autoFocus onClick={() => start({ action: isSame ? "repair" : "upgrade" })}>{words.button}</Button>
        </>
      }
    >
      <div className="setup-center">
        <img src={state.image} width={72} height={72} alt="" />
        <h1>{words.heading} {state.name}</h1>
        <p className="setup-versions">
          {isSame ? <>Version {state.version} is installed</> : <><span>{existing.version || "Unknown"}</span> → <b>{state.version}</b></>}
        </p>
      </div>
      <div className="setup-summary">
        <code>{existing.folder}</code>
        <small>{words.hint}</small>
        {existing.needsAdmin ? <small>Windows will ask for administrator permission.</small> : null}
      </div>
    </Frame>
  );
}

function UninstallScreen({ state, deleteData, setDeleteData, start }: {
  state: UninstallState;
  deleteData: boolean;
  setDeleteData: (next: boolean) => void;
  start: (request: StartRequest) => void;
}) {
  const { data } = state;
  const hasData = data.folders.length > 0;
  return (
    <Frame
      title={state.title}
      footer={
        <>
          <Button variant="boxless" autoFocus onClick={() => ask({ type: "close" })}>Cancel</Button>
          <Button variant="danger" onClick={() => start({ action: "uninstall", deleteData })}>{deleteData ? "Uninstall and Delete Data" : "Uninstall"}</Button>
        </>
      }
    >
      <Hero state={state} title={`Uninstall ${state.name}?`} detail={`Version ${state.version}`} />
      {hasData ? (
        <>
          <RadioCardGroup
            ariaLabel="Your Data"
            value={deleteData ? "delete" : "keep"}
            onChange={(next) => setDeleteData(next === "delete")}
            options={[
              { value: "keep", label: "Keep My Data", description: "Reinstalling later picks up where you left off." },
              {
                value: "delete",
                label: "Delete My Data",
                description: (
                  <>
                    <b className="setup-sig-size">{formatSize(data.size)}</b> of {data.description}, gone for good.
                  </>
                ),
              },
            ]}
          />
          <div className="setup-paths">{data.folders.map((folder) => <code key={folder}>{folder}</code>)}</div>
        </>
      ) : (
        <p className="setup-plain">It has no saved data on this PC.</p>
      )}
      {data.elsewhere.length > 0 ? (
        <div className="setup-paths">
          <small>There is older data it no longer uses here. It is kept either way:</small>
          {data.elsewhere.map((folder) => <code key={folder}>{folder}</code>)}
        </div>
      ) : null}
      {state.needsAdmin ? <small className="setup-plain">Windows will ask for administrator permission.</small> : null}
    </Frame>
  );
}

function wordsFor(state: FirstState, request: StartRequest | null): Words {
  const { name, version } = state;
  if (request?.action === "uninstall") {
    return {
      working: `Uninstalling ${name}…`,
      done: `${name} Is Uninstalled`,
      doneDetail: request.deleteData ? "Its data is deleted too." : "Your data is kept.",
      failed: `Couldn't Finish Uninstalling ${name}`,
    };
  }
  const portable = request?.install?.portable === true;
  return {
    working: portable ? `Extracting ${name}…` : request?.action === "install" ? `Installing ${name}…` : request?.action === "repair" ? `Repairing ${name}…` : `Updating ${name}…`,
    done: `${name} Is Ready`,
    doneDetail: portable ? `The portable copy is in ${request?.install?.folder}.` : `Version ${version} is installed.`,
    failed: portable ? `Couldn't Extract ${name}` : `Couldn't Install ${name}`,
  };
}

/** Keeps the window as tall as what it shows. */
function useWindowHeight() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    let isFirst = true;
    const observer = new ResizeObserver(() => {
      const height = Math.ceil(element.getBoundingClientRect().height);
      ask({ type: isFirst ? "ready" : "resize", height });
      isFirst = false;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return ref;
}

export function SetupApp({ state }: { state: FirstState }) {
  const [stage, setStage] = useState<Stage>(state.mode === "progress" ? STARTING : READY);
  const [request, setRequest] = useState<StartRequest | null>(null);
  const [deleteData, setDeleteData] = useState(false);
  const windowRef = useWindowHeight();

  const start = (next: StartRequest) => {
    setRequest(next);
    setStage(STARTING);
    ask({ type: "start", ...next });
  };

  let screen: ReactNode;
  if (stage.name !== "ready") {
    screen = (
      <StageScreen
        state={state}
        stage={stage}
        words={wordsFor(state, request)}
        onContinue={() => request && start({ ...request, closeApp: true })}
        onRetry={state.mode === "progress" ? null : () => setStage(READY)}
        canOpen={request !== null && request.action !== "uninstall"}
      />
    );
  } else if (state.mode === "uninstall") {
    screen = <UninstallScreen state={state} deleteData={deleteData} setDeleteData={setDeleteData} start={start} />;
  } else {
    screen = null;
  }

  return (
    <div className="setup-window" ref={windowRef}>
      {state.mode === "setup" ? (
        <SetupScreens state={state} stage={stage} setStage={setStage} start={start}>{screen}</SetupScreens>
      ) : (
        <>
          <Listener onTold={(message) => {
            const next = stageAfter(message);
            if (next) setStage(next);
          }} />
          {screen}
        </>
      )}
    </div>
  );
}

function Listener({ onTold }: { onTold: (message: Told) => void }) {
  useEffect(() => {
    window.fuzenSetup = onTold;
  });
  return null;
}

/** The choices outlive the working, failed and app-open screens, so trying again finds them as they were. */
function SetupScreens({ state, stage, setStage, start, children }: {
  state: SetupState;
  stage: Stage;
  setStage: (next: Stage) => void;
  start: (request: StartRequest) => void;
  children: ReactNode;
}) {
  const choices = useChoices(state);
  const { existing } = state;
  const onTold = (message: Told) => {
    if (message.type === "folder") {
      if (message.folder) choices.pick(message.folder, message.portable);
      return;
    }
    if (message.type === "done" && existing === null && choices.openWhenDone && message.notes.length === 0) {
      ask({ type: "openApp" });
      return;
    }
    const next = stageAfter(message);
    if (next) setStage(next);
  };
  return (
    <>
      <Listener onTold={onTold} />
      {stage.name !== "ready" ? children : existing ? <ExistingScreen state={{ ...state, existing }} start={start} /> : <InstallScreen state={state} choices={choices} start={start} />}
    </>
  );
}
