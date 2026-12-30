/**
 * RestoreVerification - confirms that a restore took effect (Milestone 4, task 17).
 *
 * The restore ends with the firmware reboot. Confirmed means: the speaker was seen going
 * offline and coming back on the live event stream, then the read-only diagnosis agrees (a
 * clean restore must show the Bose service address again, which a speaker reports only after
 * the reboot). Every state is recorded in the wizard audit log ("restore_operation").
 * A restart seen by the execution step before "Continue" counts as well (plan W7).
 */
import { useState, useEffect, useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import "./RestoreSteps.css";
import { Icon } from "./Icon";
import { getDeviceDiagnosis } from "../../api/diagnostics";
import { useDeviceEventContext } from "../../contexts/DeviceEventContext";
import { isOfflineConnection } from "../../hooks/useDeviceEvents";
import { createWizardAudit } from "../../hooks/useWizardAudit";
import { useFocusOnPhaseChange } from "../../hooks/useFocusOnPhaseChange";
import { useWizardState } from "../../hooks/useWizardState";

const TIMEOUT_SECONDS = 240;

type Phase =
  | "waiting_offline"
  | "waiting_online"
  | "verifying"
  | "not_yet"
  | "succeeded"
  | "failed"
  | "outcome_unknown";

interface RestoreVerificationProps {
  readonly deviceId: string;
  readonly restoreType: "backup" | "clean";
  /** Goes on to the summary; `confirmed` is false when only the user saw the speaker. */
  readonly onVerified: (confirmed: boolean) => void;
  readonly onPrevious: () => void;
}

export default function RestoreVerification({
  deviceId,
  restoreType,
  onVerified,
  onPrevious,
}: Readonly<RestoreVerificationProps>) {
  const { t } = useTranslation();
  const { subscribe } = useDeviceEventContext();
  const [restart] = useWizardState<"none" | "gone" | "back">("restore:restart", "none");
  const [phase, setPhase] = useState<Phase>(
    restart === "gone" ? "waiting_online" : "waiting_offline"
  );
  const [elapsed, setElapsed] = useState(0);
  const rebootSeenRef = useRef(restart !== "none");
  const auditRef = useRef(createWizardAudit(deviceId));

  const record = useCallback((next: Phase) => {
    setPhase(next);
    const event = { waiting_online: "wait_online", verifying: "verify" } as Partial<
      Record<Phase, string>
    >;
    auditRef.current.log("restore_operation", event[next] ?? next);
  }, []);

  const verify = useCallback(async () => {
    record("verifying");
    try {
      const codes = new Set((await getDeviceDiagnosis(deviceId)).findings.map((f) => f.code));
      const healthy = codes.has("reachable.ok") && codes.has("identity.ok");
      if (restoreType === "clean") {
        // The Bose address shows only after the reboot: a safe proof even without events
        if (healthy && codes.has("marge.bose_cloud")) record("succeeded");
        else if (healthy && !rebootSeenRef.current) setPhase("not_yet");
        else record("failed");
      } else if (!healthy) {
        record("failed");
      } else {
        record(rebootSeenRef.current ? "succeeded" : "outcome_unknown");
      }
    } catch {
      record(rebootSeenRef.current ? "failed" : "outcome_unknown");
    }
  }, [deviceId, restoreType, record]);

  // Gone and back before "Continue": nothing more to wait for
  useEffect(() => {
    if (restart === "back") void verify();
  }, [restart, verify]);

  useEffect(
    () =>
      subscribe("connection", deviceId, (data) => {
        if (isOfflineConnection(data.connection_state)) {
          if (!rebootSeenRef.current) {
            rebootSeenRef.current = true;
            record("waiting_online");
          }
        } else if (data.connection_state === "connected" && rebootSeenRef.current) {
          void verify();
        }
      }),
    [deviceId, subscribe, record, verify]
  );

  const waiting = phase === "waiting_offline" || phase === "waiting_online" || phase === "not_yet";
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [waiting]);
  useEffect(() => {
    if (waiting && elapsed >= TIMEOUT_SECONDS) {
      record(rebootSeenRef.current ? "failed" : "outcome_unknown");
    }
  }, [waiting, elapsed, record]);

  const unknown = phase === "outcome_unknown";
  const done = phase === "succeeded" || phase === "failed" || unknown;
  const message: Record<Phase, string> = {
    waiting_offline: t("restore.verification.waitingReboot"),
    waiting_online: t("restore.verification.waitingOnline"),
    verifying: t("restore.verification.verifying"),
    not_yet: t("restore.verification.notYet"),
    succeeded:
      restoreType === "clean"
        ? t("restore.verification.succeededClean")
        : t("restore.verification.succeededBackup"),
    failed: t("restore.verification.failed"),
    outcome_unknown: t("restore.verification.unknown"),
  };
  const boxRef = useRef<HTMLDivElement>(null);
  // The box is a live region and reads itself: the focus goes to its button, while the check runs to the title
  let focusTarget = ".restore-verification__state .btn";
  if (phase === "succeeded") focusTarget = ".wizard-btn-next";
  else if (phase === "verifying") focusTarget = ".wizard-step-title";
  useFocusOnPhaseChange(boxRef, phase, focusTarget);
  let toneClass = "";
  if (phase === "succeeded") toneClass = " wz-status--success";
  else if (done) toneClass = " wz-status--warning";

  return (
    <WizardStep
      title={t("restore.verification.title")}
      description={t("restore.verification.description")}
      onPrevious={onPrevious}
      onNext={phase === "succeeded" ? () => onVerified(true) : undefined}
      isNextDisabled={phase !== "succeeded"}
      busy={phase === "verifying"}
      nextLabel={t("restore.verification.continue")}
    >
      <div
        ref={boxRef}
        className={`restore-verification__state wz-status${toneClass}`}
        role={done ? "alert" : "status"}
        aria-live="polite"
        data-phase={phase}
      >
        {phase === "verifying" && <span className="wz-spinner" aria-hidden="true" />}
        {phase === "succeeded" && (
          <span className="wz-icon" aria-hidden="true">
            {Icon.CircleCheck()}
          </span>
        )}
        {(phase === "failed" || unknown) && (
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert()}
          </span>
        )}
        <div className="wz-status-body">
          {unknown && (
            <strong className="wz-status-title">{t("restore.verification.unknownTitle")}</strong>
          )}
          <p>{message[phase]}</p>
          {/* OCT cannot know the remaining time: the bar only says that things move */}
          {waiting && (
            <span className="wz-progress wz-progress--indeterminate" aria-hidden="true">
              <span className="wz-progress-bar" />
            </span>
          )}
          <div className="wz-status-actions">
            {waiting && (
              <button className="btn btn-secondary" onClick={() => void verify()}>
                {Icon.Search(16)} {t("restore.verification.checkNow")}
              </button>
            )}
            {unknown && (
              <button className="btn btn-primary" onClick={() => void verify()}>
                {t("setup.wizard.step8.btnCheckAgain")}
              </button>
            )}
            {(phase === "failed" || unknown) && (
              <button
                className={`btn ${unknown ? "btn-outline" : "btn-primary"}`}
                onClick={() => onVerified(false)}
              >
                {t("restore.verification.manual_confirm")}
              </button>
            )}
          </div>
        </div>
      </div>
    </WizardStep>
  );
}
