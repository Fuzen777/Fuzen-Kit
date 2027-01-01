import { useState } from "react";
import { ICONS } from "../core/icons.js";
import { describeBetaChannel, isBetaVersion, type UpdateChannel, type UpdaterSnapshot } from "../core/updater.js";
import { Button } from "./Button.js";
import { Modal } from "./Modal.js";
import { SvgIcon } from "./ReleaseBody.js";
import { ToggleSwitch } from "./ToggleSwitch.js";

export interface BetaMarkProps {
  /** The version the app runs. Nothing shows while it is a stable one. */
  version: string;
  className?: string;
}

/** The small "Beta" after an app's name in its title bar, in the app's color, while it runs a beta. */
export function BetaMark({ version, className }: BetaMarkProps) {
  if (!isBetaVersion(version)) return null;
  return <span className={className ? `fui-beta-mark ${className}` : "fui-beta-mark"}>Beta</span>;
}

interface BetaChannelRowProps {
  appName: string;
  snapshot: UpdaterSnapshot;
  onChangeChannel: (channel: UpdateChannel) => void | Promise<void>;
  onGoBackToStable?: () => void | Promise<void>;
  onReportProblem?: () => void;
}

/** The choice to get betas, for apps that offer it: asked in place when it is turned on, and how to leave when it is turned off. */
export function BetaChannelRow({ appName, snapshot, onChangeChannel, onGoBackToStable, onReportProblem }: BetaChannelRowProps) {
  const [asking, setAsking] = useState<"join" | "leave" | null>(null);
  const isOn = snapshot.channel === "beta";
  const runsBeta = isBetaVersion(snapshot.currentVersion);
  const text = describeBetaChannel(appName, snapshot);
  const isBusy = snapshot.phase === "applying";
  const change = (channel: UpdateChannel) => {
    setAsking(null);
    void onChangeChannel(channel);
  };
  const toggle = (next: boolean) => {
    if (asking === "join") return setAsking(null);
    if (next) return runsBeta ? change("beta") : setAsking("join");
    if (runsBeta && snapshot.canGoBack && onGoBackToStable) return setAsking("leave");
    change("stable");
  };

  return (
    <div className="fui-about-seg-row">
      <ToggleSwitch checked={isOn || asking === "join"} disabled={isBusy} onChange={toggle} label="Get Beta Versions" />
      {asking === "join" && !isOn && (
        <div className="fui-update-banner fui-beta-note" data-tone="warning" role="alert">
          <SvgIcon svg={ICONS.warning} className="fui-update-banner-icon" />
          <div className="fui-update-banner-copy">{text.join}</div>
          <div className="fui-update-banner-actions">
            <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>Cancel</Button>
            <Button size="sm" variant="primary" onClick={() => change("beta")}>Get Beta Versions</Button>
          </div>
        </div>
      )}
      {!isOn && runsBeta && (
        <div className="fui-update-banner fui-beta-note" role="status">
          <SvgIcon svg={ICONS.info} className="fui-update-banner-icon" />
          <div className="fui-update-banner-copy">{text.waiting}</div>
        </div>
      )}
      {runsBeta && onReportProblem && (
        <div>
          <Button size="sm" variant="secondary" icon={<SvgIcon svg={ICONS.external} />} onClick={onReportProblem}>
            Report a Problem
          </Button>
        </div>
      )}
      <Modal
        open={asking === "leave"}
        onClose={() => setAsking(null)}
        size="sm"
        title="Back to Stable"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAsking(null)}>Cancel</Button>
            <Button
              variant="secondary"
              onClick={() => {
                setAsking(null);
                void onGoBackToStable?.();
              }}
            >
              {text.goBackLabel}
            </Button>
            <Button variant="primary" onClick={() => change("stable")}>{text.waitLabel}</Button>
          </>
        }
      >
        <p className="fui-beta-text">{text.leave}</p>
        <p className="fui-beta-text">{text.goBack}</p>
      </Modal>
    </div>
  );
}
