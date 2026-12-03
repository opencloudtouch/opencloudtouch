/**
 * ManualIPModal – dialog for manually configuring device IP addresses.
 *
 * Validates IP format and persists via the settings API.
 * Shared Modal (native <dialog>) with the library dialog header and footer; the textarea has a visible label.
 */
import { useId, useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useManualIPs, useSetManualIPs } from "../hooks/useSettings";
import { getApiErrorMessage } from "../utils/apiErrors";
import { Alert, Button, DialogActions, DialogHeader, Field, TextArea } from "../ui";
import Modal from "./Modal";

interface ManualIPModalProps {
  /** Whether the modal is visible */
  isOpen: boolean;
  /** Called when the user closes or successfully saves */
  onClose: () => void;
}

export default function ManualIPModal({ isOpen, onClose }: ManualIPModalProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const descId = useId();
  const [ipList, setIpList] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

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

  // REFACT-135: Real-time validation as user types
  const handleIpListChange = (value: string) => {
    setIpList(value);
    setValidationError(null);

    const ips = value
      .split(/[,\n]/)
      .map((ip) => ip.trim())
      .filter((ip) => ip.length > 0);

    if (ips.length > 0) {
      const ipRegex = /^(\d{1,3}\.){3}\d{1,3}$/;
      const invalidIPs = ips.filter((ip) => !ipRegex.test(ip));
      if (invalidIPs.length > 0) {
        setValidationError(t("manualIpModal.invalidFormat", { ips: invalidIPs.join(", ") }));
      }
    }
  };

  const handleSaveIPs = async () => {
    setError(null);
    setSuccess(false);

    // Parse IPs (comma or newline separated)
    const ips = ipList
      .split(/[,\n]/)
      .map((ip) => ip.trim())
      .filter((ip) => ip.length > 0);

    // Basic IP validation
    const ipRegex = /^(\d{1,3}\.){3}\d{1,3}$/;
    const invalidIPs = ips.filter((ip) => !ipRegex.test(ip));

    if (invalidIPs.length > 0) {
      setError(t("manualIpModal.invalidFormat", { ips: invalidIPs.join(", ") }));
      return;
    }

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

  const pending = setManualIPs.isPending;

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="md"
      labelledBy={titleId}
      describedBy={descId}
      overlayData={{ "data-test": "modal-overlay" }}
      panelData={{ "data-test": "modal-content" }}
    >
      <DialogHeader
        titleId={titleId}
        title={<span data-test="modal-title">{t("manualIpModal.title")}</span>}
        onClose={onClose}
        closeLabel={t("common.close")}
        busy={pending}
      />

      <div className="dlg-body">
        <p id={descId} className="dlg-text">
          {t("manualIpModal.description")}
        </p>

        <Field
          label={t("manualIpModal.label", "IP addresses")}
          hint={t("manualIpModal.hint")}
          error={validationError}
        >
          <TextArea
            value={ipList}
            onChange={(e) => handleIpListChange(e.target.value)}
            placeholder={t("manualIpModal.placeholder")}
            rows={6}
            maxLength={600}
            disabled={pending}
            data-test="ip-textarea"
            data-autofocus
            spellCheck={false}
          />
        </Field>

        {error && <Alert variant="error">{error}</Alert>}

        {success && <Alert variant="success">{t("manualIpModal.saved")}</Alert>}
      </div>

      <DialogActions
        busy={pending}
        cancel={
          <Button variant="secondary" onClick={onClose} data-test="cancel-button">
            {t("common.cancel")}
          </Button>
        }
        primary={
          <Button onClick={handleSaveIPs} data-test="save-button">
            {pending ? t("manualIpModal.saving") : t("manualIpModal.save")}
          </Button>
        }
      />
    </Modal>
  );
}
