/**
 * Step 7: NTP Server Patch (optional, skippable), tracker step 6 "NTP"
 * Busy: the apply button keeps focus (aria-disabled while running). When the form is removed after a
 * success, focus moves to the success heading. Progress and success are announced in a persistent live region.
 * The typed server and the patch result live in the wizard store (`saved`, WIZ-01).
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { patchNtp, type PatchNtpResponse } from "../../api/wizard";
import WizardStep from "./WizardStep";
import { Icon } from "./Icon";
import WizardLiveStatus from "./WizardLiveStatus";
import "./wizard-base.css";
import "./Step7NtpPatch.css";
import { userErrorMessage } from "../../utils/errorMessages";
import type { NtpSaved } from "./setupWizardStore";

interface Step7Props {
  readonly deviceIp: string;
  readonly onNext: (ntpServer: string | null) => void;
  readonly onPrevious: () => void;
  /** The step's stored result from an earlier visit (WIZ-01). */
  readonly saved?: NtpSaved;
  /** Reports the typed server and the patch result to the wizard store. */
  readonly onSave?: (value: NtpSaved) => void;
}

const DEFAULT_NTP_SERVER = "pool.ntp.org";

export default function Step7NtpPatch({
  deviceIp,
  onNext,
  onPrevious,
  saved,
  onSave,
}: Readonly<Step7Props>) {
  const { t } = useTranslation();
  const [ntpServer, setNtpServer] = useState(saved?.server ?? DEFAULT_NTP_SERVER);
  const [patching, setPatching] = useState(false);
  const [result, setResult] = useState<PatchNtpResponse | null>(saved?.result ?? null);
  const [error, setError] = useState("");
  const successHeadingRef = useRef<HTMLHeadingElement>(null);
  const succeeded = Boolean(result?.success);

  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  useEffect(() => {
    onSaveRef.current?.({ server: ntpServer, result });
  }, [ntpServer, result]);

  // The form (and the button that was pressed) disappears on success: hand focus to the result
  // A result restored from the store (re-entry) keeps focus on the step title
  const succeededAtMountRef = useRef(succeeded);
  useEffect(() => {
    if (succeeded && !succeededAtMountRef.current) successHeadingRef.current?.focus();
  }, [succeeded]);

  const handlePatch = async () => {
    if (patching) return;
    setPatching(true);
    setError("");
    try {
      const trimmed = ntpServer.trim();
      const res = await patchNtp({ device_ip: deviceIp, ntp_server: trimmed });
      setResult(res);
      if (!res.success) setError(t("errors.unknown"));
    } catch (err) {
      setError(userErrorMessage(err));
    } finally {
      setPatching(false);
    }
  };

  let liveMessage = "";
  if (patching) liveMessage = t("setup.wizard.step7.btnPatching");
  else if (succeeded) liveMessage = t("setup.wizard.step7.successTitle");

  return (
    <WizardStep
      stepNumber={6}
      title={t("setup.wizard.step7.title")}
      description={t("setup.wizard.step7.description")}
      onNext={() => onNext(ntpServer.trim())}
      onPrevious={onPrevious}
      onSkip={result?.success ? undefined : () => onNext(null)}
      isNextDisabled={!result?.success}
      nextDisabledReason={t("setup.wizard.step7.nextDisabled")}
    >
      <div className="ntp-patch">
        {/* Static notice, not a live region (WIZ-09) */}
        <div className="ntp-optional-notice wz-status">
          <span className="ntp-optional-icon wz-icon" aria-hidden="true">
            {Icon.Info(20)}
          </span>
          <span className="ntp-optional-text">{t("setup.wizard.step7.optionalNotice")}</span>
        </div>
        <WizardLiveStatus message={liveMessage} />

        {!result?.success && (
          <div className="ntp-input-group wz-field">
            <label htmlFor="ntp-server" className="ntp-label wz-label">
              {t("setup.wizard.step7.serverLabel")}
            </label>
            <input
              id="ntp-server"
              type="text"
              className="ntp-input"
              value={ntpServer}
              onChange={(e) => setNtpServer(e.target.value)}
              placeholder={DEFAULT_NTP_SERVER}
              inputMode="url"
              autoCapitalize="none"
              spellCheck={false}
            />
            <small className="ntp-hint wz-hint">{t("setup.wizard.step7.serverHint")}</small>

            <button
              className="btn btn-primary ntp-patch-btn"
              onClick={handlePatch}
              disabled={!ntpServer.trim()}
              aria-disabled={patching || undefined}
              aria-busy={patching || undefined}
            >
              {patching ? (
                <>
                  <span className="spinner-small" />
                  {t("setup.wizard.step7.btnPatching")}
                </>
              ) : (
                <>
                  {Icon.Clock(20)} {t("setup.wizard.step7.btnPatch")}
                </>
              )}
            </button>
          </div>
        )}

        {error && (
          <div className="ntp-error wz-status wz-status--error" role="alert">
            <div className="error-icon">{Icon.CircleX()}</div>
            <div className="error-content">
              <strong>{t("setup.wizard.step7.errorTitle")}</strong>
              <p>{error}</p>
            </div>
          </div>
        )}

        {result?.success && (
          <div className="ntp-success wz-result">
            <div className="success-icon" aria-hidden="true">
              {Icon.CircleCheck(28)}
            </div>
            <h3 ref={successHeadingRef} tabIndex={-1} className="success-title">
              {t("setup.wizard.step7.successTitle")}
            </h3>
            <p className="success-message">{result.message}</p>
          </div>
        )}
      </div>
    </WizardStep>
  );
}
