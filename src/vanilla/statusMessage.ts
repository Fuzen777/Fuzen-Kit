import { ICONS } from "../core/icons.js";
import type { StatusMessageAction, StatusTone } from "../core/primitives.js";
import { createButton } from "./primitives.js";

function makeEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const STATUS_ICONS: Record<StatusTone, string> = {
  success: ICONS.checkCircle,
  warning: ICONS.warning,
  error: ICONS.alertCircle,
  neutral: ICONS.info,
};

export interface VanillaStatusMessageOptions {
  tone: StatusTone;
  message: string;
  title?: string;
  detail?: string;
  detailMono?: boolean;
  primaryAction?: StatusMessageAction;
  secondaryAction?: StatusMessageAction;
  onDismiss?: () => void;
  iconSvg?: string;
  className?: string;
}

export interface VanillaStatusMessageHandle {
  element: HTMLDivElement;
  update: (next: Partial<VanillaStatusMessageOptions>) => void;
  destroy: () => void;
}

/**
 * Framework-agnostic `DESIGN.md` 4-tone inline status message (`success`, `warning`, `error`, `neutral`)
 * with selectable `12 px` detail and right-aligned `sm` fix actions.
 */
export function createStatusMessage(
  initial: VanillaStatusMessageOptions,
): VanillaStatusMessageHandle {
  const opts: VanillaStatusMessageOptions = { detailMono: true, ...initial };
  const root = makeEl("div", "fui-status-message");
  let cleanups: Array<() => void> = [];

  const clearListeners = () => {
    for (const fn of cleanups) fn();
    cleanups = [];
  };

  const render = () => {
    clearListeners();
    root.replaceChildren();
    root.className = opts.className
      ? `fui-status-message ${opts.className}`
      : "fui-status-message";
    root.dataset.tone = opts.tone;
    root.setAttribute("role", opts.tone === "error" ? "alert" : "status");

    const head = makeEl("div", "fui-status-message-head");
    const iconSpan = makeEl("span", "fui-status-message-icon");
    iconSpan.setAttribute("aria-hidden", "true");
    iconSpan.innerHTML = opts.iconSvg ?? STATUS_ICONS[opts.tone];

    const copy = makeEl("div", "fui-status-message-copy");
    if (opts.title) {
      copy.appendChild(makeEl("div", "fui-status-message-title", opts.title));
    }
    copy.appendChild(makeEl("div", "fui-status-message-body", opts.message));
    if (opts.detail) {
      const detailEl = makeEl("div", "fui-status-message-detail", opts.detail);
      detailEl.dataset.mono = opts.detailMono === false ? "false" : "true";
      copy.appendChild(detailEl);
    }

    head.append(iconSpan, copy);

    if (opts.onDismiss) {
      const dismissBtn = makeEl("button", "fui-btn fui-btn-ghost fui-btn-icon");
      dismissBtn.type = "button";
      dismissBtn.setAttribute("aria-label", "Dismiss");
      dismissBtn.dataset.tooltip = "Dismiss";
      dismissBtn.innerHTML = ICONS.close;
      const onDismiss = opts.onDismiss;
      dismissBtn.addEventListener("click", onDismiss);
      cleanups.push(() => dismissBtn.removeEventListener("click", onDismiss));
      head.appendChild(dismissBtn);
    }

    root.appendChild(head);

    if (opts.secondaryAction || opts.primaryAction) {
      const actions = makeEl("div", "fui-status-message-actions");
      if (opts.secondaryAction) {
        const sec = opts.secondaryAction;
        const secBtn = createButton({
          variant: "boxless",
          size: "sm",
          label: sec.label,
          loading: sec.loading,
          disabled: sec.disabled,
          tooltip: sec.tooltip,
          onClick: () => sec.onClick(),
        });
        cleanups.push(() => secBtn.destroy());
        actions.appendChild(secBtn.element);
      }
      if (opts.primaryAction) {
        const pri = opts.primaryAction;
        const priBtn = makeEl("button", "fui-btn fui-btn-fix fui-btn-sm");
        priBtn.type = "button";
        priBtn.dataset.tone = opts.tone;
        priBtn.disabled = Boolean(pri.disabled || pri.loading);
        if (pri.tooltip) priBtn.dataset.tooltip = pri.tooltip;
        const content = makeEl("span", "fui-btn-content");
        content.append(makeEl("span", "fui-truncate", pri.label));
        priBtn.appendChild(content);
        if (pri.loading) {
          priBtn.dataset.loading = "true";
          priBtn.setAttribute("aria-busy", "true");
          const spinner = makeEl("span", "fui-btn-spinner");
          spinner.setAttribute("aria-hidden", "true");
          priBtn.appendChild(spinner);
        }
        const onPriClick = () => {
          if (!priBtn.disabled) pri.onClick();
        };
        priBtn.addEventListener("click", onPriClick);
        cleanups.push(() => priBtn.removeEventListener("click", onPriClick));
        actions.appendChild(priBtn);
      }
      root.appendChild(actions);
    }
  };

  render();

  return {
    element: root,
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
