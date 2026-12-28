import "./UnreachableDevices.css";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FailedDevice } from "../hooks/useDiscoveryStream";
import { useProbeDevice } from "../hooks/useSettings";
import { busyProps } from "../utils/busy";
import { probeErrorText } from "../utils/ipAddress";
import { Icon } from "./Icon";

type Check = { state: "checking" | "added" } | { state: "failed"; text: string };

/**
 * Speakers the search found but could not read: name (if known) and address, with "check again"
 * that probes only that speaker (the manual-IP probe). Found speakers stay usable; this never blocks them.
 */
export default function UnreachableDevices({ devices }: Readonly<{ devices: FailedDevice[] }>) {
  const { t } = useTranslation();
  const id = useId();
  const probe = useProbeDevice();
  const [checks, setChecks] = useState<Record<string, Check>>({});
  if (devices.length === 0) return null;

  const recheck = async (ip: string, who: string, row: HTMLElement | null) => {
    const set = (check: Check) => setChecks((c) => ({ ...c, [ip]: check }));
    set({ state: "checking" });
    try {
      await probe.mutateAsync(ip);
      // The button makes room for the result: the focus stays with the speaker
      if (row?.contains(document.activeElement)) row.focus();
      set({ state: "added" });
    } catch (err) {
      const notFound = t("discovery.unreachable.stillFailed", { who });
      set({ state: "failed", text: probeErrorText(err, notFound) });
    }
  };

  return (
    <output className="wz-status wz-status--warning ud" data-test="unreachable-devices">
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
            const checking = check?.state === "checking";
            const whoId = `${id}-who-${ip}`;
            const buttonId = `${id}-check-${ip}`;
            return (
              <li key={ip} className="ud-item" tabIndex={-1}>
                <span className="ud-who" id={whoId}>
                  {name && <b>{name}</b>} <span className="ui-mono">{ip}</span>
                </span>
                {check?.state === "added" ? (
                  <span className="ud-result">
                    {Icon.Check(16)} {t("discovery.unreachable.added", { who })}
                  </span>
                ) : (
                  <button
                    type="button"
                    id={buttonId}
                    className="btn btn-secondary btn-sm"
                    aria-labelledby={`${buttonId} ${whoId}`}
                    {...busyProps(checking)}
                    onClick={(e) => {
                      if (!checking) void recheck(ip, who, e.currentTarget.closest("li"));
                    }}
                  >
                    {checking && <span className="spinner-small" aria-hidden="true" />}
                    {t(
                      checking ? "discovery.unreachable.checking" : "discovery.unreachable.recheck"
                    )}
                  </button>
                )}
                {check?.state === "failed" && (
                  <span className="ud-result ud-result--error" role="alert">
                    {Icon.CircleX(16)} <span>{check.text}</span>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </output>
  );
}
