/**
 * Step 9: Completion (tracker step 8, "Fertig")
 * Props, hooks, handlers and t() keys unchanged. Library components: ResultCard (hero), NumberedSteps, CopyableCode (via
 * CopyableCommand), Alert and ExternalLink. The Done button sits in the action bar of the step frame.
 */
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import CopyableCommand from "./CopyableCommand";
import { Icon } from "./Icon";
import { Alert, ExternalLink, NumberedSteps, ResultCard } from "../../ui";
import "./wizard-base.css";
import "./Step9Completion.css";

interface Step9Props {
  deviceName: string;
  backupPath: string | null;
  /** NTP server applied in the (optional, skippable) NTP step — null if skipped. */
  ntpServer: string | null;
  onFinish: () => void;
}

export default function Step9Completion({
  deviceName,
  backupPath,
  ntpServer,
  onFinish,
}: Step9Props) {
  const navigate = useNavigate();
  const { t } = useTranslation();

  const handleGoHome = () => {
    onFinish();
    navigate("/");
  };

  const summaryItems = [
    t("setup.wizard.step9.summaryItem1"),
    t("setup.wizard.step9.summaryItem2"),
    t("setup.wizard.step9.summaryItem3"),
    t("setup.wizard.step9.summaryItem4"),
    t("setup.wizard.step9.summaryItem5"),
    t("setup.wizard.step9.summaryItem6"),
  ];
  if (ntpServer) {
    summaryItems.push(t("setup.wizard.step9.summaryItem7", { server: ntpServer }));
  }

  return (
    <WizardStep
      stepNumber={8}
      title={t("setup.wizard.step9.title")}
      description={t("setup.wizard.step9.description")}
      onNext={handleGoHome}
      nextLabel={t("setup.wizard.step9.btnDone")}
      hideNextIcon
    >
      <div className="completion wizard-stack">
        <ResultCard
          hero
          className="completion-hero"
          tone="success"
          title={t("setup.wizard.step9.heroTitle")}
          message={t("setup.wizard.step9.heroMessage", { device: deviceName })}
        >
          <div className="completion-summary">
            <h4 className="ui-label summary-title">{t("setup.wizard.step9.summaryTitle")}</h4>
            <ul className="summary-list">
              {summaryItems.map((item) => (
                <li key={item} className="summary-item">
                  <span className="summary-icon" aria-hidden="true">
                    {Icon.Check(18)}
                  </span>
                  <span className="summary-text">{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </ResultCard>

        {/* Backup info */}
        {backupPath ? (
          <section className="completion-backup-info completion-backup-info--ok wizard-section">
            <h3 className="ui-h3 wizard-section-title">{t("setup.wizard.step9.backupTitle")}</h3>
            <CopyableCommand
              compact
              command={backupPath}
              label={t("setup.wizard.step9.backupTitle")}
            />
            <p className="backup-info-note ui-small">{t("setup.wizard.step9.backupNote")}</p>
          </section>
        ) : (
          <Alert
            variant="warning"
            className="completion-backup-info completion-backup-info--missing"
            title={t("setup.wizard.step9.noBackupTitle")}
          >
            {t("setup.wizard.step9.noBackupWarning")}
          </Alert>
        )}

        {/* Next steps */}
        <section className="completion-next-steps wizard-section">
          <h3 className="ui-h3 wizard-section-title">{t("setup.wizard.step9.nextTitle")}</h3>
          <NumberedSteps
            className="next-steps-list"
            aria-label={t("setup.wizard.step9.nextTitle")}
            steps={[
              {
                id: "1",
                title: t("setup.wizard.step9.nextStep1Title"),
                description: t("setup.wizard.step9.nextStep1Desc"),
              },
              {
                id: "2",
                title: t("setup.wizard.step9.nextStep2Title"),
                description: t("setup.wizard.step9.nextStep2Desc"),
              },
              {
                id: "3",
                title: t("setup.wizard.step9.nextStep3Title"),
                description: t("setup.wizard.step9.nextStep3Desc"),
              },
            ]}
          />
        </section>

        {/* Support link */}
        <p className="completion-support">
          {t("setup.wizard.step9.supportText")}{" "}
          <ExternalLink
            inline
            className="completion-support-link"
            externalLabel={t("setup.opensInNewTab", "opens in a new tab")}
            href="https://github.com/opencloudtouch/opencloudtouch/issues"
          >
            {t("setup.wizard.step9.supportLink")}
          </ExternalLink>
        </p>
      </div>
    </WizardStep>
  );
}
