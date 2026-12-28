/**
 * Restart page (/devices/:deviceId/restart), opened from the gear menu. The page itself is the
 * confirmation (no dialog over the menu); after the command it waits until the speaker answers again.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { useTranslation } from "react-i18next";
import { rebootDevice, type Device } from "../api/devices";
import { speakerAnswers, useRestartWait } from "../hooks/useRestartWait";
import { useAnnounce } from "../contexts/AnnouncerContext";
import { busyProps } from "../utils/busy";
import { speakerInUseMessage } from "../utils/errorMessages";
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
  // Why OCT refused the restart, when it said so
  const [refusal, setRefusal] = useState<string | null>(null);
  const onEnd = useCallback((result: "done" | "timeout") => setPhase(result), []);
  useRestartWait(phase === "waiting", deviceId, onEnd);
  const announce = useAnnounce();
  const [checking, setChecking] = useState(false);

  // Each phase replaces the button that was pressed: the focus goes to the message of the wait, then to the next
  // action. The results are live regions and read themselves; with the focus on them they would be read twice.
  const statusRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLAnchorElement>(null);
  const actionRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (phase === "confirm") return;
    if (phase === "sending") confirmRef.current?.focus();
    else if (phase === "waiting") statusRef.current?.focus();
    else (phase === "done" ? backRef : actionRef).current?.focus();
  }, [phase]);

  /** After the timeout: one more look, whenever the user wants. */
  const checkAgain = async () => {
    if (checking) return;
    setChecking(true);
    const answers = await speakerAnswers(deviceId);
    setChecking(false);
    if (answers) setPhase("done");
    else announce(t(answers === false ? "restartPage.stillNoAnswer" : "errors.networkFailed"));
  };

  const restart = async () => {
    if (phase === "sending") return;
    setPhase("sending");
    try {
      await rebootDevice(deviceId);
      setPhase("waiting");
    } catch (error) {
      setRefusal(speakerInUseMessage(error));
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
          <p className="ss-restart-text">{t("common.restartDuration")}</p>
          <div className="ss-actions">
            <Link to={back} className="btn btn-outline">
              {t("common.cancel")}
            </Link>
            <button
              ref={confirmRef}
              type="button"
              className="btn btn-danger"
              onClick={() => void restart()}
              {...busyProps(phase === "sending")}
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

      {phase !== "confirm" && phase !== "sending" && (
        <div ref={statusRef} tabIndex={-1}>
          {phase === "waiting" && (
            <div className="wz-status">
              <span className="wz-icon ui-spin" aria-hidden="true">
                {Icon.Loader(22)}
              </span>
              <div className="wz-status-body">
                <span className="wz-status-title">{t("restartPage.waitingTitle")}</span>
                <span className="wz-status-text">{t("restartPage.waitingText")}</span>
                <span className="wz-status-text">{t("common.restartDuration")}</span>
              </div>
            </div>
          )}

          {phase === "done" && (
            <output className="wz-status wz-status--success">
              <span className="wz-icon" aria-hidden="true">
                {Icon.CircleCheck(22)}
              </span>
              <div className="wz-status-body">
                <span className="wz-status-title">{t("restartPage.doneTitle")}</span>
                <span className="wz-status-text">{t("restartPage.doneText")}</span>
              </div>
            </output>
          )}

          {phase === "timeout" && (
            <output className="wz-status wz-status--warning">
              <span className="wz-icon" aria-hidden="true">
                {Icon.Alert(22)}
              </span>
              <div className="wz-status-body">
                <span className="wz-status-title">{t("restartPage.timeoutTitle")}</span>
                <span className="wz-status-text">{t("restartPage.timeoutText")}</span>
              </div>
            </output>
          )}

          {phase === "error" && (
            <div className="wz-status wz-status--error" role="alert">
              <span className="wz-icon" aria-hidden="true">
                {Icon.CircleX(22)}
              </span>
              <div className="wz-status-body">
                <span className="wz-status-title">{t("restartPage.errorTitle")}</span>
                <span className="wz-status-text">{refusal ?? t("restartPage.errorText")}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {(phase === "done" || phase === "timeout" || phase === "error") && (
        <div className="ss-actions">
          {phase === "error" && (
            <button
              ref={actionRef}
              type="button"
              className="btn btn-outline"
              onClick={() => void restart()}
            >
              {t("common.retry")}
            </button>
          )}
          {phase === "timeout" && (
            <button
              ref={actionRef}
              type="button"
              className="btn btn-outline"
              onClick={() => void checkAgain()}
              {...busyProps(checking)}
              data-test="restart-check-again"
            >
              {checking && <span className="spinner-small" aria-hidden="true" />}
              {t(checking ? "restartPage.checking" : "restartPage.checkAgain")}
            </button>
          )}
          <Link ref={backRef} to={back} className="btn btn-primary">
            {t("restartPage.backToDevice", { name })}
          </Link>
        </div>
      )}
    </div>
  );
}
