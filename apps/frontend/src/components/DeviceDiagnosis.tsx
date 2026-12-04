import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  deviceDiagnosisExportUrl,
  getDeviceDiagnosis,
  type DeviceDiagnosticReport,
  type DiagnosticFinding,
} from "../api/diagnostics";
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

function FindingItem({ finding }: Readonly<{ finding: DiagnosticFinding }>) {
  const { t } = useTranslation();
  const unknown = finding.status === "unknown";
  const style = STATUS_STYLE[finding.status];
  return (
    <li className="dg-finding" data-status={finding.status} data-code={finding.code}>
      <span className={`ui-badge ${style.variant}`}>
        <span className="ui-badge-icon" aria-hidden="true">
          {style.icon(14)}
        </span>
        <span>{t(`diagnostics.check.status.${finding.status}`)}</span>
      </span>
      <div className="dg-finding-body">
        <strong>{t(`diagnostics.finding.${finding.code}.title`, { defaultValue: finding.title })}</strong>
        {finding.status !== "ok" && (
          <>
            <p className="ui-small">
              {t("diagnostics.check.impact")}:{" "}
              {t(`diagnostics.finding.${finding.code}.impact`, {
                defaultValue: unknown ? t("diagnostics.check.unknownImpact") : finding.impact,
              })}
            </p>
            <p className="ui-small">
              {t("diagnostics.check.nextStep")}:{" "}
              {t(`diagnostics.finding.${finding.code}.next`, {
                defaultValue: unknown ? t("diagnostics.check.unknownNext") : finding.next_step,
              })}
            </p>
          </>
        )}
      </div>
    </li>
  );
}

/** On-demand, read-only check of one speaker with a redacted export. */
export default function DeviceDiagnosis({ deviceId }: Readonly<{ deviceId: string }>) {
  const { t } = useTranslation();
  const [report, setReport] = useState<DeviceDiagnosticReport | null>(null);
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async () => {
    if (running) return; // aria-disabled keeps the button focusable
    setRunning(true);
    setFailed(false);
    try {
      setReport(await getDeviceDiagnosis(deviceId));
    } catch {
      setFailed(true);
    } finally {
      setRunning(false);
    }
  };

  const findings = report
    ? [...report.findings].sort((a, b) => ORDER[a.status] - ORDER[b.status])
    : [];

  return (
    <div className="dg-check" data-test="device-diagnosis" data-device-id={deviceId}>
      <div className="dg-check-actions">
        <button
          type="button"
          className="btn btn-secondary"
          data-test="device-diagnosis-run"
          onClick={run}
          aria-disabled={running}
          aria-busy={running}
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
            className="btn btn-secondary"
            data-test="device-diagnosis-export"
            href={deviceDiagnosisExportUrl(deviceId)}
            download
          >
            {Icon.Download(16)}
            {t("diagnostics.check.export")}
          </a>
        )}
      </div>
      {failed && (
        <p className="ui-state ui-state--error" role="alert">
          {t("diagnostics.check.failed")}
        </p>
      )}
      {report && (
        <>
          <p className="ui-small" role="status">
            {t("diagnostics.check.collectedAt", {
              time: new Date(report.collected_at).toLocaleString(),
            })}
          </p>
          <ul className="dg-findings" aria-label={t("diagnostics.check.listLabel")}>
            {findings.map((finding) => (
              <FindingItem key={finding.code} finding={finding} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
