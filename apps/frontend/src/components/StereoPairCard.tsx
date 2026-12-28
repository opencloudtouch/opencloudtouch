import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { StereoPair, StereoRole } from "../api/stereoPairs";
import type { PairAction } from "../hooks/useStereoPairs";
import { useFocusOnRemoval } from "../hooks/useFocusOnRemoval";
import { busyProps } from "../utils/busy";
import { Icon } from "./Icon";
import InlineRename from "./InlineRename";
import "./StereoPairCard.css";

/** Same limit as for the name in the create dialog */
export const PAIR_NAME_MAX = 40;

/** Square tile with the channel letter. Decorative: the word "Links" / "Rechts" always sits next to it. */
export function SideTile({ role }: Readonly<{ role: StereoRole }>) {
  return (
    <span className={`sp-side sp-side--${role}`} aria-hidden="true">
      {role === "LEFT" ? "L" : "R"}
    </span>
  );
}

/** Badge of the pair card in the device list: the pair is one device playing left and right. */
export function StereoPairBadge() {
  const { t } = useTranslation();
  return (
    <span className="ui-badge ui-badge--info ui-badge--small sp-role" data-test="device-stereo">
      {t("stereo.pairBadge")}
    </span>
  );
}

function StatusChip({ status }: Readonly<{ status: StereoPair["status"] }>) {
  const { t } = useTranslation();
  if (status === "creating") {
    return (
      <span className="ui-badge ui-badge--info ui-badge--small" data-test="stereo-status">
        {t("stereo.status.creating")}
      </span>
    );
  }
  if (status === "degraded") {
    return (
      <span className="ui-badge ui-badge--warning ui-badge--small" data-test="stereo-status">
        <span className="ui-badge-icon" aria-hidden="true">
          {Icon.Alert(14)}
        </span>
        {t("stereo.status.degraded")}
      </span>
    );
  }
  return (
    <span className="ui-badge ui-badge--success ui-badge--small" data-test="stereo-status">
      <span className="ui-badge-icon" aria-hidden="true">
        {Icon.CircleCheck(14)}
      </span>
      {t("stereo.status.active")}
    </span>
  );
}

export interface StereoPairCardProps {
  pair: StereoPair;
  /** the action of this pair that is running */
  busy: PairAction | null;
  /** only while status is "creating": finished steps / total, from the running operation */
  progress?: { done: number; total: number } | null;
  onRename: (name: string) => Promise<{ name: string }>;
  onDissolve: () => void;
  onRepair: () => void;
  /** reopens the create dialog; only passed for the pair this session is creating */
  onShowProgress?: () => void;
}

export default function StereoPairCard({
  pair,
  busy,
  progress,
  onRename,
  onDissolve,
  onRepair,
  onShowProgress,
}: Readonly<StereoPairCardProps>) {
  const { t } = useTranslation();
  const reasonId = useId();
  const cardRef = useRef<HTMLElement>(null);
  useFocusOnRemoval(cardRef, "sp-title");
  const left = pair.members.find((m) => m.role === "LEFT");
  const right = pair.members.find((m) => m.role === "RIGHT");
  const members = [left, right].filter((m): m is NonNullable<typeof m> => !!m);
  const offline = members.find((m) => !m.reachable);
  const creating = pair.status === "creating";
  const degraded = pair.status === "degraded";
  const dissolving = busy === "dissolve";
  const repairing = busy === "repair";

  return (
    <article
      className={`ui-card sp-card sp-card--${pair.status}`}
      data-test="stereo-pair"
      ref={cardRef}
    >
      <div className="zn-head">
        <span className="zn-icon" aria-hidden="true">
          {Icon.Speaker(22)}
        </span>
        <InlineRename
          name={pair.name}
          onSave={onRename}
          maxLength={PAIR_NAME_MAX}
          label={t("stereo.renameLabel")}
          hint={t("stereo.clickToEdit")}
          headingLevel={3}
          disabled={creating || degraded || dissolving}
        />
      </div>

      <div className="sp-chips">
        <StatusChip status={pair.status} />
        {pair.source === "device" && (
          <span className="ui-badge ui-badge--small" title={t("stereo.importedTitle")}>
            <span className="ui-badge-icon" aria-hidden="true">
              {Icon.Download(14)}
            </span>
            {t("stereo.imported")}
          </span>
        )}
      </div>

      <ul className="sp-members" aria-label={t("stereo.members")}>
        {members.map((m) => (
          <li key={m.device_id} className={`sp-member${m.reachable ? "" : " sp-member--offline"}`}>
            <SideTile role={m.role} />
            <div className="sp-member-body">
              <span className="sp-member-role">
                {m.role === "LEFT" ? t("stereo.left") : t("stereo.right")}
              </span>
              <span className="sp-member-name">{m.name}</span>
            </div>
            {!m.reachable && (
              <span className="ui-badge ui-badge--warning ui-badge--small">
                <span className="ui-badge-icon" aria-hidden="true">
                  {Icon.WifiOff(14)}
                </span>
                {t("stereo.offline")}
              </span>
            )}
          </li>
        ))}
      </ul>

      {creating && (
        <div className="sp-creating">
          <progress
            className="sp-bar"
            aria-label={t("stereo.status.creating")}
            max={progress?.total ?? 4}
            value={progress?.done ?? 0}
          />
          <p className="sp-reason">{t("stereo.duration")}</p>
          {onShowProgress && (
            <button type="button" className="btn btn-secondary" onClick={onShowProgress}>
              {t("stereo.showProgress")}
            </button>
          )}
        </div>
      )}

      {degraded && (
        <div className="wz-status wz-status--warning sp-degraded" role="alert">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert(22)}
          </span>
          <div className="wz-status-body">
            <h4 className="mr-info-title">{t("stereo.degradedTitle")}</h4>
            <p>{t("stereo.degradedText")}</p>
          </div>
        </div>
      )}

      {!creating && (
        <div className="zn-actions">
          {degraded ? (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                if (!busy) onRepair();
              }}
              {...busyProps(repairing)}
            >
              {repairing ? <span className="spinner-small" aria-hidden="true" /> : Icon.Wrench(18)}
              <span>{t(repairing ? "stereo.repairing" : "stereo.repair")}</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-danger-outline"
              onClick={() => {
                if (!busy) onDissolve();
              }}
              disabled={!!offline}
              aria-describedby={offline ? reasonId : undefined}
              {...busyProps(dissolving)}
            >
              {dissolving ? <span className="spinner-small" aria-hidden="true" /> : Icon.Unlink(18)}
              <span>{t(dissolving ? "stereo.dissolving" : "stereo.dissolve")}</span>
            </button>
          )}
        </div>
      )}
      {offline && !degraded && !creating && (
        <p id={reasonId} className="sp-reason">
          {t("stereo.dissolveNeedsBoth", { name: offline.name })}
        </p>
      )}
    </article>
  );
}
