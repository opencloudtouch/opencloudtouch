/**
 * Step 7: NTP Server Patch (optional, skippable), tracker step 6 "NTP"
 * Server and result live in the wizard memory; the server can be applied again, Back is locked while it runs.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { patchNtp, type PatchNtpResponse } from "../../api/wizard";
import WizardStep from "./WizardStep";
import StepNotice from "./StepNotice";
import { Icon } from "./Icon";
import "./wizard-base.css";
import "./Step7NtpPatch.css";
import { speakerInUseMessage, userErrorMessage } from "../../utils/errorMessages";
import { useWizardState } from "../../hooks/useWizardState";
import { busyProps } from "../../utils/busy";
import RepeatPanel from "./RepeatPanel";

interface Step7Props {
  readonly deviceIp: string;
  readonly onNext: (ntpServer: string | null) => void;
  readonly onPrevious: () => void;
  /** Called after every attempt that may have changed the speaker: it needs a new restart and check. */
  readonly onPatched?: () => void;
}

const DEFAULT_NTP_SERVER = "pool.ntp.org";

export default function Step7NtpPatch({
  deviceIp,
  onNext,
  onPrevious,
  onPatched,
}: Readonly<Step7Props>) {
  const { t } = useTranslation();
  const [ntpServer, setNtpServer] = useWizardState("ntp:server", DEFAULT_NTP_SERVER);
  const [patching, setPatching] = useState(false);
  const [result, setResult] = useWizardState<PatchNtpResponse | null>("ntp:result", null);
  const [error, setError] = useWizardState("ntp:error", "");
  // The server the speaker got: the field may be edited afterwards without applying it
  const [appliedServer, setAppliedServer] = useWizardState<string | null>("ntp:applied", null);
  const done = Boolean(result?.success);

  const handlePatch = async () => {
    if (patching) return;
    setPatching(true);
    setError("");
    let refused = false;
    try {
      const trimmed = ntpServer.trim();
      const res = await patchNtp({ device_ip: deviceIp, ntp_server: trimmed });
      setResult(res);
      if (res.success) setAppliedServer(trimmed);
      else setError(t("errors.unknown"));
    } catch (err) {
      refused = speakerInUseMessage(err) !== null;
      setError(userErrorMessage(err));
    } finally {
      setPatching(false);
      if (!refused) onPatched?.();
    }
  };

  return (
    <WizardStep
      title={t("setup.wizard.step7.title")}
      description={t("setup.wizard.step7.description")}
      onNext={() => onNext(appliedServer)}
      onPrevious={onPrevious}
      busy={patching}
      actionPending={!done}
      status={done ? t("setup.wizard.step7.successTitle") : ""}
      onSkip={done ? undefined : () => onNext(null)}
      isNextDisabled={!done}
      nextDisabledReason={t("setup.wizard.step7.nextDisabled")}
    >
      <div className="ntp-patch">
        <div className="ntp-optional-notice wz-status">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Info(20)}
          </span>
          <div className="wz-status-body">
            <p>{t("setup.wizard.step7.optionalNotice")}</p>
          </div>
        </div>

        <div className="ntp-input-group wz-field">
          <label htmlFor="ntp-server" className="ntp-label wz-label">
            {t("setup.wizard.step7.serverLabel")}
          </label>
          <input
            id="ntp-server"
            type="text"
            className="ui-input ntp-input"
            value={ntpServer}
            onChange={(e) => setNtpServer(e.target.value)}
            placeholder={DEFAULT_NTP_SERVER}
            inputMode="url"
            autoCapitalize="none"
            spellCheck={false}
            readOnly={patching}
            aria-describedby="ntp-server-hint"
          />
          <small id="ntp-server-hint" className="wz-hint">
            {t("setup.wizard.step7.serverHint")}
          </small>

          <RepeatPanel finished={done} cost={t("setup.repeatCost")}>
            <button
              className={`btn ${done ? "btn-outline" : "btn-primary"} ntp-patch-btn`}
              onClick={() => void handlePatch()}
              disabled={!ntpServer.trim()}
              {...busyProps(patching)}
            >
              {patching ? (
                <>
                  <span className="spinner-small" aria-hidden="true" />
                  {t("setup.wizard.step7.btnPatching")}
                </>
              ) : (
                <>
                  {Icon.Clock(20)}{" "}
                  {done ? t("setup.wizard.step7.btnPatchAgain") : t("setup.wizard.step7.btnPatch")}
                </>
              )}
            </button>
          </RepeatPanel>
        </div>

        {error && (
          <StepNotice
            tone="error"
            className="ntp-error"
            title={t("setup.wizard.step7.errorTitle")}
            text={error}
          />
        )}

        {result?.success && (
          <div className="ntp-success wz-result">
            <span className="success-icon" aria-hidden="true">
              {Icon.CircleCheck(28)}
            </span>
            <h3 className="success-title">{t("setup.wizard.step7.successTitle")}</h3>
            <p className="success-message">
              {t("setup.wizard.step7.successText", { server: appliedServer ?? "" })}
            </p>
          </div>
        )}
      </div>
    </WizardStep>
  );
}
