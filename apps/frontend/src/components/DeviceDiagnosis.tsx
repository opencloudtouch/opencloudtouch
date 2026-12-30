import { useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  deviceDiagnosisExportUrl,
  getDeviceDiagnosis,
  setDeviceLanguage,
  type DeviceDiagnosticReport,
  type DiagnosticFinding,
} from "../api/diagnostics";
import { busyProps } from "../utils/busy";
import ConfirmDialog from "./ConfirmDialog";
import { Icon } from "./Icon";

type Status = DiagnosticFinding["status"];

const ORDER: Record<Status, number> = { problem: 0, warning: 1, unknown: 2, ok: 3 };

/** Colour is never the only cue: every status has an icon and a text. */
const STATUS_STYLE: Record<Status, { variant: string; icon: (s?: number) => React.ReactNode }> = {
  ok: { variant: "ui-badge--success", icon: Icon.CircleCheck },
  warning: { variant: "ui-badge--warning", icon: Icon.Alert },
  problem: { variant: "ui-badge--danger", icon: Icon.CircleX },
  unknown: { variant: "", icon: Icon.CircleHelp },
};

/** Topics with a name in the check; the other findings show only their title. */
const TOPICS: ReadonlySet<string> = new Set([
  "reachable",
  "identity",
  "firmware",
  "marge",
  "account",
  "network",
  "services",
  "device_error",
  "language",
]);

/** "2 minutes ago" in the page language, from the time of the check. */
function ago(iso: string, language: string) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  const rtf = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
  if (minutes < 1) return rtf.format(0, "second");
  if (minutes < 60) return rtf.format(-minutes, "minute");
  if (minutes < 24 * 60) return rtf.format(-Math.round(minutes / 60), "hour");
  return rtf.format(-Math.round(minutes / (24 * 60)), "day");
}

function FindingItem({
  finding,
  action,
}: Readonly<{ finding: DiagnosticFinding; action?: ReactNode }>) {
  const { t } = useTranslation();
  const unknown = finding.status === "unknown";
  const ok = finding.status === "ok";
  const style = STATUS_STYLE[finding.status];
  const prefix = finding.code.split(".")[0] ?? "";
  const topic = TOPICS.has(prefix) ? t(`diagnostics.check.topic.${prefix}`) : null;
  const title = t(`diagnostics.finding.${finding.code}.title`, { defaultValue: finding.title });
  return (
    <li className="dg-finding" data-status={finding.status} data-code={finding.code}>
      <span className="dg-finding-icon" aria-hidden="true">
        {style.icon(20)}
      </span>
      <div className="dg-finding-body">
        <div className="dg-finding-head">
          <div className="dg-finding-name">
            {!ok && topic && <span className="ui-small">{topic}</span>}
            {ok && topic ? <strong>{topic}</strong> : <strong>{title}</strong>}
            {ok && topic && <span className="ui-small">{title}</span>}
          </div>
          <span className={`ui-badge ${style.variant}`}>
            <span className="ui-badge-icon" aria-hidden="true">
              {style.icon(14)}
            </span>
            <span>{t(`diagnostics.check.status.${finding.status}`)}</span>
          </span>
        </div>
        {!ok && (
          <>
            <p className="ui-small">
              <b>{t("diagnostics.check.impact")}</b> ·{" "}
              {t(`diagnostics.finding.${finding.code}.impact`, {
                defaultValue: unknown ? t("diagnostics.check.unknownImpact") : finding.impact,
              })}
            </p>
            <p className="ui-small">
              <b>{t("diagnostics.check.nextStep")}</b> ·{" "}
              {t(`diagnostics.finding.${finding.code}.next`, {
                defaultValue: unknown ? t("diagnostics.check.unknownNext") : finding.next_step,
              })}
            </p>
          </>
        )}
        {action}
      </div>
    </li>
  );
}

function ErrorNote({ text }: Readonly<{ text: string }>) {
  return (
    <div className="wz-status wz-status--error" role="alert">
      <span className="wz-icon" aria-hidden="true">
        {Icon.CircleX(22)}
      </span>
      <span className="wz-status-text">{text}</span>
    </div>
  );
}

/** On-demand, read-only check of one speaker with a redacted export. */
export default function DeviceDiagnosis({
  deviceId,
  nameId,
}: Readonly<{
  deviceId: string;
  /** id of the element with the speaker's name: the buttons are read out with it */
  nameId: string;
}>) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const runRef = useRef<HTMLButtonElement>(null);
  const languageRef = useRef<HTMLButtonElement>(null);
  const [report, setReport] = useState<DeviceDiagnosticReport | null>(null);
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);
  // The one write of this view: a speaker without a language (0) wakes into setup mode
  const [confirmLanguage, setConfirmLanguage] = useState(false);
  const [settingLanguage, setSettingLanguage] = useState(false);
  const [languageNote, setLanguageNote] = useState<"done" | "failed" | null>(null);

  const run = async () => {
    setRunning(true);
    setFailed(false);
    try {
      const next = await getDeviceDiagnosis(deviceId);
      // The finding with "Set language" goes away once it is solved: the focus must not go with it
      const solved = !next.findings.some((f) => f.code === "language.not_set");
      if (solved && document.activeElement === languageRef.current) runRef.current?.focus();
      setReport(next);
    } catch {
      setFailed(true);
    } finally {
      setRunning(false);
    }
  };

  const setLanguage = async () => {
    setConfirmLanguage(false);
    setSettingLanguage(true);
    try {
      const result = await setDeviceLanguage(deviceId, i18n.language);
      setLanguageNote(result.error ? "failed" : "done");
    } catch {
      setLanguageNote("failed");
    } finally {
      setSettingLanguage(false);
    }
    await run();
  };

  const languageAction = (
    <button
      ref={languageRef}
      type="button"
      className="btn btn-secondary"
      data-test="device-diagnosis-set-language"
      onClick={() => !settingLanguage && setConfirmLanguage(true)}
      {...busyProps(settingLanguage)}
    >
      {settingLanguage && <span className="spinner-small" aria-hidden="true" />}
      {t(settingLanguage ? "diagnostics.check.settingLanguage" : "diagnostics.check.setLanguage")}
    </button>
  );

  const findings = report
    ? [...report.findings].sort((a, b) => ORDER[a.status] - ORDER[b.status])
    : [];

  return (
    <div className="dg-check" data-test="device-diagnosis" data-device-id={deviceId}>
      <div className="dg-check-actions">
        <button
          ref={runRef}
          id={`${id}-run`}
          type="button"
          className="btn btn-outline"
          aria-labelledby={`${id}-run ${nameId}`}
          data-test="device-diagnosis-run"
          onClick={() => {
            if (running) return;
            setLanguageNote(null);
            void run();
          }}
          {...busyProps(running)}
        >
          {running ? (
            <>
              <span className="spinner-small" aria-hidden="true" />
              {t("diagnostics.check.running")}
            </>
          ) : (
            <>
              {Icon.Search(16)}
              {t("diagnostics.check.run")}
            </>
          )}
        </button>
        {report && (
          <a
            id={`${id}-export`}
            className="btn btn-secondary"
            aria-labelledby={`${id}-export ${nameId}`}
            data-test="device-diagnosis-export"
            href={deviceDiagnosisExportUrl(deviceId)}
            download
          >
            {Icon.Download(16)}
            {t("diagnostics.check.export")}
          </a>
        )}
      </div>
      <p className="dg-readonly ui-small" data-testid="diagnosis-read-only">
        {Icon.Search(16)}
        {t("diagnostics.check.readOnly")}
      </p>
      {languageNote === "done" && (
        <output className="wz-status wz-status--success">
          <span className="wz-icon" aria-hidden="true">
            {Icon.CircleCheck(22)}
          </span>
          <span className="wz-status-text">{t("diagnostics.check.setLanguageDone")}</span>
        </output>
      )}
      {languageNote === "failed" && <ErrorNote text={t("diagnostics.check.setLanguageFailed")} />}
      {failed && <ErrorNote text={t("diagnostics.check.failed")} />}
      {report && (
        <>
          <output className="ui-small" data-testid="diagnosis-checked">
            {t("diagnostics.check.collectedAt", {
              when: ago(report.collected_at, i18n.language),
            })}{" "}
            · {t("diagnostics.check.exportHint")}
          </output>
          <ul className="dg-findings" aria-label={t("diagnostics.check.listLabel")}>
            {findings.map((finding) => (
              <FindingItem
                key={finding.code}
                finding={finding}
                action={finding.code === "language.not_set" ? languageAction : undefined}
              />
            ))}
          </ul>
        </>
      )}
      <ConfirmDialog
        open={confirmLanguage}
        title={t("diagnostics.check.setLanguageTitle")}
        message={t("diagnostics.check.setLanguageMessage")}
        confirmLabel={t("diagnostics.check.setLanguage")}
        onConfirm={() => void setLanguage()}
        onCancel={() => setConfirmLanguage(false)}
      />
    </div>
  );
}
