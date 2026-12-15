/**
 * Last step in two stages: first what OCT does not replace (the user passes it with "Understood, finish"),
 * then a summary of only what really happened. A row never claims more than was observed.
 */
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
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
  onFinish: () => void;
  /** Back from the "does not replace" stage to the verification step. */
  onPrevious?: () => void;
}

type RowState = "done" | "skipped" | "temporary" | "notSet";

const ROW_ICON = { done: "Check", skipped: "X", temporary: "Clock", notSet: "Alert" } as const;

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
  onPrevious,
}: Readonly<Step9Props>) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [finished, setFinished] = useState(false);

  // Results of the earlier steps, kept in the wizard memory
  const [sshPermanent] = useWizardState<boolean | null>("power:sshDecision", null);
  const [backup] = useWizardState<BackupResponse | null>("backup:data", null);
  const [finalize] = useWizardState<FinalizeResponse | null>("verify:finalize", null);

  if (!finished) {
    return (
      <WizardStep
        key="notReplaced"
        title={t("setup.wizard.step9.notReplacedTitle")}
        onPrevious={onPrevious}
        onNext={() => {
          onFinish();
          setFinished(true);
        }}
        nextLabel={t("setup.wizard.step9.btnUnderstood")}
      >
        <div className="wz-status" role="status">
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
      </WizardStep>
    );
  }

  return (
    <WizardStep
      key="summary"
      title={t("setup.wizard.step9.doneTitle", { device: deviceName })}
      onNext={() => void navigate("/")}
      nextLabel={t("setup.wizard.step9.btnDone")}
    >
      <ul className="wz-sum-list">
        {sshPermanent !== null && (
          <SummaryRow state={sshPermanent ? "done" : "temporary"}>
            {t(
              sshPermanent
                ? "setup.wizard.step9.rowSshPermanent"
                : "setup.wizard.step9.rowSshTemporary"
            )}
          </SummaryRow>
        )}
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
        {finalize?.language_changed && (
          <SummaryRow state="done">{t("setup.wizard.step9.rowLanguage")}</SummaryRow>
        )}
        {!finalize?.language_changed && finalize?.language_error && (
          <SummaryRow state="notSet">{t("setup.wizard.step9.rowLanguageNone")}</SummaryRow>
        )}
      </ul>
      <div className="wz-sum-source">
        <span className="wz-sum-icon wz-sum-icon--info" aria-hidden="true">
          {Icon.Info(20)}
        </span>
        <span className="wz-sum-text">
          <strong>{t("setup.wizard.step9.sourceTitle")}</strong>
          {" · "}
          {t("setup.wizard.step9.sourceBody")}
        </span>
      </div>
    </WizardStep>
  );
}
