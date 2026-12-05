/**
 * RestoreChoice - Clean Restore or Restore from Backup
 * Shows the outcome of the device's last restore (wizard audit log, Milestone 4 task 17).
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import WizardStep from "./WizardStep";
import { Icon } from "./Icon";
import { getRestoreRun, type RestoreRunEntry } from "../../api/restore";

const OUTCOMES = ["succeeded", "failed", "outcome_unknown"] as const;
type LastRun = { result: (typeof OUTCOMES)[number] | "interrupted"; time: string };

/** The outcome of the newest run: its last outcome entry, or "interrupted" if it has none. */
function lastRun(entries: RestoreRunEntry[]): LastRun | null {
  const start = entries.map((e) => e.event).lastIndexOf("started");
  const run = start >= 0 ? entries.slice(start) : entries;
  if (run.length === 0) return null;
  const outcome = [...run].reverse().find((e) => (OUTCOMES as readonly string[]).includes(e.event));
  const last = outcome ?? run[run.length - 1];
  if (!last) return null;
  return {
    result: outcome ? (outcome.event as LastRun["result"]) : "interrupted",
    time: new Date(last.timestamp).toLocaleString(),
  };
}

interface RestoreChoiceProps {
  stepNumber: number;
  /** When set, the outcome of the device's last restore is shown (read from the audit log). */
  deviceId?: string;
  onCleanRestore: () => void;
  onBackupRestore: () => void;
  onPrevious: () => void;
}

export default function RestoreChoice({
  stepNumber,
  deviceId,
  onCleanRestore,
  onBackupRestore,
  onPrevious,
}: Readonly<RestoreChoiceProps>) {
  const { t } = useTranslation();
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
      stepNumber={stepNumber}
      title={t("restore.restore_choice.title", "Choose Restore Type")}
      description={t(
        "restore.restore_choice.description",
        "Select how you want to restore the device."
      )}
      onPrevious={onPrevious}
    >
      {last && (
        <p className="ui-small restore-choice__last" data-result={last.result}>
          {t("restore.lastRun", {
            result: t(`restore.lastRunResult.${last.result}`),
            time: last.time,
          })}
        </p>
      )}
      <div className="wizard-choice__cards">
        <motion.button
          className="wizard-choice__card"
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          onClick={onCleanRestore}
        >
          <span className="wizard-choice__icon">{Icon.Sparkles()}</span>
          <h3>{t("restore.restore_choice.clean_title", "Clean Restore")}</h3>
          <p>
            {t(
              "restore.restore_choice.clean_desc",
              "Remove all OCT modifications. No backup needed."
            )}
          </p>
        </motion.button>

        <motion.button
          className="wizard-choice__card"
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          onClick={onBackupRestore}
        >
          <span className="wizard-choice__icon">{Icon.ArchiveRestore()}</span>
          <h3>{t("restore.restore_choice.backup_title", "Restore from Backup")}</h3>
          <p>
            {t(
              "restore.restore_choice.backup_desc",
              "Restore original config files from USB backup."
            )}
          </p>
        </motion.button>
      </div>
      <p className="ui-small">
        <a href="/recovery/emergency">{t("emergency.linkHint")}</a>
      </p>
    </WizardStep>
  );
}
