import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import type { Device } from "./DeviceSwiper";
import type { StereoPair, StereoRole } from "../api/stereoPairs";
import { useStereoPairs } from "../hooks/useStereoPairs";
import { useStereoPairCreate } from "../hooks/useStereoPairCreate";
import { useToast } from "../contexts/ToastContext";
import { useActionToast } from "../hooks/useActionToast";
import { failedAction } from "../utils/failedAction";
import StereoPairCard from "./StereoPairCard";
import StereoPairCreateDialog from "./StereoPairCreateDialog";
import { setupPath } from "../utils/setupPath";
import ConfirmDialog from "./ConfirmDialog";
import Loading from "./Loading";
import LoadError from "./LoadError";
import { Icon } from "./Icon";
import "./StereoPairSection.css";

type EmptyKind = "none" | "one" | "setup" | "blocked" | "ready";

const sideOf = (pair: StereoPair | null, role: StereoRole) =>
  pair?.members.find((m) => m.role === role)?.name;

/** Why there is no pair yet: what the empty section explains. */
function emptyKindOf(capable: Device[], eligible: Device[]): EmptyKind {
  if (capable.length === 0) return "none";
  if (capable.length === 1) return "one";
  if (capable.every((d) => !d.oct_provisioned)) return "setup";
  return eligible.length < 2 ? "blocked" : "ready";
}

export default function StereoPairSection({
  devices,
  onPairsChanged,
}: Readonly<{ devices: Device[]; onPairsChanged?: () => void }>) {
  const { t } = useTranslation();
  const noteId = useId();
  const {
    pairs,
    isLoading,
    error,
    reload,
    busyId,
    busyAction,
    renamePair,
    dissolvePair,
    repairPair,
  } = useStereoPairs(onPairsChanged);
  const create = useStereoPairCreate();
  const { show: showToast } = useToast();
  const { show: showActionToast } = useActionToast("stereo");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dissolving, setDissolving] = useState<StereoPair | null>(null);

  /** Repair waits for the confirmation; from the create dialog its error belongs into that dialog */
  const [repairing, setRepairing] = useState<{ pair: StereoPair; inDialog: boolean } | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const dissolve = async (id: number) => {
    try {
      await dissolvePair(id);
    } catch (e) {
      showToast(failedAction(t, e, "stereo.failed.dissolve"), "error");
    }
  };
  const repair = async (id: number, inDialog: boolean) => {
    setDialogError(null);
    try {
      await repairPair(id);
      if (!inDialog) return;
      create.reset();
      setDialogOpen(false);
    } catch (e) {
      const message = failedAction(t, e, "stereo.failed.repair");
      // A toast would lie behind the open dialog and could not be used
      if (inDialog) setDialogError(message);
      else showToast(message, "error");
    }
  };

  const capable = devices.filter((d) => d.stereo_capable);
  const eligible = capable.filter((d) => d.stereo_ineligible_reason === null);
  const blocked = capable.filter((d) => d.stereo_ineligible_reason !== null);
  const notSetUp = capable.find((d) => !d.oct_provisioned);
  const running = create.phase === "running";

  // The operation runs in the hook, not in the dialog: closing the dialog shows the pair as "creating" here
  const request = create.request;
  const pendingPair: StereoPair | null =
    running && request
      ? {
          id: -1,
          name: request.name || request.defaultName,
          status: "creating",
          source: "oct",
          members: [
            {
              device_id: request.left_device_id,
              name: request.leftName,
              role: "LEFT",
              reachable: true,
            },
            {
              device_id: request.right_device_id,
              name: request.rightName,
              role: "RIGHT",
              reachable: true,
            },
          ],
          warnings: [],
        }
      : null;
  const listed = pendingPair
    ? pairs.filter((p) => !p.members.some((m) => m.device_id === request?.left_device_id))
    : pairs;
  const total = create.steps.length || 4;
  const done = create.steps.filter((s) => s.state === "done").length;

  // Finished while the dialog is closed: say so, the result is not lost.
  // The failed toast is shown once per failure, not on every re-render of the hook state.
  const failedToastShownRef = useRef(false);
  useEffect(() => {
    const ended = create.phase === "failed" || create.phase === "unknown";
    if (!ended) failedToastShownRef.current = false;
    if (dialogOpen) return;
    if (create.phase === "succeeded") {
      showToast(t("stereo.toast.created"), "success");
      create.reset();
    } else if (ended && !failedToastShownRef.current) {
      failedToastShownRef.current = true;
      showActionToast(
        t(create.phase === "failed" ? "stereo.toast.createFailed" : "stereo.toast.createUnknown"),
        "error",
        {
          action: {
            label: t("stereo.toast.details"),
            onClick: () => setDialogOpen(true),
          },
        }
      );
    }
  }, [create, dialogOpen, showActionToast, showToast, t]);

  // The pair list must show the result whether or not the dialog is still open
  const finished = create.phase !== "idle" && create.phase !== "running";
  useEffect(() => {
    if (finished) reload();
  }, [finished, reload]);

  const emptyKind = emptyKindOf(capable, eligible);
  const canCreate = eligible.length >= 2 && !running;

  const emptyTitle = {
    none: t("stereo.empty.none.title"),
    one: t("stereo.empty.one.title"),
    setup: t("stereo.empty.setup.title"),
    blocked: t("stereo.empty.blocked.title"),
    ready: t("stereo.empty.ready.title"),
  }[emptyKind];
  const emptyText = {
    none: t("stereo.empty.none.text"),
    one: t("stereo.empty.one.text", { name: capable[0]?.name }),
    setup: t("stereo.empty.setup.text"),
    blocked: t("stereo.empty.blocked.text"),
    ready: t("stereo.empty.ready.text", { count: eligible.length }),
  }[emptyKind];

  return (
    <section className="mr-section sp" aria-labelledby="sp-title" data-test="stereo-section">
      <div className="sp-head">
        <h2 id="sp-title" className="ui-h2" tabIndex={-1}>
          {t("stereo.title")}
        </h2>
        <button
          type="button"
          className="btn btn-outline sp-create"
          onClick={() => setDialogOpen(true)}
          disabled={!canCreate}
          aria-describedby={canCreate ? undefined : noteId}
        >
          {Icon.Plus(18)}
          <span>{t("stereo.create")}</span>
        </button>
      </div>
      <p className="sp-lead">{t("stereo.lead")}</p>
      {!canCreate && !isLoading && (
        <p id={noteId} className="sp-reason">
          {running ? t("stereo.createRunning") : t("stereo.createNeedTwo")}
        </p>
      )}

      {isLoading && listed.length === 0 && !pendingPair && (
        <Loading label={t("stereo.loading")} variant="page" />
      )}

      {error && !(isLoading && listed.length === 0) && (
        <LoadError
          variant="inline"
          title={listed.length === 0 ? t("stereo.errorLoading") : undefined}
          message={listed.length === 0 ? error : t("stereo.refreshFailed")}
          onRetry={reload}
        />
      )}

      {!isLoading && !error && listed.length === 0 && !pendingPair && (
        <div className="wz-status mr-info sp-empty" data-test={`stereo-empty-${emptyKind}`}>
          <span className="wz-icon" aria-hidden="true">
            {Icon.Info(24)}
          </span>
          <div className="wz-status-body">
            <h3 className="mr-info-title">{emptyTitle}</h3>
            <p>{emptyText}</p>
            {(emptyKind === "blocked" || emptyKind === "ready") && blocked.length > 0 && (
              <ul className="sp-blocked">
                {blocked.map((d) => (
                  <li key={d.device_id}>
                    {d.name}
                    <span className="ui-badge ui-badge--warning ui-badge--small">
                      {t(`stereo.reason.${d.stereo_ineligible_reason}`)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {notSetUp && emptyKind !== "ready" && (
              <Link className="btn btn-secondary sp-wizard" to={setupPath(notSetUp.device_id)}>
                {Icon.Wrench(18)}
                <span>{t("stereo.openWizard")}</span>
              </Link>
            )}
          </div>
        </div>
      )}

      {(listed.length > 0 || pendingPair) && (
        <div className="sp-list">
          {pendingPair && (
            <StereoPairCard
              pair={pendingPair}
              busy={null}
              progress={{ done, total }}
              onRename={() => Promise.resolve(pendingPair)}
              onDissolve={() => {}}
              onRepair={() => {}}
              onShowProgress={() => setDialogOpen(true)}
            />
          )}
          {listed.map((pair) => (
            <StereoPairCard
              key={pair.id}
              pair={pair}
              busy={busyId === pair.id ? busyAction : null}
              onRename={(name) => renamePair(pair.id, name)}
              onDissolve={() => setDissolving(pair)}
              onRepair={() => setRepairing({ pair, inDialog: false })}
            />
          ))}
        </div>
      )}

      <StereoPairCreateDialog
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          setDialogError(null);
        }}
        devices={devices}
        create={create}
        repairing={create.pair ? busyId === create.pair.id : false}
        repairError={dialogError}
        onRepair={(pair) => setRepairing({ pair, inDialog: true })}
      />

      <ConfirmDialog
        open={dissolving !== null}
        title={t("stereo.confirmDissolveTitle")}
        message={t("stereo.confirmDissolveMessage", {
          name: dissolving?.name,
          left: sideOf(dissolving, "LEFT"),
          right: sideOf(dissolving, "RIGHT"),
        })}
        confirmLabel={t("stereo.dissolve")}
        cancelLabel={t("common.cancel")}
        destructive
        onConfirm={() => {
          const id = dissolving?.id;
          setDissolving(null);
          if (id !== undefined) void dissolve(id);
        }}
        onCancel={() => setDissolving(null)}
      />

      <ConfirmDialog
        open={repairing !== null}
        title={t("stereo.confirmRepairTitle")}
        message={t("stereo.confirmRepairMessage", {
          name: repairing?.pair.name,
          left: sideOf(repairing?.pair ?? null, "LEFT"),
          right: sideOf(repairing?.pair ?? null, "RIGHT"),
        })}
        confirmLabel={t("stereo.repair")}
        cancelLabel={t("common.cancel")}
        destructive
        onConfirm={() => {
          const confirmed = repairing;
          setRepairing(null);
          if (confirmed) void repair(confirmed.pair.id, confirmed.inDialog);
        }}
        onCancel={() => setRepairing(null)}
      />
    </section>
  );
}
