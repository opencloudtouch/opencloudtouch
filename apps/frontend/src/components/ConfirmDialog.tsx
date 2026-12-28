import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import Modal from "./Modal";
import { Icon } from "./Icon";
import { busyProps } from "../utils/busy";

/**
 * ConfirmDialog — accessible modal replacement for window.confirm().
 *
 * REFACT-107: Native browser dialogs block the main thread and cannot
 * be styled. This component renders an alertdialog on the shared Modal
 * (native <dialog>: focus trap, inert background, focus return).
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
  /** Shows the message as a bordered notice with a warning icon (a risk the user must read) */
  notice?: boolean;
  /** The confirmed action runs: spinner in the confirm button, further clicks are ignored. Cancel (and Escape) only close the dialog then, so the button says "Close" */
  busy?: boolean;
  /** Text of the confirm button while busy (default: the confirm label) */
  busyLabel?: string;
  /** What went wrong, in one translated sentence; read out at once */
  error?: string | null;
  /** Called when the user cancels (Escape, overlay click, cancel button) */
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
  notice = false,
  busy = false,
  busyLabel,
  error,
  children,
}: Readonly<ConfirmDialogProps>) {
  const { t } = useTranslation();
  const resolvedTitle = title ?? t("common.confirm");
  const resolvedConfirmLabel = confirmLabel ?? t("common.confirm");
  const resolvedCancelLabel = busy ? t("common.close") : (cancelLabel ?? t("common.cancel"));
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  // Focus the cancel button when dialog opens (safe default)
  useEffect(() => {
    if (open) {
      (showCancelButton ? cancelRef : confirmRef).current?.focus();
    }
  }, [open, showCancelButton]);

  return (
    <Modal
      open={open}
      onClose={onCancel}
      size="sm"
      role="alertdialog"
      labelledBy="confirm-dialog-title"
      describedBy="confirm-dialog-message"
      overlayData={{ "data-testid": "confirm-dialog-overlay" }}
    >
      <div className="dlg-head">
        <h2 id="confirm-dialog-title" className="dlg-title">
          {resolvedTitle}
        </h2>
      </div>
      <div className="dlg-body">
        {children}
        {notice ? (
          <div className="dlg-notice" data-testid="dialog-notice">
            <span aria-hidden="true">{Icon.Alert(20)}</span>
            <p id="confirm-dialog-message" className="dlg-text">
              {message}
            </p>
          </div>
        ) : (
          <p id="confirm-dialog-message" className="dlg-text">
            {message}
          </p>
        )}
        {error && (
          <p className="ui-field-error" role="alert" data-testid="confirm-dialog-error">
            {Icon.CircleX(16)}
            <span>{error}</span>
          </p>
        )}
      </div>
      <div className="dlg-actions">
        {showCancelButton && (
          <button
            ref={cancelRef}
            className="btn btn-secondary"
            onClick={onCancel}
            data-testid="confirm-dialog-cancel"
          >
            {resolvedCancelLabel}
          </button>
        )}
        <button
          ref={confirmRef}
          className={`btn ${destructive ? "btn-danger" : "btn-primary"}`}
          {...busyProps(busy)}
          onClick={() => {
            if (!busy) onConfirm();
          }}
          data-testid="confirm-dialog-confirm"
        >
          {busy && <span className="spinner-small" aria-hidden="true" />}
          {busy ? (busyLabel ?? resolvedConfirmLabel) : resolvedConfirmLabel}
        </button>
      </div>
    </Modal>
  );
}
