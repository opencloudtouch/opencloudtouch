import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import type { Device } from "./DeviceSwiper";
import type { StereoPair } from "../api/stereoPairs";
import { useStereoPairs } from "../hooks/useStereoPairs";
import { useStereoPairCreate } from "../hooks/useStereoPairCreate";
import { useToast } from "../contexts/ToastContext";
import { userErrorMessage } from "../utils/errorMessages";
import StereoPairCard from "./StereoPairCard";
import StereoPairCreateDialog from "./StereoPairCreateDialog";
import ConfirmDialog from "./ConfirmDialog";
import { Button, StateBox } from "../ui";
import { Icon } from "./Icon";
import "./StereoPairSection.css";

type EmptyKind = "none" | "one" | "setup" | "ready";

export default function StereoPairSection({
  devices,
  onPairsChanged,
}: Readonly<{ devices: Device[]; onPairsChanged?: () => void }>) {
  const { t } = useTranslation();
  const noteId = useId();
  const { pairs, isLoading, error, reload, busyId, renamePair, dissolvePair, repairPair } =
    useStereoPairs(onPairsChanged);
  const create = useStereoPairCreate();
  const { show: showToast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dissolving, setDissolving] = useState<StereoPair | null>(null);

  // A failed action rejects in the hook: tell the user instead of leaving it unhandled
  const act = (action: () => Promise<void>) => {
    action().catch((e: unknown) => showToast(userErrorMessage(e), "error"));
  };

  const capable = devices.filter((d) => d.stereo_capable);
  const eligible = capable.filter((d) => d.stereo_ineligible_reason === null);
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
    if (create.phase !== "failed") failedToastShownRef.current = false;
    if (dialogOpen) return;
    if (create.phase === "succeeded") {
      showToast(t("stereo.toast.created"), "success");
      create.reset();
    } else if (create.phase === "failed" && !failedToastShownRef.current) {
      failedToastShownRef.current = true;
      showToast(t("stereo.toast.createFailed"), "error", {
        persistent: true,
        action: {
          label: t("stereo.toast.details"),
          onClick: () => setDialogOpen(true),
        },
      });
    }
  }, [create, dialogOpen, showToast, t]);

  // The pair list must show the result whether or not the dialog is still open
  const finished = create.phase === "succeeded" || create.phase === "failed";
  useEffect(() => {
    if (finished) reload();
  }, [finished, reload]);

  let emptyKind: EmptyKind = "ready";
  if (capable.length === 0) emptyKind = "none";
  else if (capable.length === 1) emptyKind = "one";
  else if (capable.every((d) => !d.oct_provisioned)) emptyKind = "setup";
  const canCreate = eligible.length >= 2 && !running;

  const emptyTitle = t(`stereo.empty.${emptyKind}.title`);
  const emptyText = t(`stereo.empty.${emptyKind}.text`, {
    name: capable[0]?.name,
    count: capable.length,
  });

  return (
    <section className="mr-section sp" aria-labelledby="sp-title" data-test="stereo-section">
      <div className="sp-head">
        <h2 id="sp-title" className="ui-h2">
          {t("stereo.title")}
        </h2>
        <Button
          icon={Icon.Plus(18)}
          className="sp-create"
          onClick={() => setDialogOpen(true)}
          disabled={!canCreate}
          aria-describedby={canCreate ? undefined : noteId}
        >
          {t("stereo.create")}
        </Button>
      </div>
      <p className="sp-lead">{t("stereo.lead")}</p>
      {!canCreate && !isLoading && (
        <p id={noteId} className="sp-reason">
          {running ? t("stereo.createRunning") : t("stereo.createNeedTwo")}
        </p>
      )}

      {isLoading && listed.length === 0 && !pendingPair && (
        <StateBox variant="loading" compact headingLevel={3} title={t("stereo.loading")} />
      )}

      {error && listed.length === 0 && !pendingPair && (
        <StateBox
          variant="error"
          compact
          headingLevel={3}
          title={t("stereo.errorLoading")}
          actions={
            <Button variant="secondary" icon={Icon.RefreshCw(18)} onClick={reload}>
              {t("stereo.retry")}
            </Button>
          }
        >
          {error}
        </StateBox>
      )}

      {!isLoading && !error && listed.length === 0 && !pendingPair && (
        <div className="sp-empty" data-test={`stereo-empty-${emptyKind}`}>
          <StateBox
            variant="empty"
            compact
            headingLevel={3}
            icon={Icon.Speaker(24)}
            title={emptyTitle}
            actions={
              emptyKind === "setup" || (emptyKind === "one" && !capable[0]?.oct_provisioned) ? (
                <Link className="btn btn-secondary" to="/setup">
                  {Icon.Wrench(18)}
                  <span>{t("stereo.openWizard")}</span>
                </Link>
              ) : undefined
            }
          >
            {emptyText}
          </StateBox>
        </div>
      )}

      {(listed.length > 0 || pendingPair) && (
        <div className="sp-list">
          {pendingPair && (
            <StereoPairCard
              pair={pendingPair}
              busy={false}
              progress={{ done, total }}
              onRename={() => {}}
              onDissolve={() => {}}
              onRepair={() => {}}
              onShowProgress={() => setDialogOpen(true)}
            />
          )}
          {listed.map((pair) => (
            <StereoPairCard
              key={pair.id}
              pair={pair}
              busy={busyId === pair.id}
              onRename={(name) => act(() => renamePair(pair.id, name))}
              onDissolve={() => setDissolving(pair)}
              onRepair={() => act(() => repairPair(pair.id))}
            />
          ))}
        </div>
      )}

      <StereoPairCreateDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        devices={devices}
        create={create}
        repairing={create.pair ? busyId === create.pair.id : false}
        onRepair={(id) =>
          act(async () => {
            await repairPair(id);
            create.reset();
            setDialogOpen(false);
          })
        }
      />

      <ConfirmDialog
        open={dissolving !== null}
        title={t("stereo.confirmDissolveTitle")}
        message={t("stereo.confirmDissolveMessage", {
          name: dissolving?.name,
          left: dissolving?.members.find((m) => m.role === "LEFT")?.name,
          right: dissolving?.members.find((m) => m.role === "RIGHT")?.name,
        })}
        confirmLabel={t("stereo.dissolve")}
        cancelLabel={t("common.cancel")}
        destructive
        onConfirm={() => {
          const id = dissolving?.id;
          setDissolving(null);
          if (id !== undefined) act(() => dissolvePair(id));
        }}
        onCancel={() => setDissolving(null)}
      />
    </section>
  );
}
