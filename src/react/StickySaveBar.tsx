import type { ReactNode } from "react";
import { Button } from "./Button.js";

export interface StickySaveBarProps {
  dirty: boolean;
  onSave: () => void | Promise<void>;
  onDiscard: () => void;
  saving?: boolean;
  disabled?: boolean;
  message?: ReactNode;
  saveLabel?: string;
  discardLabel?: string;
  className?: string;
}

/**
 * Shared `2A` Sticky Bottom Bar for both full-screen editors and scrollable modals:
 * status message on the left, boxless `Discard` + `primary` `Save Changes` on the right.
 */
export function StickySaveBar({
  dirty,
  onSave,
  onDiscard,
  saving = false,
  disabled = false,
  message = "You have unsaved changes.",
  saveLabel = "Save Changes",
  discardLabel = "Discard",
  className,
}: StickySaveBarProps) {
  if (!dirty && !saving) return null;

  return (
    <div
      className={className ? `fui-save-bar ${className}` : "fui-save-bar"}
      role="region"
      aria-label="Unsaved Changes"
    >
      <div className="fui-save-bar-status">{message}</div>
      <div className="fui-save-bar-actions">
        <Button
          variant="boxless"
          size="sm"
          disabled={saving || disabled}
          onClick={onDiscard}
        >
          {discardLabel}
        </Button>
        <Button
          variant="primary"
          size="sm"
          loading={saving}
          disabled={disabled}
          onClick={() => void onSave()}
        >
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}
