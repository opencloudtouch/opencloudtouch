/**
 * Step 9: Completion (tracker step 8, "Fertig")
 * The Done button stays inside the content (WizardStep gets no onNext/onPrevious, so its action bar is empty and hidden by CSS).
 * WIZ-05: the summary lists only the steps the wizard recorded as done (`outcomes`); a skipped or failed
 * backup is never listed as created.
 * WIZ-04: Done awaits `onFinish` (it saves the setup status and navigates on success). While it runs the
 * button keeps focus (aria-disabled); a failure is shown as an alert and the button turns into "Retry".
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import { Icon } from "./Icon";
import WizardLiveStatus from "./WizardLiveStatus";
import { SETUP_STEP, type SetupOutcomes } from "./setupOutcome";
import { userErrorMessage } from "../../utils/errorMessages";
import "./wizard-base.css";
import "./Step9Completion.css";

interface Step9Props {
  deviceName: string;
  backupPath: string | null;
  /** NTP server applied in the (optional, skippable) NTP step — null if skipped. */
  ntpServer: string | null;
  /** What each setup step actually did; only "done" steps are listed in the summary. */
  outcomes: SetupOutcomes;
  /** Saves the completed setup and leaves the wizard; rejects when saving failed. */
  onFinish: () => Promise<void>;
}

export default function Step9Completion({
  deviceName,
  backupPath,
  ntpServer,
  outcomes,
  onFinish,
}: Readonly<Step9Props>) {
  const { t } = useTranslation();
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState("");

  const handleGoHome = async () => {
    if (finishing) return;
    setFinishing(true);
    setFinishError("");
    try {
      await onFinish();
    } catch (err) {
      setFinishError(userErrorMessage(err));
    } finally {
      setFinishing(false);
    }
  };

  const isDone = (step: number) => outcomes[step] === "done";
  const summaryItems: string[] = [];
  if (isDone(SETUP_STEP.usb)) summaryItems.push(t("setup.wizard.step9.summaryItem1"));
  if (isDone(SETUP_STEP.ssh)) summaryItems.push(t("setup.wizard.step9.summaryItem2"));
  if (isDone(SETUP_STEP.backup) && backupPath)
    summaryItems.push(t("setup.wizard.step9.summaryItem3"));
  if (isDone(SETUP_STEP.config)) summaryItems.push(t("setup.wizard.step9.summaryItem4"));
  if (isDone(SETUP_STEP.hosts)) summaryItems.push(t("setup.wizard.step9.summaryItem5"));
  if (isDone(SETUP_STEP.ntp) && ntpServer) {
    summaryItems.push(t("setup.wizard.step9.summaryItem7", { server: ntpServer }));
  }
  if (isDone(SETUP_STEP.verify)) summaryItems.push(t("setup.wizard.step9.summaryItem6"));

  return (
    <WizardStep
      stepNumber={8}
      title={t("setup.wizard.step9.title")}
      description={t("setup.wizard.step9.description")}
    >
      <div className="completion">
        <div className="completion-hero">
          <div className="completion-icon" aria-hidden="true">
            {Icon.PartyPopper(36)}
          </div>
          <h2 className="completion-title">{t("setup.wizard.step9.heroTitle")}</h2>
          <p className="completion-message">
            {t("setup.wizard.step9.heroMessage", { device: deviceName })}
          </p>
        </div>

        {/* Summary: only what the wizard recorded as done */}
        {summaryItems.length > 0 && (
          <div className="completion-summary">
            <h3 className="summary-title">{t("setup.wizard.step9.summaryTitle")}</h3>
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
        )}

        {/* Backup Info */}
        <div
          className={`completion-backup-info ${backupPath ? "completion-backup-info--ok" : "completion-backup-info--missing"}`}
        >
          <div className="backup-info-icon" aria-hidden="true">
            {backupPath ? Icon.HardDrive(24) : Icon.Alert(24)}
          </div>
          <div className="backup-info-content">
            {backupPath ? (
              <>
                <strong>{t("setup.wizard.step9.backupTitle")}</strong>
                <code
                  className="backup-info-path"
                  tabIndex={0} // NOSONAR(S6845): keyboard-focusable so scrollable content can be scrolled
                >
                  {backupPath}
                </code>
                <p className="backup-info-note">{t("setup.wizard.step9.backupNote")}</p>
              </>
            ) : (
              <>
                <strong>{t("setup.wizard.step9.noBackupTitle")}</strong>
                <p className="backup-info-warning">{t("setup.wizard.step9.noBackupWarning")}</p>
              </>
            )}
          </div>
        </div>

        {/* Next Steps */}
        <div className="completion-next-steps">
          <h3 className="next-steps-title">{t("setup.wizard.step9.nextTitle")}</h3>
          <div className="next-steps-list">
            <div className="next-step-item">
              <div className="next-step-number">1</div>
              <div className="next-step-content">
                <strong>{t("setup.wizard.step9.nextStep1Title")}</strong>
                <p>{t("setup.wizard.step9.nextStep1Desc")}</p>
              </div>
            </div>
            <div className="next-step-item">
              <div className="next-step-number">2</div>
              <div className="next-step-content">
                <strong>{t("setup.wizard.step9.nextStep2Title")}</strong>
                <p>{t("setup.wizard.step9.nextStep2Desc")}</p>
              </div>
            </div>
            <div className="next-step-item">
              <div className="next-step-number">3</div>
              <div className="next-step-content">
                <strong>{t("setup.wizard.step9.nextStep3Title")}</strong>
                <p>{t("setup.wizard.step9.nextStep3Desc")}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Actions */}
        <WizardLiveStatus message={finishing ? t("setup.wizard.step9.finishing") : ""} />
        {finishError && (
          <div className="completion-error wz-status wz-status--error">
            <span className="wz-icon" aria-hidden="true">
              {Icon.CircleX()}
            </span>
            <div role="alert">
              <strong>{t("setup.wizard.step9.finishErrorTitle")}</strong>
              <p>{finishError}</p>
            </div>
          </div>
        )}
        <div className="completion-actions">
          <button
            className="btn btn-primary wizard-btn-next completion-btn-done"
            onClick={() => void handleGoHome()}
            aria-disabled={finishing || undefined}
            aria-busy={finishing || undefined}
          >
            {finishing && <span className="spinner-small" />}
            {finishError ? t("common.retry") : t("setup.wizard.step9.btnDone")}
          </button>
        </div>

        {/* Support Link */}
        <div className="completion-support">
          <p>
            {t("setup.wizard.step9.supportText")}{" "}
            <a
              href="https://github.com/opencloudtouch/opencloudtouch/issues"
              target="_blank"
              rel="noopener noreferrer"
              className="completion-support-link"
            >
              {t("setup.wizard.step9.supportLink")}
            </a>
          </p>
        </div>
      </div>
    </WizardStep>
  );
}
