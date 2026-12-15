import "./UnreachableDevices.css";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { FailedDevice } from "../hooks/useDiscoveryStream";
import { useProbeDevice } from "../hooks/useSettings";
import { Icon } from "./Icon";

type Check = "checking" | "added" | "failed";

/**
 * Speakers the search found but could not read: name (if known) and address, with "check again"
 * that probes only that speaker (the manual-IP probe). Found speakers stay usable; this never blocks them.
 */
export default function UnreachableDevices({ devices }: Readonly<{ devices: FailedDevice[] }>) {
  const { t } = useTranslation();
  const probe = useProbeDevice();
  const [checks, setChecks] = useState<Record<string, Check>>({});
  if (devices.length === 0) return null;

  const recheck = async (ip: string) => {
    setChecks((c) => ({ ...c, [ip]: "checking" }));
    try {
      await probe.mutateAsync(ip);
      setChecks((c) => ({ ...c, [ip]: "added" }));
    } catch {
      setChecks((c) => ({ ...c, [ip]: "failed" }));
    }
  };

  return (
    <div className="wz-status wz-status--warning ud" role="status" data-test="unreachable-devices">
      <span className="wz-icon" aria-hidden="true">
        {Icon.Alert(22)}
      </span>
      <div className="wz-status-body">
        <span className="wz-status-title">
          {t("discovery.unreachable.title", { count: devices.length })}
        </span>
        <span className="wz-status-text">{t("discovery.unreachable.hint")}</span>
        <ul className="ud-list">
          {devices.map(({ ip, name }) => {
            const who = name ?? ip;
            const check = checks[ip];
            return (
              <li key={ip} className="ud-item">
                <span className="ud-who">
                  {name && <b>{name}</b>} <span className="ui-mono">{ip}</span>
                </span>
                {check === "added" ? (
                  <span className="ud-result">
                    {Icon.Check(16)} {t("discovery.unreachable.added", { who })}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={check === "checking"}
                    aria-busy={check === "checking"}
                    onClick={() => void recheck(ip)}
                  >
                    {check === "checking" && <span className="spinner-small" aria-hidden="true" />}
                    {check === "checking"
                      ? t("discovery.unreachable.checking")
                      : t("discovery.unreachable.recheck", { who })}
                  </button>
                )}
                {check === "failed" && (
                  <span className="ud-result ud-result--error" role="alert">
                    {t("discovery.unreachable.stillFailed", { who })}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
