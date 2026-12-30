/**
 * Last step on one screen: a summary of only what really happened, plus what OCT does not replace.
 * A row never claims more than was observed. Its single button reports the wizard done.
 */
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import StepNotice from "./StepNotice";
import { Icon } from "./Icon";
import { useWizardState } from "../../hooks/useWizardState";
import type { BackupResponse, FinalizeResponse } from "../../api/wizard";
import "./wizard-base.css";
import "./Step9Completion.css";

interface Step9Props {
  deviceName: string;
  backupPath: string | null;
  /** NTP server applied in the (optional, skippable) NTP step — null if skipped. */
  ntpServer: string | null;
  /** Saves that the speaker is set up and leaves the wizard; rejects when it could not be saved. */
  onFinish: () => Promise<void>;
  /** Leaves the wizard without saving. */
  onLeave: () => void;
}

/** What came of the SSH decision, not what was chosen (written by the wizard page) */
type SshResult = "permanent" | "temporary" | "failed" | "unknown";
const SSH_ROWS: Record<SshResult, { state: RowState; key: string }> = {
  permanent: { state: "done", key: "setup.wizard.step9.rowSshPermanent" },
  temporary: { state: "temporary", key: "setup.wizard.step9.rowSshTemporary" },
  failed: { state: "notSet", key: "setup.wizard.step9.rowSshFailed" },
  unknown: { state: "unknown", key: "setup.wizard.step9.rowSshUnknown" },
};

type RowState = "done" | "skipped" | "temporary" | "notSet" | "unknown";

const ROW_ICON = {
  done: "Check",
  skipped: "X",
  temporary: "Clock",
  notSet: "Alert",
  unknown: "CircleHelp",
} as const;

function SummaryRow({ state, children }: Readonly<{ state: RowState; children: ReactNode }>) {
  const { t } = useTranslation();
  return (
    <li className={`wz-sum wz-sum--${state}`}>
      <span className="wz-sum-icon" aria-hidden="true">
        {Icon[ROW_ICON[state]](20)}
      </span>
      <span className="wz-sum-text">
        <strong>
          {t(`setup.wizard.step9.state${state.charAt(0).toUpperCase()}${state.slice(1)}`)}
        </strong>
        {" · "}
        {children}
      </span>
    </li>
  );
}

export default function Step9Completion({
  deviceName,
  backupPath,
  ntpServer,
  onFinish,
  onLeave,
}: Readonly<Step9Props>) {
  const { t } = useTranslation();

  // Results of the earlier steps, kept in the wizard memory
  const [ssh] = useWizardState<SshResult | null>("power:sshResult", null);
  const [backup] = useWizardState<BackupResponse | null>("backup:data", null);
  const [finalize] = useWizardState<FinalizeResponse | null>("verify:finalize", null);

  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  // The retry button goes away with its error box: the focus waits on the result area meanwhile
  const resultRef = useRef<HTMLDivElement>(null);
  const retryFinish = () => {
    resultRef.current?.focus();
    void finish();
  };

  const finish = async () => {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await onFinish(); // stays busy until the page is left
    } catch (error) {
      console.error("Failed to mark setup as complete:", error);
      setFailed(true);
      setSaving(false);
    }
  };

  return (
    <WizardStep
      title={t("setup.wizard.step9.doneTitle", { device: deviceName })}
      onNext={() => void finish()}
      nextBusyLabel={saving ? t("setup.saving") : undefined}
      nextLabel={t("setup.wizard.step9.btnDone")}
    >
      <ul className="wz-sum-list">
        {ssh && <SummaryRow state={SSH_ROWS[ssh].state}>{t(SSH_ROWS[ssh].key)}</SummaryRow>}
        <SummaryRow state={backup?.success ? "done" : "skipped"}>
          {backup?.success
            ? t("setup.wizard.step9.rowBackup")
            : t("setup.wizard.step9.rowBackupNone")}
          {backup?.success && backupPath && (
            <>
              {" "}
              <code
                className="wz-mono"
                tabIndex={0} // NOSONAR(S6845): keyboard-focusable so scrollable content can be scrolled
              >
                {backupPath}
              </code>
            </>
          )}
        </SummaryRow>
        <SummaryRow state={ntpServer ? "done" : "skipped"}>
          {ntpServer
            ? t("setup.wizard.step9.rowNtp", { server: ntpServer })
            : t("setup.wizard.step9.rowNtpNone")}
        </SummaryRow>
        {finalize?.sources_created && (
          <SummaryRow state="done">{t("setup.wizard.step9.rowSources")}</SummaryRow>
        )}
        {finalize?.language_changed && (
          <SummaryRow state="done">{t("setup.wizard.step9.rowLanguage")}</SummaryRow>
        )}
        {!finalize?.language_changed && finalize?.language_error && (
          <SummaryRow state="notSet">{t("setup.wizard.step9.rowLanguageNone")}</SummaryRow>
        )}
      </ul>
      <div className="wz-status">
        <span className="wz-icon" aria-hidden="true">
          {Icon.Globe(22)}
        </span>
        <div className="wz-status-body">
          <strong className="wz-status-title">
            {t("setup.wizard.step9.notReplacedNoticeTitle")}
          </strong>
          <p className="wz-status-text">{t("setup.wizard.step9.notReplacedNotice")}</p>
        </div>
      </div>
      <div className="wz-repeat">
        <h3 className="wz-sum-heading">{t("setup.wizard.step9.routerTitle")}</h3>
        <p className="wz-repeat-cost">{t("setup.wizard.step9.routerBody")}</p>
      </div>
      <div ref={resultRef} tabIndex={-1} className="wz-finish-result">
        {failed && (
          <StepNotice
            tone="error"
            title={t("setup.wizard.step9.saveFailed")}
            text={t("setup.wizard.step9.saveFailedHint")}
          >
            <button className="btn btn-outline" onClick={retryFinish}>
              {t("common.retry")}
            </button>
            <button className="btn btn-secondary" onClick={onLeave}>
              {t("setup.wizard.step9.btnLeave")}
            </button>
          </StepNotice>
        )}
      </div>
    </WizardStep>
  );
}
