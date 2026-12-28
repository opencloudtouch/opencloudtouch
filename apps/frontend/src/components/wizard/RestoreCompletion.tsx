/** Last step of a restore: what was restored, and only as much as was really observed. */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import "./RestoreSteps.css";
import { formatBackupDate } from "../../utils/backupDate";
import { translateStepLabel, translateStepMessage } from "../../utils/restoreMessages";
import type { RestoreStepResponse } from "../../api/restore";
import { Icon } from "./Icon";

interface RestoreCompletionProps {
  restoreType: "backup" | "clean";
  /** The restart and the state of the speaker were checked; false when the user went on without a proof. */
  confirmed: boolean;
  /** Date of the restored backup as in its name */
  backupDate?: string | null;
  steps: RestoreStepResponse[];
  onFinish: () => void;
}

const GROUPS: { status: string; modifier: string; head: ReactNode; item: ReactNode }[] = [
  {
    status: "completed",
    modifier: "restored",
    head: Icon.CircleCheck(20),
    item: Icon.Check(18),
  },
  { status: "skipped", modifier: "skipped", head: Icon.SkipForward(20), item: Icon.Minus(18) },
  { status: "failed", modifier: "failed", head: Icon.CircleX(20), item: Icon.X(18) },
];

export default function RestoreCompletion({
  restoreType,
  confirmed,
  backupDate = null,
  steps,
  onFinish,
}: Readonly<RestoreCompletionProps>) {
  const { t, i18n } = useTranslation();

  let title = t("restore.completion.title");
  let note = t("restore.completion.note");
  if (!confirmed) {
    title = t("restore.verification.unknownTitle");
    note = t("restore.completion.unknownNote");
  } else if (restoreType === "backup") {
    title = t("restore.completion.backupTitle");
    note = backupDate
      ? t("restore.completion.backupNote", { when: formatBackupDate(backupDate, i18n.language) })
      : t("restore.completion.backupNoteUndated");
  }

  return (
    <WizardStep title={title} onNext={onFinish} nextLabel={t("restore.completion.done")}>
      <div className="restore-completion">
        <div
          className={`restore-completion__note wz-status wz-status--${confirmed ? "success" : "warning"}`}
        >
          <span className="wz-icon" aria-hidden="true">
            {confirmed ? Icon.CircleCheck() : Icon.Alert()}
          </span>
          <div className="wz-status-body">
            <p>{note}</p>
          </div>
        </div>

        <h3>
          {restoreType === "clean"
            ? t("restore.completion.clean_summary")
            : t("restore.completion.backup_summary")}
        </h3>
        {GROUPS.map(({ status, modifier, head, item }) => {
          const group = steps.filter((s) => s.status === status);
          if (group.length === 0) return null;
          return (
            <div
              key={status}
              className={`restore-completion__section restore-completion__section--${modifier}`}
            >
              <h4>
                <span className="wz-icon" aria-hidden="true">
                  {head}
                </span>
                {t(`restore.completion.${modifier}`)}
              </h4>
              <ul>
                {group.map((s) => (
                  <li key={s.name}>
                    <span className="wz-icon" aria-hidden="true">
                      {item}
                    </span>
                    {/* translated message only: the raw error text of the device is not shown */}
                    <span>{translateStepMessage(t, s) || translateStepLabel(t, s.name)}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </WizardStep>
  );
}
