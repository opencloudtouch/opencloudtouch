/**
 * WizardChoice: the two action cards (setup or restore) as library ChoiceCards.
 * The page title ("What would you like to do?") is the visible h1 of the page and is rendered by SetupWizard.
 */
import { useTranslation } from "react-i18next";
import { ChoiceCard, ChoiceGrid } from "../../ui";
import { Icon } from "./Icon";
import "./wizard-base.css";

interface WizardChoiceProps {
  readonly onSelectSetup: () => void;
  readonly onSelectRestore: () => void;
}

export default function WizardChoice({ onSelectSetup, onSelectRestore }: WizardChoiceProps) {
  const { t } = useTranslation();

  return (
    <ChoiceGrid className="wizard-choice">
      <ChoiceCard
        className="wizard-choice__card wizard-choice__card--setup"
        icon={Icon.Settings(26)}
        name={t("restore.choice.setup_title", "Setup Wizard")}
        description={t("restore.choice.setup_desc", "Configure device for OpenCloudTouch")}
        onClick={onSelectSetup}
      />
      <ChoiceCard
        className="wizard-choice__card wizard-choice__card--restore"
        icon={Icon.Rotate(26)}
        name={t("restore.choice.restore_title", "Restore Wizard")}
        description={t(
          "restore.choice.restore_desc",
          "Undo all OCT changes and restore factory state"
        )}
        onClick={onSelectRestore}
      />
    </ChoiceGrid>
  );
}
