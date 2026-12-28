/**
 * ManualIPModal – dialog for manually configuring device IP addresses.
 *
 * Shows the stored list, checks the format when the field is left and on save, and replaces the
 * stored list. Without the stored list nothing can be saved: it would be erased.
 */
import { useId, useRef, useState, type FocusEvent } from "react";
import { useTranslation } from "react-i18next";
import { useManualIPs, useSetManualIPs } from "../hooks/useSettings";
import { getApiErrorMessage } from "../utils/apiErrors";
import { busyProps } from "../utils/busy";
import { isValidIp } from "../utils/ipAddress";
import LoadError from "./LoadError";
import Loading from "./Loading";
import Modal from "./Modal";
import { Icon } from "./Icon";
import "./ManualIPModal.css";

interface ManualIPModalProps {
  /** Whether the modal is visible */
  isOpen: boolean;
  /** Called when the user closes or successfully saves */
  onClose: () => void;
  /** Called after a successful save: the addresses are stored, but nobody has looked there yet */
  onSaved?: () => void;
}

const parseIps = (text: string) =>
  text
    .split(/[,\n]/)
    .map((ip) => ip.trim())
    .filter(Boolean);

export default function ManualIPModal({ isOpen, onClose, onSaved }: Readonly<ManualIPModalProps>) {
  const { t } = useTranslation();
  const fieldId = useId();
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  /** What the user typed; null shows the stored list, also when that arrives late */
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [invalid, setInvalid] = useState("");

  const { data: stored, isError: loadFailed, refetch } = useManualIPs();
  const setManualIPs = useSetManualIPs();
  const saving = setManualIPs.isPending;
  const text = typed ?? stored?.join("\n") ?? "";

  // Every opening starts from the stored list
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    setTyped(null);
    setError(null);
    setInvalid("");
  }

  /** Remembers the wrong entries for the message under the field; true when all are right. */
  const validate = () => {
    const wrong = parseIps(text).filter((ip) => !isValidIp(ip));
    setInvalid(wrong.join(", "));
    return wrong.length === 0;
  };

  const handleBlur = (e: FocusEvent) => {
    // On the way to a button of the dialog the layout must not move; Save checks by itself
    if (!(e.relatedTarget instanceof HTMLButtonElement)) validate();
  };

  const handleSave = async () => {
    if (saving) return;
    setError(null);
    if (!validate()) {
      fieldRef.current?.focus();
      return;
    }
    try {
      await setManualIPs.mutateAsync(parseIps(text));
    } catch (e) {
      setError(getApiErrorMessage(t, e, "manualIpModal.saveError"));
      return;
    }
    onClose();
    onSaved?.();
  };

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="md"
      labelledBy="manual-ip-title"
      describedBy="manual-ip-desc"
      overlayData={{ "data-test": "modal-overlay" }}
      panelData={{ "data-test": "modal-content" }}
    >
      <div className="dlg-head">
        <h2 id="manual-ip-title" className="dlg-title" data-test="modal-title">
          {t("manualIpModal.title")}
        </h2>
        <button
          type="button"
          className="btn btn-ghost btn-icon dlg-close"
          onClick={onClose}
          aria-label={t("common.close")}
          title={t("common.close")}
        >
          {Icon.X(22)}
        </button>
      </div>

      <div className="dlg-body">
        <p id="manual-ip-desc" className="dlg-text">
          {t("manualIpModal.description")}
        </p>

        {!stored && loadFailed ? (
          <LoadError
            variant="inline"
            message={t("manualIpModal.loadError")}
            onRetry={() => void refetch()}
          />
        ) : (
          <div className="ui-field">
            <label htmlFor={fieldId} className="ui-label">
              {t("manualIpModal.label")}
            </label>
            <textarea
              id={fieldId}
              ref={fieldRef}
              value={text}
              onChange={(e) => {
                setTyped(e.target.value);
                setInvalid("");
              }}
              onBlur={handleBlur}
              placeholder={t("manualIpModal.placeholder")}
              rows={6}
              maxLength={600}
              readOnly={saving || !stored}
              className="ui-textarea"
              data-test="ip-textarea"
              data-autofocus
              aria-describedby={invalid ? "ip-validation-error manual-ip-hint" : "manual-ip-hint"}
              aria-invalid={invalid ? true : undefined}
              spellCheck={false}
            />
            {!stored && <Loading label={t("manualIpModal.loading")} />}
            <div className="mip-msg">
              {invalid && (
                <div
                  id="ip-validation-error"
                  className="ui-field-error"
                  data-test="modal-validation-error"
                >
                  {Icon.CircleX(16)}
                  <span>{t("manualIpModal.invalidFormat", { ips: invalid })}</span>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="wz-status" id="manual-ip-hint">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Info(20)}
          </span>
          <div className="wz-status-body">
            <p>{t("manualIpModal.hint")}</p>
          </div>
        </div>

        {error && (
          <div className="wz-status wz-status--error" role="alert">
            <span className="wz-icon" aria-hidden="true">
              {Icon.CircleX(20)}
            </span>
            <div className="wz-status-body">
              <p>{error}</p>
            </div>
          </div>
        )}
      </div>

      <div className="dlg-actions">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onClose}
          data-test="cancel-button"
        >
          {t("common.cancel")}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void handleSave()}
          disabled={!stored}
          {...busyProps(saving)}
          data-test="save-button"
        >
          {saving && <span className="spinner-small" aria-hidden="true" />}
          {saving ? t("manualIpModal.saving") : t("manualIpModal.save")}
        </button>
      </div>
    </Modal>
  );
}
