/**
 * Step 3: Power Cycle (tracker step 2)
 * 30 s auto-check on the first visit only; the check can be repeated ("Check again"), Back and Next are locked while it runs.
 * The SSH decision is two rows with their consequence. Choosing "temporary" after "permanent" undoes nothing: the
 * server does not touch the device for "temporary". Next waits for the answer of the speaker, so the step says when
 * permanent SSH could not be enabled.
 */
import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { checkPorts } from "../../api/wizard";
import WizardStep from "./WizardStep";
import CopyableCommand from "./CopyableCommand";
import RadioRows from "./RadioRows";
import StepNotice from "./StepNotice";
import { Icon } from "./Icon";
import "./wizard-base.css";
import "./Step3PowerCycle.css";
import { isUnanswered, speakerInUseMessage, userErrorMessage } from "../../utils/errorMessages";
import { useWizardState } from "../../hooks/useWizardState";
import { busyProps } from "../../utils/busy";

// ─── Component ─────────────────────────────────────────────────────────────────

type SshClient = "terminal" | "putty";

interface Step3Props {
  deviceIp: string;
  /** Sends the decision and goes on; rejects when the speaker did not take it. */
  onSSHDecision: (makePermanent: boolean) => Promise<void>;
  /** Goes on although permanent SSH could not be enabled. */
  onContinueWithoutSsh: () => void;
  onPrevious: () => void;
}

export default function Step3PowerCycle({
  deviceIp,
  onSSHDecision,
  onContinueWithoutSsh,
  onPrevious,
}: Readonly<Step3Props>) {
  const { t } = useTranslation();
  const [checking, setChecking] = useState(false);
  // Results live in the wizard memory: going back shows the check and the choice as they were left
  const [portsAvailable, setPortsAvailable] = useWizardState("power:portsAvailable", false);
  const [errorMessage, setErrorMessage] = useWizardState("power:error", "");
  const [checkAttempts, setCheckAttempts] = useWizardState("power:checkAttempts", 0);
  const [sshClient, setSshClient] = useState<SshClient>("terminal");
  const [sshDecision, setSshDecision] = useWizardState<boolean | null>("power:sshDecision", null);

  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  // Why OCT refused to change the speaker, when it said so
  const [refusal, setRefusal] = useState<string | null>(null);
  // A request got no answer: the speaker may have permanent SSH, whatever a later one says
  const [sshLost, setSshLost] = useWizardState("power:sshLost", false);

  // The retry button goes away with its error box: the focus waits on the SSH choice meanwhile
  const decisionRef = useRef<HTMLDivElement>(null);
  const retrySave = () => {
    decisionRef.current?.focus();
    void handleNext();
  };

  const handleNext = async () => {
    if (saving || sshDecision === null) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      await onSSHDecision(sshDecision);
    } catch (error) {
      console.error("enable-permanent-ssh failed:", error);
      if (isUnanswered(error)) setSshLost(true);
      setRefusal(speakerInUseMessage(error));
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  };

  const handleCheckPorts = async () => {
    if (checking) return;
    setChecking(true);
    setErrorMessage("");
    setCheckAttempts((prev) => prev + 1);

    try {
      const result = await checkPorts({ device_ip: deviceIp, timeout: 10 });
      setPortsAvailable(result.has_ssh);

      if (!result.has_ssh) {
        setErrorMessage(t("errors.sshFailed"));
      }
    } catch (error) {
      const message = userErrorMessage(error);
      setErrorMessage(message);
      setPortsAvailable(false);
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    // Auto-check after 30 seconds
    if (checkAttempts === 0) {
      const timer = setTimeout(() => {
        void handleCheckPorts();
      }, 30000);
      return () => clearTimeout(timer);
    }
    return undefined; // Explicit return for other code paths
    // eslint-disable-next-line @eslint-react/exhaustive-deps
  }, [checkAttempts]);

  const instructionSteps = [
    {
      title: "setup.wizard.step3.instructionStep1",
      desc: "setup.wizard.step3.instructionStep1Desc",
    },
    {
      title: "setup.wizard.step3.instructionStep2",
      desc: "setup.wizard.step3.instructionStep2Desc",
    },
    {
      title: "setup.wizard.step3.instructionStep3",
      desc: "setup.wizard.step3.instructionStep3Desc",
    },
    {
      title: "setup.wizard.step3.instructionStep4",
      desc: "setup.wizard.step3.instructionStep4Desc",
    },
    {
      title: "setup.wizard.step3.instructionStep5",
      desc: "setup.wizard.step3.instructionStep5Desc",
    },
  ];

  const checkButtonLabelKey =
    checkAttempts === 0 ? "setup.wizard.step3.btnCheckNow" : "setup.wizard.step3.btnCheckAgain";

  return (
    <WizardStep
      title={t("setup.wizard.step3.title")}
      description={t("setup.wizard.step3.description")}
      warning={t("setup.wizard.step3.warning")}
      onNext={() => void handleNext()}
      nextBusyLabel={saving ? t("setup.saving") : undefined}
      actionPending={!portsAvailable}
      onPrevious={onPrevious}
      busy={checking}
      isNextDisabled={!portsAvailable || sshDecision === null}
      nextDisabledReason={t("setup.wizard.step3.nextDisabled")}
    >
      <div className="power-cycle">
        {/* Instructions */}
        <div className="power-cycle-steps">
          <h3 className="power-cycle-title">{t("setup.wizard.step3.sectionInstructions")}</h3>
          <ol className="wz-steps">
            {instructionSteps.map((s) => (
              <li key={s.title}>
                <strong>{t(s.title)}</strong>
                <p>{t(s.desc)}</p>
              </li>
            ))}
          </ol>
        </div>

        {/* Status Check */}
        <div className="power-cycle-check">
          <h3 className="power-cycle-title">{t("setup.wizard.step3.sectionStatus")}</h3>

          {!checking && !portsAvailable && checkAttempts === 0 && (
            <output className="power-cycle-status pending wz-status wz-status--warning">
              <span className="wz-icon" aria-hidden="true">
                {Icon.Hourglass()}
              </span>
              <div className="wz-status-body">
                <strong className="wz-status-title">{t("setup.wizard.step3.statusWaiting")}</strong>
                <p>{t("setup.wizard.step3.statusWaitingHint")}</p>
              </div>
            </output>
          )}

          {!checking && portsAvailable && (
            <output className="power-cycle-status success wz-status wz-status--success">
              <span className="wz-icon" aria-hidden="true">
                {Icon.CircleCheck()}
              </span>
              <div className="wz-status-body">
                <strong className="wz-status-title">
                  {t("setup.wizard.step3.statusAvailable")}
                </strong>
                <p>{t("setup.wizard.step3.statusAvailableHint")}</p>
              </div>
            </output>
          )}

          {!checking && !portsAvailable && checkAttempts > 0 && errorMessage && (
            <StepNotice
              tone="error"
              className="power-cycle-status error"
              title={t("setup.wizard.step3.statusError")}
              text={errorMessage}
            />
          )}

          <button
            className={`btn ${portsAvailable ? "btn-outline" : "btn-primary"} power-cycle-check-btn`}
            onClick={() => void handleCheckPorts()}
            {...busyProps(checking)}
          >
            {checking && <span className="spinner-small" aria-hidden="true" />}
            {checking ? t("setup.wizard.step3.btnChecking") : t(checkButtonLabelKey)}
          </button>

          {portsAvailable && (
            <div ref={decisionRef} tabIndex={-1} className="ssh-decision">
              <h4 className="ssh-decision-title">
                {Icon.Lock(20)} {t("setup.wizard.step3.sshTitle")}
              </h4>
              <RadioRows
                label={t("setup.wizard.step3.sshTitle")}
                value={sshDecision === null ? "" : String(sshDecision)}
                onChange={(id) => {
                  setSshDecision(id === "true");
                  setSaveFailed(false);
                }}
                rows={[
                  {
                    id: "true",
                    title: t("setup.wizard.step3.sshPermanentLabel"),
                    sub: t("setup.wizard.step3.sshPermanentDesc"),
                  },
                  {
                    id: "false",
                    title: t("setup.wizard.step3.sshTemporaryLabel"),
                    sub: t("setup.wizard.step3.sshTemporaryDesc"),
                  },
                ]}
              />
              {saveFailed && (
                <StepNotice
                  tone="error"
                  className="ssh-decision-error"
                  title={t(`setup.wizard.step3.${sshLost ? "sshSaveUnknown" : "sshSaveFailed"}`)}
                  text={
                    refusal ??
                    t(`setup.wizard.step3.${sshLost ? "sshSaveUnknownHint" : "sshSaveFailedHint"}`)
                  }
                >
                  <button className="btn btn-outline" onClick={retrySave}>
                    {t("common.retry")}
                  </button>
                  <button className="btn btn-secondary" onClick={onContinueWithoutSsh}>
                    {t(
                      sshLost
                        ? "restore.execution.continue"
                        : "setup.wizard.step3.sshContinueWithout"
                    )}
                  </button>
                </StepNotice>
              )}
            </div>
          )}
        </div>

        {/* SSH Command Hint — collapsible */}
        <details className="ssh-manual-test-collapsible">
          <summary className="ssh-manual-test-summary">
            {Icon.Wrench()}
            <span>{t("setup.wizard.step3.advancedTitle")}</span>
          </summary>
          <div className="power-cycle-ssh-hint">
            <p className="ssh-manual-test-hint">
              <strong>{t("setup.wizard.step3.advancedWhy")}</strong>{" "}
              {t("setup.wizard.step3.advancedWhyText")}
            </p>
            <p className="ssh-hint-description">{t("setup.wizard.step3.advancedDesc")}</p>

            {/* Client Switcher */}
            <div className="ui-chips">
              <button
                className="ui-chip"
                aria-pressed={sshClient === "terminal"}
                onClick={() => setSshClient("terminal")}
              >
                {t("setup.wizard.step3.tabTerminal")}
              </button>
              <button
                className="ui-chip"
                aria-pressed={sshClient === "putty"}
                onClick={() => setSshClient("putty")}
              >
                {t("setup.wizard.step3.tabPuTTY")}
              </button>
            </div>

            {sshClient === "terminal" && (
              <CopyableCommand
                command={String.raw`ssh \
  -o HostKeyAlgorithms=ssh-rsa \
  -o PubkeyAcceptedKeyTypes=ssh-rsa \
  -o KexAlgorithms=diffie-hellman-group1-sha1 \
  -o Ciphers=aes128-cbc \
  root@${deviceIp || "<IP>"}`}
              />
            )}

            {sshClient === "putty" && (
              <ol className="wz-steps putty-instructions">
                <li>{t("setup.wizard.step3.puttyStep1", { ip: deviceIp || "<IP>" })}</li>
                <li>{t("setup.wizard.step3.puttyStep2")}</li>
                <li>{t("setup.wizard.step3.puttyStep3")}</li>
                <li>{t("setup.wizard.step3.puttyStep4")}</li>
                <li>{t("setup.wizard.step3.puttyStep5")}</li>
              </ol>
            )}

            <small className="ssh-hint-note">{t("setup.wizard.step3.sshPasswordHint")}</small>
          </div>
        </details>

        {/* Troubleshooting */}
        {checkAttempts > 0 && !portsAvailable && (
          <div className="power-cycle-troubleshooting wz-status wz-status--warning">
            <span className="wz-icon" aria-hidden="true">
              {Icon.Alert()}
            </span>
            <div className="wz-status-body">
              <h4 className="troubleshooting-title">
                {t("setup.wizard.step3.troubleshootingTitle")}
              </h4>
              <ul className="troubleshooting-list">
                <li>{t("setup.wizard.step3.troubleshootingItem1")}</li>
                <li>{t("setup.wizard.step3.troubleshootingItem2")}</li>
                <li>{t("setup.wizard.step3.troubleshootingItem3")}</li>
                <li>{t("setup.wizard.step3.troubleshootingItem4")}</li>
                <li>{t("setup.wizard.step3.troubleshootingItem5")}</li>
                <li>{t("setup.wizard.step3.troubleshootingItem6")}</li>
              </ul>
            </div>
          </div>
        )}
      </div>
    </WizardStep>
  );
}
