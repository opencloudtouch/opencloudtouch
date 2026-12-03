import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button, DialogActions, DialogHeader, Icon } from "../ui";
import Modal from "./Modal";

/**
 * ConfirmDialog — accessible modal replacement for window.confirm().
 *
 * REFACT-107: Native browser dialogs block the main thread and cannot
 * be styled. This component renders an alertdialog on the shared Modal
 * (native <dialog>: focus trap, inert background, Esc, focus return) with the library dialog header and footer.
 * Initial focus: Cancel (the safe default); OK for informational dialogs. A destructive confirmation carries an icon.
 *
 * Usage:
 *   <ConfirmDialog
 *     open={showDialog}
 *     title="Löschen"
 *     message="Möchten Sie das Preset wirklich löschen?"
 *     onConfirm={() => { deletePreset(); setShowDialog(false); }}
 *     onCancel={() => setShowDialog(false)}
 *   />
 */

interface ConfirmDialogProps {
  /** Whether the dialog is visible */
  open: boolean;
  /** Dialog heading */
  title?: string;
  /** Body text shown to the user */
  message: string;
  /** Label for the confirm button (default: t("common.confirm")) */
  confirmLabel?: string;
  /** Label for the cancel button (default: t("common.cancel")) */
  cancelLabel?: string;
  /** Called when the user confirms */
  onConfirm: () => void;
  /** Hide Cancel for informational dialogs that only need an OK action. */
  showCancelButton?: boolean;
  /** Stage 5 (optional, additive): red confirm button for destructive actions */
  destructive?: boolean;
  /** Called when the user cancels (Escape, overlay click, close button, cancel button) */
  onCancel: () => void;
  /** Optional content above the message (e.g. who is affected) */
  children?: ReactNode;
}

export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  showCancelButton = true,
  destructive = false,
  children,
}: ConfirmDialogProps) {
  const { t } = useTranslation();
  // one instance per dialog: two dialogs on a page must not share ids
  const titleId = useId();
  const messageId = useId();
  const resolvedTitle = title ?? t("common.confirm");
  const resolvedConfirmLabel = confirmLabel ?? t("common.confirm");
  const resolvedCancelLabel = cancelLabel ?? t("common.cancel");

  return (
    <Modal
      open={open}
      onClose={onCancel}
      size="sm"
      role="alertdialog"
      labelledBy={titleId}
      describedBy={messageId}
      overlayData={{ "data-testid": "confirm-dialog-overlay" }}
    >
      <DialogHeader
        titleId={titleId}
        title={resolvedTitle}
        icon={destructive ? Icon.Alert(20) : undefined}
        danger={destructive}
        onClose={onCancel}
        closeLabel={t("common.close")}
      />
      <div className="dlg-body">
        {children}
        <p id={messageId} className="dlg-text">
          {message}
        </p>
      </div>
      <DialogActions
        cancel={
          showCancelButton ? (
            <Button
              variant="secondary"
              onClick={onCancel}
              data-testid="confirm-dialog-cancel"
              data-autofocus=""
            >
              {resolvedCancelLabel}
            </Button>
          ) : undefined
        }
        primary={
          <Button
            variant={destructive ? "danger" : "primary"}
            onClick={onConfirm}
            data-testid="confirm-dialog-confirm"
            data-autofocus={showCancelButton ? undefined : ""}
          >
            {resolvedConfirmLabel}
          </Button>
        }
      />
    </Modal>
  );
}
