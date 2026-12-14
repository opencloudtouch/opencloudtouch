/**
 * RestoreCompletion - Summary of restored items.
 * The page claims a successful restore only when the verification confirmed it; after a manual
 * override it states that the outcome is unknown.
 */
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import "./RestoreSteps.css";
import { translateStepMessage } from "../../utils/restoreMessages";
import type { RestoreStepResponse } from "../../api/restore";
import { Icon } from "./Icon";
import type { RestoreOutcome } from "./RestoreVerification";

interface RestoreCompletionProps {
  stepNumber: number;
  restoreType: "backup" | "clean";
  steps: RestoreStepResponse[];
  /** "confirmed" by the verification (default) or "unconfirmed" after a manual override. */
  outcome?: RestoreOutcome;
  onFinish: () => void;
}

export default function RestoreCompletion({
  stepNumber,
  restoreType,
  steps,
  outcome = "confirmed",
  onFinish,
}: Readonly<RestoreCompletionProps>) {
  const { t } = useTranslation();
  const confirmed = outcome === "confirmed";

  const succeeded = steps.filter((s) => s.status === "completed");
  const skipped = steps.filter((s) => s.status === "skipped");
  const failed = steps.filter((s) => s.status === "failed");

  return (
    <WizardStep
      stepNumber={stepNumber}
      title={
        confirmed
          ? t("restore.completion.title", "Restore Complete")
          : t("restore.completion.unconfirmed_title", "Restore finished, outcome unknown")
      }
      description={
        confirmed
          ? t("restore.completion.description", "Device has been restored successfully.")
          : t("restore.completion.unconfirmed_description", "The restore was not confirmed.")
      }
      onNext={onFinish}
      nextLabel={t("restore.completion.done", "Done")}
    >
      <div className="restore-completion">
        <h3>
          {restoreType === "clean"
            ? t("restore.completion.clean_summary", "Clean Restore Summary")
            : t("restore.completion.backup_summary", "Backup Restore Summary")}
        </h3>

        {succeeded.length > 0 && (
          <div className="restore-completion__section restore-completion__section--restored">
            <h4>
              <span className="wz-icon" aria-hidden="true">
                {Icon.CircleCheck(20)}
              </span>
              {t("restore.completion.restored", "Restored")}
            </h4>
            <ul>
              {succeeded.map((s) => (
                <li key={s.name}>
                  <span className="wz-icon" aria-hidden="true">
                    {Icon.Check(18)}
                  </span>
                  <span>{translateStepMessage(t, s)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {skipped.length > 0 && (
          <div className="restore-completion__section restore-completion__section--skipped">
            <h4>
              <span className="wz-icon" aria-hidden="true">
                {Icon.SkipForward(20)}
              </span>
              {t("restore.completion.skipped", "Skipped")}
            </h4>
            <ul>
              {skipped.map((s) => (
                <li key={s.name}>
                  <span className="wz-icon" aria-hidden="true">
                    {Icon.Minus(18)}
                  </span>
                  <span>{translateStepMessage(t, s)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {failed.length > 0 && (
          <div className="restore-completion__section restore-completion__section--failed">
            <h4>
              <span className="wz-icon" aria-hidden="true">
                {Icon.CircleX(20)}
              </span>
              {t("restore.completion.failed", "Failed")}
            </h4>
            <ul>
              {failed.map((s) => (
                <li key={s.name}>
                  <span className="wz-icon" aria-hidden="true">
                    {Icon.X(18)}
                  </span>
                  <span>
                    {/* translated message only: the raw error text of the device is not shown */}
                    {translateStepMessage(t, s)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {confirmed ? (
          <p className="restore-completion__note wz-status">
            <span className="wz-icon" aria-hidden="true">
              {Icon.Info(20)}
            </span>
            <span>
              {t(
                "restore.completion.note",
                "The device is now in its original state. You can safely disconnect it."
              )}
            </span>
          </p>
        ) : (
          <p className="restore-completion__note wz-status wz-status--warning">
            <span className="wz-icon" aria-hidden="true">
              {Icon.Alert(20)}
            </span>
            <span>
              {t(
                "restore.completion.unconfirmed_note",
                "Check that the speaker works normally again. If it does not, start the restore again or use the emergency recovery."
              )}{" "}
              <a href="/recovery/emergency">{t("emergency.linkHint")}</a>
            </span>
          </p>
        )}
      </div>
    </WizardStep>
  );
}
