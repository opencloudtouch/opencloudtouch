import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { StereoPair, StereoRole } from "../api/stereoPairs";
import { Alert, Avatar, Badge, Button, InlineEdit, ProgressBar, Spinner } from "../ui";
import { Icon } from "./Icon";
import "./StereoPairCard.css";

/** Square tile with the channel letter. Decorative: the word "Left" / "Right" always sits next to it. */
export function SideTile({ role }: Readonly<{ role: StereoRole }>) {
  return (
    <Avatar
      size={40}
      initials={role === "LEFT" ? "L" : "R"}
      tone={role === "LEFT" ? 0 : 3}
      className={`sp-side sp-side--${role}`}
    />
  );
}

/** Badge of the pair card in the device list: the pair is one device playing left and right. */
export function StereoPairBadge() {
  const { t } = useTranslation();
  return (
    <span data-test="device-stereo" className="sp-role">
      <Badge variant="info" size="small">
        {t("stereo.pairBadge")}
      </Badge>
    </span>
  );
}

function StatusChip({ status }: Readonly<{ status: StereoPair["status"] }>) {
  const { t } = useTranslation();
  let badge;
  if (status === "creating") {
    badge = (
      <Badge variant="info" size="small" icon={<Spinner size="sm" current />}>
        {t("stereo.status.creating")}
      </Badge>
    );
  } else if (status === "degraded") {
    badge = (
      <Badge variant="warning" size="small" icon={Icon.Alert(14)}>
        {t("stereo.status.degraded")}
      </Badge>
    );
  } else {
    badge = (
      <Badge variant="success" size="small" icon={Icon.CircleCheck(14)}>
        {t("stereo.status.active")}
      </Badge>
    );
  }
  return <span data-test="stereo-status">{badge}</span>;
}

export interface StereoPairCardProps {
  pair: StereoPair;
  /** an action (rename, dissolve, repair) of this pair is running */
  busy: boolean;
  /** only while status is "creating": finished steps / total, from the running operation */
  progress?: { done: number; total: number } | null;
  onRename: (name: string) => void;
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
  const left = pair.members.find((m) => m.role === "LEFT");
  const right = pair.members.find((m) => m.role === "RIGHT");
  const members = [left, right].filter((m): m is NonNullable<typeof m> => !!m);
  const offline = members.find((m) => !m.reachable);
  const creating = pair.status === "creating";
  const degraded = pair.status === "degraded";
  const locked = creating || busy;

  return (
    <article className={`ui-card sp-card sp-card--${pair.status}`} data-test="stereo-pair">
      <div className="sp-card-head">
        <span className="sp-icon" aria-hidden="true">
          {Icon.Speaker(22)}
        </span>
        <h3 className="sp-title">
          {locked || degraded ? (
            // renaming is blocked while the pair is being changed or broken: the name stays a disabled button
            <button type="button" className="sp-name-locked" disabled>
              {pair.name}
            </button>
          ) : (
            <InlineEdit
              value={pair.name}
              maxLength={40}
              onSave={(next) => {
                if (next && next !== pair.name) onRename(next);
              }}
              label={t("stereo.renameLabel")}
              editHint={t("stereo.clickToEdit")}
              saveLabel={t("stereo.renameSave")}
              cancelLabel={t("common.cancel")}
              hint={t("stereo.renameHint")}
              saveError={t("stereo.renameFailed")}
            />
          )}
        </h3>
      </div>

      <div className="sp-chips">
        <StatusChip status={pair.status} />
        {pair.source === "device" && (
          <span title={t("stereo.importedTitle")}>
            <Badge size="small" icon={Icon.Download(14)}>
              {t("stereo.imported")}
            </Badge>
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
                {m.role === "LEFT" && <> · {t("stereo.master")}</>}
              </span>
              <span className="sp-member-name">{m.name}</span>
            </div>
            {!m.reachable && (
              <Badge variant="warning" size="small" icon={Icon.WifiOff(14)}>
                {t("stereo.offline")}
              </Badge>
            )}
          </li>
        ))}
      </ul>

      {creating && (
        <div className="sp-creating">
          <ProgressBar
            label={t("stereo.status.creating")}
            max={progress?.total ?? 4}
            value={progress?.done ?? 0}
            hint={t("stereo.creatingText")}
          />
          {onShowProgress && (
            <Button variant="secondary" onClick={onShowProgress}>
              {t("stereo.showProgress")}
            </Button>
          )}
        </div>
      )}

      {degraded && (
        <Alert variant="warning" title={t("stereo.degradedTitle")}>
          {t("stereo.degradedText")}
        </Alert>
      )}

      {!creating && (
        <div className="sp-actions">
          {degraded ? (
            <Button icon={Icon.Wrench(18)} onClick={onRepair} disabled={busy}>
              {busy ? t("stereo.repairing") : t("stereo.repair")}
            </Button>
          ) : (
            <Button
              variant="danger-outline"
              icon={Icon.Unlink(18)}
              onClick={onDissolve}
              disabled={busy || !!offline}
              aria-describedby={offline ? reasonId : undefined}
            >
              {t("stereo.dissolve")}
            </Button>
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
