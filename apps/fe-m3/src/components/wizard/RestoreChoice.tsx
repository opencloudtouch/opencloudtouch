/**
 * RestoreChoice - Clean Restore or Restore from Backup
 * Props, handlers and t() keys unchanged. A click on a card leads on at once (library ChoiceCard, action variant).
 */
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import { ChoiceCard, ChoiceGrid } from "../../ui";
import { Icon } from "./Icon";

interface RestoreChoiceProps {
  stepNumber: number;
  onCleanRestore: () => void;
  onBackupRestore: () => void;
  onPrevious: () => void;
}

export default function RestoreChoice({
  stepNumber,
  onCleanRestore,
  onBackupRestore,
  onPrevious,
}: Readonly<RestoreChoiceProps>) {
  const { t } = useTranslation();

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
      <ChoiceGrid>
        <ChoiceCard
          className="wizard-choice__card"
          icon={Icon.Sparkles(26)}
          name={t("restore.restore_choice.clean_title", "Clean Restore")}
          description={t(
            "restore.restore_choice.clean_desc",
            "Remove all OCT modifications. No backup needed."
          )}
          onClick={onCleanRestore}
        />
        <ChoiceCard
          className="wizard-choice__card"
          icon={Icon.ArchiveRestore(26)}
          name={t("restore.restore_choice.backup_title", "Restore from Backup")}
          description={t(
            "restore.restore_choice.backup_desc",
            "Restore original config files from USB backup."
          )}
          onClick={onBackupRestore}
        />
      </ChoiceGrid>
    </WizardStep>
  );
}
