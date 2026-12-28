/**
 * RestoreChoice - Clean Restore or Restore from Backup
 * Shows the outcome of the device's last restore (wizard audit log, Milestone 4 task 17).
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import RadioRows from "./RadioRows";
import { getRestoreRun, type RestoreRunEntry } from "../../api/restore";

const OUTCOMES = ["succeeded", "failed", "outcome_unknown"] as const;
type LastRun = { result: (typeof OUTCOMES)[number] | "interrupted"; time: string };

/** The outcome of the newest run: its last outcome entry, or "interrupted" if it has none. */
function lastRun(entries: RestoreRunEntry[]): LastRun | null {
  const start = entries.map((e) => e.event).lastIndexOf("started");
  const run = start >= 0 ? entries.slice(start) : entries;
  if (run.length === 0) return null;
  const outcome = [...run].reverse().find((e) => (OUTCOMES as readonly string[]).includes(e.event));
  const last = outcome ?? run.at(-1);
  if (!last) return null;
  return {
    result: outcome ? (outcome.event as LastRun["result"]) : "interrupted",
    time: new Date(last.timestamp).toLocaleString(),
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
  const { t } = useTranslation();
  const [choice, setChoice] = useState<"clean" | "backup">("clean");
  const [last, setLast] = useState<LastRun | null>(null);

  useEffect(() => {
    if (!deviceId) return;
    let cancelled = false;
    getRestoreRun(deviceId)
      .then((entries) => {
        if (!cancelled) setLast(lastRun(entries));
      })
      .catch(() => undefined); // only a hint: no run shown when the log cannot be read
    return () => {
      cancelled = true;
    };
  }, [deviceId]);

  return (
    <WizardStep
      title={t("restore.restore_choice.title", "Choose Restore Type")}
      description={t(
        "restore.restore_choice.description",
        "Select how you want to restore the device."
      )}
      onPrevious={onPrevious}
      onNext={choice === "clean" ? onCleanRestore : onBackupRestore}
      nextLabel={choice === "clean" ? t("restore.confirm.action") : undefined}
    >
      {last && (
        <p className="ui-small restore-choice__last" data-result={last.result}>
          {t("restore.lastRun", {
            result: t(`restore.lastRunResult.${last.result}`),
            time: last.time,
          })}
        </p>
      )}
      <RadioRows
        label={t("restore.restore_choice.title", "Choose Restore Type")}
        value={choice}
        onChange={(id) => setChoice(id === "backup" ? "backup" : "clean")}
        rows={[
          {
            id: "clean",
            title: t("restore.restore_choice.clean_title", "Clean Restore"),
            sub: t(
              "restore.restore_choice.clean_desc",
              "Remove all OCT modifications. No backup needed."
            ),
          },
          {
            id: "backup",
            title: t("restore.restore_choice.backup_title", "Restore from Backup"),
            sub: t(
              "restore.restore_choice.backup_desc",
              "Restore original config files from USB backup."
            ),
          },
        ]}
      />
      <p className="ui-small">
        <a href="/recovery/emergency">{t("emergency.linkHint")}</a>
      </p>
    </WizardStep>
  );
}
