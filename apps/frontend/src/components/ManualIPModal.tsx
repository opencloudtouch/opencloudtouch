/**
 * ManualIPModal – dialog for manually configuring device IP addresses.
 *
 * Validates IP format and persists via the settings API.
 * Stage 5: markup moved onto the shared Modal (native <dialog>).
 */
import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useManualIPs, useSetManualIPs } from "../hooks/useSettings";
import { getApiErrorMessage } from "../utils/apiErrors";
import Modal from "./Modal";
import { Icon } from "./Icon";
import "./ManualIPModal.css";

interface ManualIPModalProps {
  /** Whether the modal is visible */
  isOpen: boolean;
  /** Called when the user closes or successfully saves */
  onClose: () => void;
}

const IP_REGEX = /^(\d{1,3}\.){3}\d{1,3}$/;

/** The entries of the field (comma or newline separated), without blanks. */
function parseIps(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((ip) => ip.trim())
    .filter((ip) => ip.length > 0);
}

export default function ManualIPModal({ isOpen, onClose }: Readonly<ManualIPModalProps>) {
  const { t } = useTranslation();
  const [ipList, setIpList] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const { data: manualIPs = [] } = useManualIPs();
  const setManualIPs = useSetManualIPs();

  // Pre-fill with existing IPs whenever modal opens
  useEffect(() => {
    if (isOpen) {
      setIpList(manualIPs.length > 0 ? manualIPs.join("\n") : "");
      setError(null);
      setValidationError(null);
      setSuccess(false);
    }
  }, [isOpen]); // eslint-disable-line @eslint-react/exhaustive-deps

  /** The validation message for the value, null when every entry is a valid address. */
  const validate = (value: string): string | null => {
    const invalidIPs = parseIps(value).filter((ip) => !IP_REGEX.test(ip));
    return invalidIPs.length > 0
      ? t("manualIpModal.invalidFormat", { ips: invalidIPs.join(", ") })
      : null;
  };

  // Validation runs on blur and on Save, never per keystroke: typing "192." must not report an error.
  // A shown error only disappears while typing once the input is valid again.
  const handleIpListChange = (value: string) => {
    setIpList(value);
    if (validationError && validate(value) === null) setValidationError(null);
  };

  const handleBlur = () => setValidationError(validate(ipList));

  const handleSaveIPs = async () => {
    if (setManualIPs.isPending) return;
    setError(null);
    setSuccess(false);

    const invalid = validate(ipList);
    if (invalid) {
      // One error, under the field: the field gets the focus so it is read with its error
      setValidationError(invalid);
      textareaRef.current?.focus();
      return;
    }
    const ips = parseIps(ipList);

    try {
      await setManualIPs.mutateAsync(ips);
      setSuccess(true);
      setTimeout(() => {
        onClose();
        setIpList("");
        setSuccess(false);
      }, 1500);
    } catch (e) {
      setError(getApiErrorMessage(t, e, "manualIpModal.saveError"));
    }
  };

  const describedBy = validationError ? "ip-validation-error manual-ip-hint" : "manual-ip-hint";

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
          className="btn btn-ghost btn-icon dlg-close"
          onClick={onClose}
          aria-label={t("common.close")}
        >
          {Icon.X(22)}
        </button>
      </div>

      <div className="dlg-body">
        <p id="manual-ip-desc" className="dlg-text">
          {t("manualIpModal.description")}
        </p>

        <div className="ui-field">
          <textarea
            ref={textareaRef}
            value={ipList}
            onChange={(e) => handleIpListChange(e.target.value)}
            onBlur={handleBlur}
            placeholder={t("manualIpModal.placeholder")}
            rows={6}
            maxLength={600}
            disabled={setManualIPs.isPending}
            className="ui-textarea"
            data-test="ip-textarea"
            data-autofocus
            aria-labelledby="manual-ip-desc"
            aria-describedby={describedBy}
            aria-invalid={validationError ? true : undefined}
            spellCheck={false}
          />

          {/* The only place of the validation error; mounted empty so a new error is announced */}
          <div
            id="ip-validation-error"
            className={validationError ? "ui-field-error modal-validation-error" : undefined}
            role="alert"
            data-test="modal-validation-error"
          >
            {validationError && (
              <>
                {Icon.CircleX(16)}
                <span>{validationError}</span>
              </>
            )}
          </div>
        </div>

        <div className="wz-status" id="manual-ip-hint">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Info(20)}
          </span>
          <div className="wz-status-body">
            <p className="mip-hint-text">{t("manualIpModal.hint")}</p>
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

        {success && (
          <output className="wz-status wz-status--success">
            <span className="wz-icon" aria-hidden="true">
              {Icon.CircleCheck(20)}
            </span>
            <div className="wz-status-body">
              <p>{t("manualIpModal.saved")}</p>
            </div>
          </output>
        )}
      </div>

      <div className="dlg-actions">
        <button
          className="btn btn-secondary"
          onClick={onClose}
          disabled={setManualIPs.isPending}
          data-test="cancel-button"
        >
          {t("common.cancel")}
        </button>
        <button
          className="btn btn-primary"
          onClick={handleSaveIPs}
          // Busy pattern: aria-disabled keeps the focus on the button while the save runs
          aria-disabled={setManualIPs.isPending || undefined}
          aria-busy={setManualIPs.isPending}
          data-test="save-button"
        >
          {setManualIPs.isPending && <span className="spinner-small" aria-hidden="true" />}
          {setManualIPs.isPending ? t("manualIpModal.saving") : t("manualIpModal.save")}
        </button>
      </div>
    </Modal>
  );
}
