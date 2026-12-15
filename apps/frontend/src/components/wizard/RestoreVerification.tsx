/**
 * RestoreVerification - confirms that a restore took effect (Milestone 4, task 17).
 *
 * The restore ends with the firmware reboot. Confirmed means: the speaker was seen going
 * offline and coming back on the live event stream, then the read-only diagnosis agrees (a
 * clean restore must show the Bose service address again, which a speaker reports only after
 * the reboot). Every state is recorded in the wizard audit log ("restore_operation").
 *
 * The waiting time is shown as what it is: a clock up to the timeout (native <progress>), next to a
 * step-wise status. A manual "device is back" after a failed or unknown outcome is logged as
 * "manual_override" and reported as unconfirmed, never as a confirmed restore.
 *
 * The reboot is watched from the moment the restore request is sent (useRestoreRebootWatch in the
 * wizard, REC-06): an offline (and return) seen before this step mounted is taken over on mount.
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
import type { RebootObservation } from "../../hooks/useRestoreRebootWatch";

const TIMEOUT_SECONDS = 240;

/** Seconds as m:ss, e.g. 83 -> "1:23". */
function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** How the restore ended for the wizard: confirmed by the checks, or let through by the user. */
export type RestoreOutcome = "confirmed" | "unconfirmed";
type StageState = "done" | "current" | "pending" | "open";

type Phase =
  | "waiting_offline"
  | "waiting_online"
  | "verifying"
  | "not_yet"
  | "succeeded"
  | "failed"
  | "outcome_unknown";

interface RestoreVerificationProps {
  readonly stepNumber: number;
  readonly deviceId: string;
  readonly restoreType: "backup" | "clean";
  readonly onVerified: (outcome: RestoreOutcome) => void;
  readonly onPrevious: () => void;
  /** What the wizard saw of the reboot since the restore request was sent (REC-06). */
  readonly rebootObservation?: RebootObservation;
}

export default function RestoreVerification({
  stepNumber,
  deviceId,
  restoreType,
  onVerified,
  onPrevious,
  rebootObservation,
}: Readonly<RestoreVerificationProps>) {
  const { t } = useTranslation();
  const { subscribe } = useDeviceEventContext();
  const [phase, setPhase] = useState<Phase>("waiting_offline");
  const [elapsed, setElapsed] = useState(0);
  const rebootSeenRef = useRef(false);
  const [rebootSeen, setRebootSeen] = useState(false);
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

  useEffect(
    () =>
      subscribe("connection", deviceId, (data) => {
        if (isOfflineConnection(data.connection_state)) {
          if (!rebootSeenRef.current) {
            rebootSeenRef.current = true;
            setRebootSeen(true);
            record("waiting_online");
          }
        } else if (data.connection_state === "connected" && rebootSeenRef.current) {
          void verify();
        }
      }),
    [deviceId, subscribe, record, verify]
  );

  // Take over a reboot seen before this step mounted; only once per mount (StrictMode-safe).
  const initialObservationRef = useRef(rebootObservation);
  const takenOverRef = useRef(false);
  useEffect(() => {
    const seen = initialObservationRef.current;
    if (takenOverRef.current || !seen?.offlineSeen) return;
    takenOverRef.current = true;
    if (!rebootSeenRef.current) {
      rebootSeenRef.current = true;
      setRebootSeen(true);
      record("waiting_online");
    }
    if (seen.backOnline) void verify();
  }, [record, verify]);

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

  const done = phase === "succeeded" || phase === "failed" || phase === "outcome_unknown";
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
  const failedOrUnknown = phase === "failed" || phase === "outcome_unknown";
  const handleManualOverride = () => {
    auditRef.current.log("restore_operation", "manual_override");
    onVerified("unconfirmed");
  };

  // Step-wise status: restart seen -> connected again -> checked
  const stages: { key: string; label: string; state: StageState }[] = [
    {
      key: "reboot",
      label: t("restore.verification.stage.reboot", "Speaker restarts"),
      state: (() => {
        if (rebootSeen || phase === "succeeded") return "done";
        return waiting || phase === "verifying" ? "current" : "open";
      })(),
    },
    {
      key: "online",
      label: t("restore.verification.stage.online", "Speaker is connected again"),
      state: (() => {
        if (phase === "succeeded" || (rebootSeen && phase === "verifying")) return "done";
        if (phase === "waiting_online") return "current";
        return failedOrUnknown ? "open" : "pending";
      })(),
    },
    {
      key: "verify",
      label: t("restore.verification.stage.verify", "Restore is checked"),
      state: (() => {
        if (phase === "succeeded") return "done";
        if (phase === "verifying") return "current";
        return failedOrUnknown ? "open" : "pending";
      })(),
    },
  ];
  const stateText: Record<StageState, string> = {
    done: t("restore.verification.stage_state.done", "done"),
    current: t("restore.verification.stage_state.current", "in progress"),
    pending: t("restore.verification.stage_state.pending", "pending"),
    open: t("restore.verification.stage_state.open", "not confirmed"),
  };

  let toneClass = "";
  if (phase === "succeeded") toneClass = " wz-status--success";
  else if (done) toneClass = " wz-status--warning";

  return (
    <WizardStep
      stepNumber={stepNumber}
      title={t("restore.verification.title")}
      description={t("restore.verification.description")}
      onPrevious={onPrevious}
      onNext={phase === "succeeded" ? () => onVerified("confirmed") : undefined}
      isNextDisabled={phase !== "succeeded"}
      isLoading={phase === "verifying"}
      nextLabel={t("restore.verification.continue")}
    >
      <div
        className={`restore-verification__state wz-status${toneClass}`}
        role={done ? "alert" : "status"}
        aria-live="polite"
        data-phase={phase}
      >
        {!done && <span className="wz-spinner" aria-hidden="true" />}
        {phase === "succeeded" && (
          <span className="wz-icon" aria-hidden="true">
            {Icon.CircleCheck()}
          </span>
        )}
        {(phase === "failed" || phase === "outcome_unknown") && (
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert()}
          </span>
        )}
        <div className="wz-status-body">
          <p>{message[phase]}</p>
          <div className="wz-status-actions">
            {(waiting || failedOrUnknown) && (
              <button
                className={`btn ${failedOrUnknown ? "btn-primary" : "btn-secondary"}`}
                onClick={() => void verify()}
              >
                {Icon.Search(16)} {t("restore.verification.checkNow")}
              </button>
            )}
            {failedOrUnknown && (
              <button className="btn btn-secondary" onClick={handleManualOverride}>
                {t("restore.verification.manual_confirm")}
              </button>
            )}
          </div>
          {failedOrUnknown && (
            <p className="ui-small">
              {t(
                "restore.verification.manual_hint",
                "Only if you checked the speaker yourself: the wizard then finishes with the outcome unknown."
              )}
            </p>
          )}
        </div>
      </div>
      {/* outside the live region: the clock changes every second */}
      {waiting && (
        <div className="restore-verification__clock">
          <p className="ui-small">
            {t("restore.verification.duration", "This takes up to 4 minutes.")}
          </p>
          <progress
            className="restore-verification__progress"
            max={TIMEOUT_SECONDS}
            value={Math.min(elapsed, TIMEOUT_SECONDS)}
            aria-labelledby="restore-verification-waited"
          />
          <p id="restore-verification-waited" className="ui-small">
            {t("restore.verification.waited", "Waited {{elapsed}} of at most {{max}} minutes", {
              elapsed: formatClock(elapsed),
              max: formatClock(TIMEOUT_SECONDS),
            })}
          </p>
        </div>
      )}
      <ol
        className="restore-verification__stages"
        aria-label={t("restore.verification.stages_label", "Verification stages")}
      >
        {stages.map((stage) => (
          <li key={stage.key} className="restore-verification__stage" data-state={stage.state}>
            <span className="restore-verification__stage-mark" aria-hidden="true" />
            <span>{stage.label}</span>
            <span className="visually-hidden">: {stateText[stage.state]}</span>
          </li>
        ))}
      </ol>
    </WizardStep>
  );
}
