import { useEffect, useId, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import type { Device } from "./DeviceSwiper";
import type { IneligibleReason, OperationStepKey } from "../api/stereoPairs";
import type { StereoPairCreate } from "../hooks/useStereoPairCreate";
import {
  Alert,
  Badge,
  Button,
  DialogActions,
  DialogHeader,
  Field,
  Modal,
  ProgressBar,
  ResultCard,
  SelectableCard,
  SelectableCardGroup,
  StatusList,
  Stepper,
  TextInput,
  type StatusItemState,
  type StepStatus,
} from "../ui";
import { SideTile } from "./StereoPairCard";
import { Icon } from "./Icon";
import "./StereoPairCreateDialog.css";

const STEP_KEYS: OperationStepKey[] = ["preflight", "create_left", "create_right", "verify"];

type Selection = string[]; // [left, right]

function toggleSelection(s: Selection, id: string): Selection {
  if (s.includes(id)) return s.filter((x) => x !== id);
  return s.length < 2 ? [...s, id] : s;
}

function swapSelection(s: Selection): Selection {
  const [first, second] = s;
  return first !== undefined && second !== undefined ? [second, first] : s;
}

function pairDefaultName(t: TFunction, left?: Device, right?: Device): string {
  if (!left || !right) return "";
  return t("stereo.defaultName", { left: left.name, right: right.name });
}

function firmwareMismatch(left?: Device, right?: Device): boolean {
  return !!left?.firmware && !!right?.firmware && left.firmware !== right.firmware;
}

interface Props {
  open: boolean;
  /** hides the dialog; a running operation keeps running (the section shows the pair as "creating") */
  onClose: () => void;
  devices: Device[];
  create: StereoPairCreate;
  repairing: boolean;
  onRepair: (pairId: number) => void;
}

function PickStep({
  candidates,
  selected,
  onToggle,
  baseId,
  countId,
}: Readonly<{
  candidates: Device[];
  selected: Selection;
  onToggle: (id: string) => void;
  baseId: string;
  countId: string;
}>) {
  const { t } = useTranslation();
  const needsSetup = candidates.some((d) => d.stereo_ineligible_reason === "not_provisioned");
  return (
    <>
      <SelectableCardGroup legend={t("stereo.dlg.pickLegend")}>
        {candidates.map((d) => {
          const reason = d.stereo_ineligible_reason;
          const isSel = selected.includes(d.device_id);
          const full = selected.length >= 2 && !isSel;
          const blocked = reason !== null || full;
          const nameId = `${baseId}-pick-${d.device_id}`;
          const reasonKey: Exclude<IneligibleReason, null | "not_capable"> | null =
            reason && reason !== "not_capable" ? reason : null;
          return (
            <SelectableCard
              key={d.device_id}
              checked={isSel}
              disabled={blocked}
              onChange={() => onToggle(d.device_id)}
              aria-labelledby={nameId}
              aria-describedby={countId}
              label={<span id={nameId}>{d.name}</span>}
              meta={d.model}
              reason={reasonKey ? t(`stereo.reason.${reasonKey}`) : undefined}
              reasonIcon={reasonKey === "offline" ? Icon.WifiOff(14) : undefined}
            />
          );
        })}
      </SelectableCardGroup>
      <p className="sp-reason">{t("stereo.dlg.pickHint")}</p>
      {needsSetup && (
        <Link className="btn btn-secondary sp-wizard-link" to="/setup">
          {Icon.Wrench(18)}
          <span>{t("stereo.openWizard")}</span>
        </Link>
      )}
      <output id={countId} className="sp-count">
        {t("stereo.dlg.pickCount", { count: selected.length })}
      </output>
    </>
  );
}

function SidesStep({
  left,
  right,
  name,
  onNameChange,
  defaultName,
  onSwap,
}: Readonly<{
  left: Device;
  right: Device;
  name: string;
  onNameChange: (name: string) => void;
  defaultName: string;
  onSwap: () => void;
}>) {
  const { t } = useTranslation();
  const mismatch = firmwareMismatch(left, right);
  return (
    <>
      <div className="sp-sides">
        <h3 className="ui-h3">{t("stereo.dlg.sidesTitle")}</h3>
        <p className="sp-reason">{t("stereo.dlg.sidesHint")}</p>
      </div>
      <div className="sp-slots">
        {[
          { role: "LEFT" as const, dev: left },
          { role: "RIGHT" as const, dev: right },
        ].map(({ role, dev }) => (
          <div key={role} className="sp-slot">
            <SideTile role={role} />
            <div className="sp-slot-body">
              <span className="sp-slot-label">
                {role === "LEFT" ? t("stereo.left") : t("stereo.right")}
              </span>
              <span className="sp-slot-name">{dev.name}</span>
              <span className="sp-slot-meta">{dev.model}</span>
              {role === "LEFT" && (
                <span className="sp-slot-badge">
                  <Badge variant="info" size="small" icon={Icon.Star(14)}>
                    {t("stereo.master")}
                  </Badge>
                </span>
              )}
            </div>
          </div>
        ))}
        <Button
          variant="secondary"
          icon={Icon.ArrowLeftRight(18)}
          className="sp-swap"
          onClick={onSwap}
        >
          {t("stereo.dlg.swap")}
        </Button>
      </div>
      <Alert emphasis="calm">{t("stereo.dlg.masterHint")}</Alert>
      {mismatch && (
        <Alert variant="warning" emphasis="calm">
          {t("stereo.dlg.firmwareWarn", { left: left.firmware, right: right.firmware })}
        </Alert>
      )}
      <Field
        label={t("stereo.dlg.nameLabel")}
        hint={t("stereo.dlg.nameHint", { name: defaultName })}
      >
        <TextInput
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder={defaultName}
          maxLength={40}
          autoComplete="off"
        />
      </Field>
    </>
  );
}

function RunStep({ create, degraded }: Readonly<{ create: StereoPairCreate; degraded: boolean }>) {
  const { t } = useTranslation();
  const doneCount = create.steps.filter((s) => s.state === "done").length;
  const failed = create.phase === "failed";
  const items = create.steps.map((s) => {
    let status: StatusItemState = "pending";
    if (s.state === "running" || s.state === "done" || s.state === "failed") status = s.state;
    // after a failure the steps that never ran are skipped, not "waiting"
    else if (failed) status = "skipped";
    return { id: s.key, label: t(`stereo.step.${s.key}`), status };
  });
  const stateLabels = {
    pending: t("stereo.stepState.waiting"),
    running: t("stereo.stepState.running"),
    done: t("stereo.stepState.done"),
    skipped: t("stereo.stepState.skipped"),
    failed: t("stereo.stepState.failed"),
  };
  const errorText = create.error
    ? t(`stereo.err.${create.error.code}`, { defaultValue: create.error.message })
    : "";
  return (
    <div className="sp-run">
      {create.phase === "running" && (
        <>
          <div className="sp-run-head">
            <h3 className="ui-h3">{t("stereo.dlg.runningTitle")}</h3>
            <p className="sp-reason">{t("stereo.dlg.runningHint")}</p>
          </div>
          <ProgressBar
            label={t("stereo.dlg.runningTitle")}
            max={STEP_KEYS.length}
            value={doneCount}
          />
        </>
      )}
      {create.phase === "succeeded" && (
        <ResultCard
          tone="success"
          title={t("stereo.dlg.successTitle", {
            name: create.pair?.name ?? create.request?.defaultName,
          })}
          message={t("stereo.dlg.successText", {
            left: create.request?.leftName,
            right: create.request?.rightName,
          })}
        />
      )}
      {failed && (
        <ResultCard
          tone={degraded ? "warning" : "error"}
          role="alert"
          title={degraded ? t("stereo.degradedTitle") : t("stereo.dlg.failedTitle")}
          message={errorText}
        >
          <p className="sp-reason">
            {degraded ? t("stereo.dlg.degradedText") : t("stereo.dlg.failedNothing")}
          </p>
          {create.error && (
            <p className="sp-code">{t("stereo.dlg.failedCode", { code: create.error.code })}</p>
          )}
        </ResultCard>
      )}

      <StatusList aria-label={t("stereo.dlg.stepsLabel")} items={items} stateLabels={stateLabels} />

      {create.phase === "running" && <p className="sp-reason">{t("stereo.dlg.backgroundHint")}</p>}
    </div>
  );
}

function FailedActions({
  create,
  degraded,
  repairing,
  onRepair,
  onStart,
  onBackToSides,
  onCloseAndRestart,
}: Readonly<{
  create: StereoPairCreate;
  degraded: boolean;
  repairing: boolean;
  onRepair: (pairId: number) => void;
  onStart: () => void;
  onBackToSides: () => void;
  onCloseAndRestart: () => void;
}>) {
  const { t } = useTranslation();
  const pair = create.pair;
  return (
    <DialogActions divided>
      <Button variant="secondary" onClick={onCloseAndRestart}>
        {t("common.close")}
      </Button>
      {degraded && pair ? (
        <Button
          icon={Icon.Wrench(18)}
          busy={repairing}
          onClick={() => onRepair(pair.id)}
          data-autofocus
        >
          {repairing ? t("stereo.repairing") : t("stereo.repair")}
        </Button>
      ) : (
        <>
          <Button variant="secondary" onClick={onBackToSides}>
            {t("stereo.dlg.back")}
          </Button>
          <Button icon={Icon.RefreshCw(18)} onClick={onStart} data-autofocus>
            {t("stereo.dlg.retry")}
          </Button>
        </>
      )}
    </DialogActions>
  );
}

export default function StereoPairCreateDialog({
  open,
  onClose,
  devices,
  create,
  repairing,
  onRepair,
}: Readonly<Props>) {
  const { t } = useTranslation();
  const titleId = useId();
  const descId = useId();
  const baseId = useId();
  const countId = useId();
  const [localStep, setLocalStep] = useState<1 | 2>(1);
  const [selected, setSelected] = useState<Selection>([]);
  const [name, setName] = useState("");
  const bodyRef = useRef<HTMLDivElement>(null);

  const candidates = devices.filter((d) => d.stereo_capable);
  const byId = (id: string) => devices.find((d) => d.device_id === id);
  const left = byId(selected[0] ?? "");
  const right = byId(selected[1] ?? "");
  const defaultName = pairDefaultName(t, left, right);

  const running = create.phase !== "idle";
  const step: 1 | 2 | 3 = running ? 3 : localStep;

  // The buttons of the old step are gone after a step change: move focus to the primary action of the new one
  // (Modal only focuses [data-autofocus] when it opens). Step 1 has none enabled, focus then stays on the close button.
  useEffect(() => {
    if (!open) return;
    bodyRef.current
      ?.closest("dialog")
      ?.querySelector<HTMLElement>("[data-autofocus]:not([disabled])")
      ?.focus();
  }, [open, step, create.phase]);

  const toggle = (id: string) => setSelected((s) => toggleSelection(s, id));
  const start = () => {
    if (!left || !right) return;
    create.start({
      left_device_id: left.device_id,
      right_device_id: right.device_id,
      name: name.trim() || undefined,
      leftName: left.name,
      rightName: right.name,
      defaultName,
    });
  };
  const restart = () => {
    create.reset();
    setLocalStep(1);
    setSelected([]);
    setName("");
  };
  const closeAndRestart = () => {
    onClose();
    restart();
  };
  const backToSides = () => {
    create.reset();
    setLocalStep(2);
  };
  const degraded = create.phase === "failed" && create.pair?.status === "degraded";

  const stepLabels = [t("stereo.dlg.step1"), t("stereo.dlg.step2"), t("stereo.dlg.step3")];
  const stepText = `${t("stereo.dlg.stepOf", { current: step })} · ${stepLabels[step - 1]}`;
  const stepperSteps = stepLabels.map((label, i): { label: string; status: StepStatus } => {
    const n = i + 1;
    let status: StepStatus = "pending";
    if (n < step) status = "completed";
    else if (n === step) status = create.phase === "failed" ? "error" : "current";
    return { label, status };
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      sheet
      labelledBy={titleId}
      describedBy={descId}
      closeOnBackdrop={false}
    >
      <DialogHeader
        titleId={titleId}
        title={t("stereo.create")}
        divided
        onClose={onClose}
        closeLabel={create.phase === "running" ? t("stereo.background") : t("common.close")}
      />

      <div className="sp-stepper">
        <p id={descId} className="visually-hidden">
          {stepText}
        </p>
        <Stepper
          aria-label={t("stereo.dlg.progressLabel")}
          steps={stepperSteps}
          compactText={stepText}
          statusText={{
            pending: t("stereo.dlg.stepStatus.pending"),
            current: t("stereo.dlg.stepStatus.current"),
            completed: t("stereo.dlg.stepStatus.completed"),
            skipped: t("stereo.dlg.stepStatus.skipped"),
            error: t("stereo.dlg.stepStatus.error"),
          }}
        />
      </div>

      <div className="dlg-body sp-body" ref={bodyRef}>
        {step === 1 && (
          <PickStep
            candidates={candidates}
            selected={selected}
            onToggle={toggle}
            baseId={baseId}
            countId={countId}
          />
        )}
        {step === 2 && left && right && (
          <SidesStep
            left={left}
            right={right}
            name={name}
            onNameChange={setName}
            defaultName={defaultName}
            onSwap={() => setSelected(swapSelection)}
          />
        )}
        {step === 3 && <RunStep create={create} degraded={degraded} />}
      </div>

      {step === 1 && (
        <DialogActions
          divided
          cancel={
            <Button variant="secondary" onClick={onClose}>
              {t("common.cancel")}
            </Button>
          }
          primary={
            <Button disabled={selected.length < 2} onClick={() => setLocalStep(2)}>
              {t("stereo.dlg.next")}
            </Button>
          }
        />
      )}
      {step === 2 && (
        <DialogActions
          divided
          start={
            <Button variant="secondary" onClick={() => setLocalStep(1)}>
              {t("stereo.dlg.back")}
            </Button>
          }
          primary={
            <Button icon={Icon.Plus(18)} onClick={start} data-autofocus>
              {t("stereo.create")}
            </Button>
          }
        />
      )}
      {step === 3 && create.phase === "running" && (
        <DialogActions
          divided
          cancel={
            <Button variant="secondary" onClick={onClose} data-autofocus>
              {t("stereo.background")}
            </Button>
          }
        />
      )}
      {step === 3 && create.phase === "succeeded" && (
        <DialogActions
          divided
          primary={
            <Button onClick={closeAndRestart} data-autofocus>
              {t("stereo.dlg.done")}
            </Button>
          }
        />
      )}
      {step === 3 && create.phase === "failed" && (
        <FailedActions
          create={create}
          degraded={degraded}
          repairing={repairing}
          onRepair={onRepair}
          onStart={start}
          onBackToSides={backToSides}
          onCloseAndRestart={closeAndRestart}
        />
      )}
    </Modal>
  );
}
