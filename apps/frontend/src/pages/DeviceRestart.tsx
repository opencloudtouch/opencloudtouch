/**
 * Restart page (/devices/:deviceId/restart), opened from the gear menu. The page itself is the
 * confirmation (no dialog over the menu); after the command it waits until the speaker answers again.
 */
import { useCallback, useState } from "react";
import { Link, useParams } from "react-router";
import { useTranslation } from "react-i18next";
import { rebootDevice, type Device } from "../api/devices";
import { useRestartWait } from "../hooks/useRestartWait";
import { Icon } from "../components/Icon";
import BackToDevice from "../components/BackToDevice";
import "./SpeakerSettings.css";

type Phase = "confirm" | "sending" | "waiting" | "done" | "timeout" | "error";

export default function DeviceRestart({ devices }: Readonly<{ devices: Device[] }>) {
  const { t } = useTranslation();
  const { deviceId = "" } = useParams();
  const device = devices.find((d) => d.device_id === deviceId);
  const name = device?.name || deviceId;
  const back = `/?device=${encodeURIComponent(deviceId)}`;
  const [phase, setPhase] = useState<Phase>("confirm");
  const onEnd = useCallback((result: "done" | "timeout") => setPhase(result), []);
  useRestartWait(phase === "waiting", deviceId, onEnd);

  const restart = async () => {
    setPhase("sending");
    try {
      await rebootDevice(deviceId);
      setPhase("waiting");
    } catch {
      setPhase("error");
    }
  };

  return (
    <div className="ss" data-test="device-restart">
      <BackToDevice deviceId={deviceId} name={device?.name} />
      <div className="ss-head">
        <h1 className="ui-h1">{t("restartPage.title")}</h1>
        <p className="ss-sub">{device?.model ? `${name} · ${device.model}` : name}</p>
      </div>

      {(phase === "confirm" || phase === "sending") && (
        <section className="ui-card ss-card" aria-labelledby="restart-question">
          <h2 className="ui-h2" id="restart-question">
            {t("restartPage.question", { name })}
          </h2>
          <p className="ss-restart-text">{t("restartPage.consequence")}</p>
          <div className="ss-actions">
            <Link to={back} className="btn btn-outline">
              {t("common.cancel")}
            </Link>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => void restart()}
              disabled={phase === "sending"}
              aria-busy={phase === "sending"}
              data-test="restart-confirm"
            >
              {phase === "sending" ? (
                <>
                  <span className="spinner-small" aria-hidden="true" />
                  {t("restartPage.sending")}
                </>
              ) : (
                <>
                  {Icon.Power(18)}
                  {t("restartPage.confirm")}
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {phase === "waiting" && (
        <div className="wz-status" role="status" aria-live="polite">
          <span className="wz-icon ui-spin" aria-hidden="true">
            {Icon.Loader(22)}
          </span>
          <div className="wz-status-body">
            <span className="wz-status-title">{t("restartPage.waitingTitle")}</span>
            <span className="wz-status-text">{t("restartPage.waitingText")}</span>
          </div>
        </div>
      )}

      {phase === "done" && (
        <div className="wz-status wz-status--success" role="status">
          <span className="wz-icon" aria-hidden="true">
            {Icon.CircleCheck(22)}
          </span>
          <div className="wz-status-body">
            <span className="wz-status-title">{t("restartPage.doneTitle")}</span>
            <span className="wz-status-text">{t("restartPage.doneText")}</span>
          </div>
        </div>
      )}

      {phase === "timeout" && (
        <div className="wz-status wz-status--warning" role="status">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert(22)}
          </span>
          <div className="wz-status-body">
            <span className="wz-status-title">{t("restartPage.timeoutTitle")}</span>
            <span className="wz-status-text">{t("restartPage.timeoutText")}</span>
          </div>
        </div>
      )}

      {phase === "error" && (
        <div className="wz-status wz-status--error" role="alert">
          <span className="wz-icon" aria-hidden="true">
            {Icon.CircleX(22)}
          </span>
          <div className="wz-status-body">
            <span className="wz-status-title">{t("restartPage.errorTitle")}</span>
            <span className="wz-status-text">{t("restartPage.errorText")}</span>
          </div>
        </div>
      )}

      {(phase === "done" || phase === "timeout" || phase === "error") && (
        <div className="ss-actions">
          {phase === "error" && (
            <button type="button" className="btn btn-outline" onClick={() => void restart()}>
              {t("common.retry")}
            </button>
          )}
          <Link to={back} className="btn btn-primary">
            {t("restartPage.backToDevice", { name })}
          </Link>
        </div>
      )}
    </div>
  );
}
