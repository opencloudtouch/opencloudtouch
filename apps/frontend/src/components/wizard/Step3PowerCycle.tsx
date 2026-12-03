/**
 * Step 3: Power Cycle (tracker step 2)
 * Logic, props, API call, 30 s auto-check and t() keys unchanged. The 30 s wait is shown by the library Countdown
 * (display only: the check itself still runs from the existing timer), the SSH decision is a radio group of ChoiceOptions.
 */
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { checkPorts } from "../../api/wizard";
import WizardStep from "./WizardStep";
import CopyableCommand from "./CopyableCommand";
import { Icon } from "./Icon";
import {
  Alert,
  Button,
  ChoiceGroup,
  ChoiceOption,
  Countdown,
  Disclosure,
  NumberedSteps,
  Tabs,
} from "../../ui";
import "./wizard-base.css";
import "./Step3PowerCycle.css";
import { userErrorMessage } from "../../utils/errorMessages";

/** The translations of some labels start with an emoji; headings and tabs read better without it. */
const stripLeadingSymbols = (text: string) => text.replace(/^[^\p{L}\p{N}]+/u, "");

const AUTO_CHECK_SECONDS = 30;

// ─── Component ─────────────────────────────────────────────────────────────────

type SshClient = "terminal" | "putty";

interface Step3Props {
  deviceIp: string;
  deviceName: string;
  onSSHDecision: (makePermanent: boolean) => void;
  onPrevious: () => void;
}

export default function Step3PowerCycle({
  deviceIp,
  deviceName,
  onSSHDecision,
  onPrevious,
}: Step3Props) {
  const { t } = useTranslation();
  const [checking, setChecking] = useState(false);
  const [portsAvailable, setPortsAvailable] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [checkAttempts, setCheckAttempts] = useState(0);
  const [sshClient, setSshClient] = useState<SshClient>("terminal");
  const [sshDecision, setSshDecision] = useState<boolean | null>(null);

  const handleDecision = (makePermanent: boolean) => {
    setSshDecision(makePermanent);
  };

  const handleCheckPorts = async () => {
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
        handleCheckPorts();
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

  // The countdown stands for the first, automatic check: waiting and (while it runs) checking.
  const showCountdown = !portsAvailable && (checkAttempts === 0 || (checking && checkAttempts === 1));
  const sshCommand = `ssh \\
  -o HostKeyAlgorithms=ssh-rsa \\
  -o PubkeyAcceptedKeyTypes=ssh-rsa \\
  -o KexAlgorithms=diffie-hellman-group1-sha1 \\
  -o Ciphers=aes128-cbc \\
  root@${deviceIp || "<IP>"}`;
  const puttySteps = [
    t("setup.wizard.step3.puttyStep1", { ip: deviceIp || "<IP>" }),
    t("setup.wizard.step3.puttyStep2"),
    t("setup.wizard.step3.puttyStep3"),
    t("setup.wizard.step3.puttyStep4"),
    t("setup.wizard.step3.puttyStep5"),
  ];
  const troubleshootingItems = [
    t("setup.wizard.step3.troubleshootingItem1"),
    t("setup.wizard.step3.troubleshootingItem2"),
    t("setup.wizard.step3.troubleshootingItem3"),
    t("setup.wizard.step3.troubleshootingItem4"),
    t("setup.wizard.step3.troubleshootingItem5"),
    t("setup.wizard.step3.troubleshootingItem6"),
  ];

  return (
    <WizardStep
      stepNumber={2}
      title={t("setup.wizard.step3.title")}
      description={t("setup.wizard.step3.description")}
      warning={t("setup.wizard.step3.warning")}
      onNext={() => onSSHDecision(sshDecision ?? false)}
      onPrevious={onPrevious}
      isNextDisabled={!portsAvailable || sshDecision === null}
      nextDisabledReason={t("setup.wizard.step3.nextDisabled")}
    >
      <div className="power-cycle wizard-stack">
        {/* Instructions */}
        <section className="power-cycle-steps wizard-section">
          <h3 className="ui-h3 wizard-section-title">
            {t("setup.wizard.step3.sectionInstructions")}
          </h3>
          <NumberedSteps
            line
            aria-label={t("setup.wizard.step3.sectionInstructions")}
            steps={instructionSteps.map((s) => ({
              id: s.title,
              title: t(s.title),
              description: t(s.desc),
            }))}
          />
        </section>

        {/* Status Check */}
        <section className="power-cycle-check wizard-section">
          <h3 className="ui-h3 wizard-section-title">{t("setup.wizard.step3.sectionStatus")}</h3>

          {showCountdown && (
            <Countdown
              className="power-cycle-status"
              seconds={AUTO_CHECK_SECONDS}
              state={checking ? "checking" : "running"}
              noPause
              title={t("setup.wizard.step3.statusWaiting")}
              description={t("setup.wizard.step3.statusWaitingHint")}
              texts={{
                checking: {
                  title: t("setup.wizard.step3.statusChecking"),
                  description: `${t("setup.wizard.step3.statusCheckingDevice")} ${deviceName}`,
                },
              }}
              labels={{
                pause: "",
                resume: "",
                check: t("setup.wizard.step3.btnCheckNow"),
                checking: t("setup.wizard.step3.btnChecking"),
                retry: t("setup.wizard.step3.btnCheckAgain"),
              }}
              announcements={{
                remaining: (seconds) => t("setup.countdown.remaining", "{{seconds}} seconds left", { seconds }),
                checking: t("setup.wizard.step3.statusChecking"),
              }}
              barLabel={t("setup.wizard.step3.statusWaiting")}
              onCheck={async () => {
                await handleCheckPorts();
              }}
            />
          )}

          {checking && checkAttempts > 1 && (
            <Alert
              variant="info"
              className="power-cycle-status checking"
              title={t("setup.wizard.step3.statusChecking")}
            >
              {t("setup.wizard.step3.statusCheckingDevice")} {deviceName}
            </Alert>
          )}

          {!checking && portsAvailable && (
            <Alert
              variant="success"
              className="power-cycle-status success"
              title={t("setup.wizard.step3.statusAvailable")}
            >
              {t("setup.wizard.step3.statusAvailableHint")}
            </Alert>
          )}

          {!checking && !portsAvailable && checkAttempts > 0 && errorMessage && (
            <Alert
              variant="error"
              emphasis="loud"
              className="power-cycle-status error"
              title={t("setup.wizard.step3.statusError")}
            >
              {errorMessage}
            </Alert>
          )}

          {!showCountdown && checkAttempts > 0 && (
            <Button
              variant="secondary"
              className="power-cycle-check-btn"
              icon={Icon.RefreshCw(18)}
              busy={checking}
              onClick={handleCheckPorts}
            >
              {checking ? t("setup.wizard.step3.btnChecking") : t(checkButtonLabelKey)}
            </Button>
          )}

          {/* SSH persistence decision */}
          {portsAvailable && (
            <ChoiceGroup className="ssh-risk-assessment" legend={t("setup.wizard.step3.sshTitle")}>
              <ChoiceOption
                name="ssh-decision"
                className="risk-card risk-card--permanent"
                icon={Icon.LockOpen(22)}
                label={t("setup.wizard.step3.sshPermanentLabel")}
                checked={sshDecision === true}
                onChange={() => handleDecision(true)}
              />
              <ChoiceOption
                name="ssh-decision"
                className="risk-card risk-card--temporary"
                icon={Icon.DoorOpen(22)}
                label={t("setup.wizard.step3.sshTemporaryLabel")}
                checked={sshDecision === false}
                onChange={() => handleDecision(false)}
              />
            </ChoiceGroup>
          )}
        </section>

        {/* Troubleshooting */}
        {checkAttempts > 0 && !portsAvailable && (
          <Alert
            variant="warning"
            className="power-cycle-troubleshooting"
            title={stripLeadingSymbols(t("setup.wizard.step3.troubleshootingTitle"))}
            items={troubleshootingItems}
          />
        )}

        {/* SSH command hint: collapsible */}
        <Disclosure
          className="ssh-manual-test-collapsible"
          summary={
            <span className="wizard-disclosure-title">
              {Icon.Wrench(18)}
              <span>{t("setup.wizard.step3.advancedTitle")}</span>
            </span>
          }
        >
          <div className="power-cycle-ssh-hint wizard-stack">
            <p className="ssh-manual-test-hint">
              <strong>{t("setup.wizard.step3.advancedWhy")}</strong>{" "}
              {t("setup.wizard.step3.advancedWhyText")}
            </p>
            <p className="ssh-hint-description">{t("setup.wizard.step3.advancedDesc")}</p>

            <Tabs
              label={t("setup.wizard.step3.advancedTitle")}
              value={sshClient}
              onChange={(id) => setSshClient(id as SshClient)}
              tabs={[
                {
                  id: "terminal",
                  label: stripLeadingSymbols(t("setup.wizard.step3.tabTerminal")),
                  panel: (
                    <CopyableCommand
                      command={sshCommand}
                      label={t("setup.wizard.step3.sshCommandLabel", "SSH command")}
                    />
                  ),
                },
                {
                  id: "putty",
                  label: stripLeadingSymbols(t("setup.wizard.step3.tabPuTTY")),
                  panel: (
                    <NumberedSteps
                      className="putty-instructions"
                      aria-label={stripLeadingSymbols(t("setup.wizard.step3.tabPuTTY"))}
                      steps={puttySteps.map((text, i) => ({ id: String(i), title: text }))}
                    />
                  ),
                },
              ]}
            />

            <small className="ssh-hint-note ui-small">
              {t("setup.wizard.step3.sshPasswordHint")}
            </small>
          </div>
        </Disclosure>
      </div>
    </WizardStep>
  );
}
