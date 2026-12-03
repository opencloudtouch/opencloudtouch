/**
 * RestoreCompletion - Summary of restored items
 * Props, filters, handlers and t() keys unchanged. Library components: ResultCard (summary head), StatusList (one list per
 * outcome with symbol and state word) and Alert.
 */
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import "./RestoreSteps.css";
import { STEP_LABELS } from "./restoreStepLabels";
import { translateStepLabel, translateStepMessage } from "../../utils/restoreMessages";
import type { RestoreStepResponse } from "../../api/restore";
import { Alert, ResultCard, StatusList, type StatusItemState } from "../../ui";

interface RestoreCompletionProps {
  stepNumber: number;
  restoreType: "backup" | "clean";
  steps: RestoreStepResponse[];
  onFinish: () => void;
}

export default function RestoreCompletion({
  stepNumber,
  restoreType,
  steps,
  onFinish,
}: Readonly<RestoreCompletionProps>) {
  const { t } = useTranslation();

  const succeeded = steps.filter((s) => s.status === "completed");
  const skipped = steps.filter((s) => s.status === "skipped");
  const failed = steps.filter((s) => s.status === "failed");

  const stateLabels: Record<StatusItemState, string> = {
    pending: t("restore.status.pending", { defaultValue: "Pending" }),
    running: t("restore.status.in_progress", { defaultValue: "In progress" }),
    done: t("restore.status.completed", { defaultValue: "Completed" }),
    skipped: t("restore.status.skipped", { defaultValue: "Skipped" }),
    failed: t("restore.status.failed", { defaultValue: "Failed" }),
  };
  const toItems = (list: RestoreStepResponse[], status: StatusItemState) =>
    list.map((s) => ({
      id: s.name,
      label: translateStepLabel(t, s.name, STEP_LABELS[s.name]),
      status,
      // translated message only: the raw error text of the device is not shown
      message: translateStepMessage(t, s),
    }));

  const sections = [
    {
      key: "restored",
      title: t("restore.completion.restored", "Restored"),
      steps: succeeded,
      status: "done" as const,
    },
    {
      key: "skipped",
      title: t("restore.completion.skipped", "Skipped"),
      steps: skipped,
      status: "skipped" as const,
    },
    {
      key: "failed",
      title: t("restore.completion.failed", "Failed"),
      steps: failed,
      status: "failed" as const,
    },
  ].filter((section) => section.steps.length > 0);

  return (
    <WizardStep
      stepNumber={stepNumber}
      title={t("restore.completion.title", "Restore Complete")}
      description={t("restore.completion.description", "Device has been restored successfully.")}
      onNext={onFinish}
      nextLabel={t("restore.completion.done", "Done")}
      hideNextIcon
    >
      <div className="restore-completion wizard-stack">
        <ResultCard
          tone={failed.length > 0 ? "warning" : "success"}
          title={
            restoreType === "clean"
              ? t("restore.completion.clean_summary", "Clean Restore Summary")
              : t("restore.completion.backup_summary", "Backup Restore Summary")
          }
        />

        {sections.map((section) => (
          <section
            key={section.key}
            className={`restore-completion__section restore-completion__section--${section.key} wizard-section`}
          >
            <h4 className="ui-h3 wizard-section-title">{section.title}</h4>
            <StatusList
              aria-label={section.title}
              announce={false}
              stateLabels={stateLabels}
              items={toItems(section.steps, section.status)}
            />
          </section>
        ))}

        {failed.length === 0 && (
          <Alert variant="info" className="restore-completion__note">
            {t(
              "restore.completion.note",
              "The device is now in its original state. You can safely disconnect it."
            )}
          </Alert>
        )}
      </div>
    </WizardStep>
  );
}
