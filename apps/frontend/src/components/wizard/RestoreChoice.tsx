/**
 * RestoreChoice - Clean Restore or Restore from Backup
 * Shows the outcome of the device's last restore (wizard audit log, Milestone 4 task 17).
 */
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import RadioRows from "./RadioRows";
import { getRestoreRun, type RestoreRunEntry } from "../../api/restore";
import { useWizardState } from "../../hooks/useWizardState";
import { currentRun } from "../../utils/restoreRun";

const OUTCOMES = ["succeeded", "failed", "outcome_unknown"] as const;
type LastRun = { result: (typeof OUTCOMES)[number] | "interrupted"; timestamp: string };

/** The outcome of the newest run: its last outcome entry, or "interrupted" if it has none. */
function lastRun(entries: RestoreRunEntry[]): LastRun | null {
  const run = currentRun(entries);
  const outcome = [...run].reverse().find((e) => (OUTCOMES as readonly string[]).includes(e.event));
  const last = outcome ?? run.at(-1);
  if (!last) return null;
  return {
    result: outcome ? (outcome.event as LastRun["result"]) : "interrupted",
    timestamp: last.timestamp,
  };
}

interface RestoreChoiceProps {
  /** When set, the outcome of the device's last restore is shown (read from the audit log). */
  deviceId?: string;
  /** Asks for confirmation; the backup choice goes on to the backups first. */
  onCleanRestore: () => void;
  onBackupRestore: () => void;
  onPrevious: () => void;
}

export default function RestoreChoice({
  deviceId,
  onCleanRestore,
  onBackupRestore,
  onPrevious,
}: Readonly<RestoreChoiceProps>) {
  const { t, i18n } = useTranslation();
  const [choice, setChoice] = useState<"clean" | "backup">("clean");
  const [last, setLast] = useState<LastRun | null>(null);
  // The run that was there before this restore: RestoreExecution must not take its result for its own
  const [, setEarlierRun] = useWizardState<string | null>("restoreLog:earlier", null);

  useEffect(() => {
    if (!deviceId) return;
    let cancelled = false;
    getRestoreRun(deviceId)
      .then((entries) => {
        if (cancelled) return;
        setLast(lastRun(entries));
        setEarlierRun(currentRun(entries)[0]?.timestamp ?? null);
      })
      .catch(() => undefined); // only a hint: no run shown when the log cannot be read
    return () => {
      cancelled = true;
    };
  }, [deviceId, setEarlierRun]);

  return (
    <WizardStep
      title={t("restore.restore_choice.title")}
      description={t("restore.restore_choice.description")}
      onPrevious={onPrevious}
      onNext={choice === "clean" ? onCleanRestore : onBackupRestore}
      nextLabel={choice === "clean" ? t("restore.confirm.action") : undefined}
    >
      {last && (
        <p className="ui-small restore-choice__last" data-result={last.result}>
          {t("restore.lastRun", {
            result: t(`restore.lastRunResult.${last.result}`),
            time: new Date(last.timestamp).toLocaleString(i18n.language, {
              dateStyle: "short",
              timeStyle: "short",
            }),
          })}
        </p>
      )}
      <RadioRows
        label={t("restore.restore_choice.title")}
        value={choice}
        onChange={(id) => setChoice(id === "backup" ? "backup" : "clean")}
        rows={[
          {
            id: "clean",
            title: t("restore.restore_choice.clean_title"),
            sub: t("restore.restore_choice.clean_desc"),
          },
          {
            id: "backup",
            title: t("restore.restore_choice.backup_title"),
            sub: t("restore.restore_choice.backup_desc"),
          },
        ]}
      />
      <Link className="ui-link" to="/recovery/emergency">
        {t("emergency.linkHint")}
      </Link>
    </WizardStep>
  );
}
