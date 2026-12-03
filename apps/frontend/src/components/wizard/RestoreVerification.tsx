/**
 * RestoreVerification - Post-reboot verification (SSDP + DNS check)
 * Props, state, 5 s poll, 120 s wait, handlers and t() keys unchanged. The wait is the library Countdown (timestamp based,
 * determinate bar, polite announcements); after the timeout it offers "Retry" and the manual confirmation.
 */
import { useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import "./RestoreSteps.css";
import { Alert, Countdown } from "../../ui";

interface RestoreVerificationProps {
  readonly stepNumber: number;
  readonly deviceIp: string;
  readonly onVerified: () => void;
  readonly onPrevious: () => void;
}

const WAIT_SECONDS = 120;
const POLL_SECONDS = 5;

export default function RestoreVerification({
  stepNumber,
  deviceIp,
  onVerified,
  onPrevious,
}: RestoreVerificationProps) {
  const { t } = useTranslation();
  const [left, setLeft] = useState(WAIT_SECONDS);
  const [deviceOnline, setDeviceOnline] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  /** Asks the device list whether the device is back. Resolves to true when it is listed. */
  const checkDevice = useCallback(async (): Promise<boolean> => {
    try {
      const response = await fetch(`/api/devices`);
      if (response.ok) {
        const data = await response.json();
        const devicesList: { ip: string }[] = data.devices || [];
        return devicesList.some((d) => d.ip === deviceIp);
      }
    } catch {
      // Device not yet online
    }
    return false;
  }, [deviceIp]);

  return (
    <WizardStep
      stepNumber={stepNumber}
      title={t("restore.verification.title", "Waiting for Device")}
      description={t(
        "restore.verification.description",
        "Device is rebooting. Waiting for it to come back online..."
      )}
      onPrevious={onPrevious}
      onNext={deviceOnline ? onVerified : undefined}
      isNextDisabled={!deviceOnline}
      isLoading={!deviceOnline && !timedOut}
      nextLabel={t("restore.verification.continue", "Continue")}
    >
      <div className="restore-verification wizard-stack">
        {!deviceOnline && (
          <div
            className={
              timedOut ? "restore-verification__timeout" : "restore-verification__countdown"
            }
          >
            <Countdown
              seconds={WAIT_SECONDS}
              pollSeconds={POLL_SECONDS}
              expireTo="timeout"
              noPause
              title={t("restore.verification.waitingTitle", "Waiting for the device")}
              description={t("restore.verification.countdown", "Checking in {{seconds}}s...", {
                seconds: left,
              })}
              texts={{
                timeout: {
                  title: t("restore.verification.timeoutTitle", "Device not detected"),
                  description: t(
                    "restore.verification.timeout",
                    "Device not detected after 120s. It may have received a new IP via DHCP."
                  ),
                },
                checking: {
                  title: t("restore.verification.checkingTitle", "Checking the device"),
                  description: t("restore.verification.checkingText", "Asking for the device list ..."),
                },
              }}
              labels={{
                pause: "",
                resume: "",
                check: t("restore.verification.checkNow", "Check now"),
                checking: t("restore.verification.checking", "Checking..."),
                retry: t("common.retry", "Retry"),
                override: t("restore.verification.manual_confirm", "Device is back — I can see it"),
              }}
              announcements={{
                remaining: (seconds) => t("setup.countdown.remaining", "{{seconds}} seconds left", { seconds }),
                checking: t("restore.verification.checkingTitle", "Checking the device"),
                timeout: t("restore.verification.timeoutTitle", "Device not detected"),
                done: t("restore.verification.online", "Device is back online!"),
              }}
              barLabel={t("restore.verification.waitingTitle", "Waiting for the device")}
              barValueText={(seconds) => t("setup.countdown.remaining", "{{seconds}} seconds left", { seconds })}
              onTick={setLeft}
              onCheck={checkDevice}
              onTimeout={() => setTimedOut(true)}
              onRetry={() => setTimedOut(false)}
              onOverride={onVerified}
              onDone={() => setDeviceOnline(true)}
            />
          </div>
        )}

        {deviceOnline && (
          <Alert variant="success" className="restore-verification__online">
            {t("restore.verification.online", "Device is back online!")}
          </Alert>
        )}
      </div>
    </WizardStep>
  );
}
