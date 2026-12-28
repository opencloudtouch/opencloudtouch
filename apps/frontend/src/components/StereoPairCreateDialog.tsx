import { useEffect, useId, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { i18next } from "../i18n";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import type { Device } from "./DeviceSwiper";
import type { OperationStepKey, StereoPair } from "../api/stereoPairs";
import type { StereoPairCreate } from "../hooks/useStereoPairCreate";
import Modal from "./Modal";
import { setupPath } from "../utils/setupPath";
import { busyProps } from "../utils/busy";
import { PAIR_NAME_MAX, SideTile } from "./StereoPairCard";
import { Icon } from "./Icon";
import "./StereoPairCreateDialog.css";

const STEP_KEYS: OperationStepKey[] = ["preflight", "create_left", "create_right", "verify"];
/** Codes of checks that OCT makes before it changes anything on a speaker. */
const REFUSED_BEFORE_CHANGE = new Set([
  "stereo_pair_device_not_capable",
  "stereo_pair_device_not_provisioned",
  "stereo_pair_device_in_zone",
  "stereo_pair_device_in_pair",
]);

/** Only then may the dialog say that nothing was changed. */
function nothingChanged({ phase, error, steps }: StereoPairCreate): boolean {
  if (phase !== "failed" || !error) return false;
  if (REFUSED_BEFORE_CHANGE.has(error.code)) return true;
  const onlyChecked = steps.every((s) => s.key === "preflight" || s.state === "waiting");
  return error.code === "stereo_pair_device_unreachable" && onlyChecked;
}

/** Translated text of the result; the server's own text is never shown. */
function errorText(t: TFunction, code: string): string {
  const key = [`stereo.err.${code}`, `errors.api.${code}`].find((k) => i18next.exists(k));
  return t(key ?? "errors.api.unknown");
}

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
  /** why the last repair failed */
  repairError?: string | null;
  onRepair: (pair: StereoPair) => void;
}

function PickStep({
  candidates,
  selected,
  onToggle,
  descId,
  countId,
}: Readonly<{
  candidates: Device[];
  selected: Selection;
  onToggle: (id: string) => void;
  descId: string;
  countId: string;
}>) {
  const { t } = useTranslation();
  return (
    <fieldset className="sp-pick">
      <legend className="sp-pick-legend">
        <h3 className="ui-h3" tabIndex={-1} data-step-title>
          {t("stereo.dlg.pickLegend")}
        </h3>
      </legend>
      <p className="sp-reason">{t("stereo.dlg.pickHint")}</p>
      <div className="sp-pick-list">
        {candidates.map((d) => {
          const reason = d.stereo_ineligible_reason;
          const isSel = selected.includes(d.device_id);
          const full = selected.length >= 2 && !isSel;
          const blocked = reason !== null || full;
          const checkId = `${descId}-pick-${d.device_id}`;
          const reasonKey = reason && reason !== "not_capable" ? reason : null;
          return (
            <div
              key={d.device_id}
              className={`mr-dev${isSel ? " mr-dev--selected" : ""}${blocked ? " mr-dev--zone" : ""}`}
            >
              <input
                id={checkId}
                className="ui-check mr-dev-check sp-check"
                type="checkbox"
                checked={isSel}
                disabled={blocked}
                onChange={() => onToggle(d.device_id)}
                aria-describedby={`${checkId}-info ${countId}`}
              />
              <div className="mr-dev-main">
                <label className="mr-dev-name" htmlFor={checkId}>
                  {d.name}
                </label>
                <span className="mr-dev-model">{d.model}</span>
                <div className="mr-dev-badges" id={`${checkId}-info`}>
                  {reasonKey && (
                    <span className="ui-badge ui-badge--warning ui-badge--small">
                      <span className="ui-badge-icon" aria-hidden="true">
                        {reasonKey === "offline" ? Icon.WifiOff(14) : Icon.Alert(14)}
                      </span>
                      {t(`stereo.reason.${reasonKey}`)}
                    </span>
                  )}
                </div>
              </div>
              {reason === "not_provisioned" && (
                <Link
                  className="btn btn-outline btn-sm sp-wizard-link"
                  to={setupPath(d.device_id)}
                  aria-label={t("stereo.openWizardNamed", { name: d.name })}
                >
                  {t("stereo.openWizard")}
                </Link>
              )}
            </div>
          );
        })}
      </div>
      <output id={countId} className="sp-count">
        {t("stereo.dlg.pickCount", { count: selected.length })}
      </output>
    </fieldset>
  );
}

function SidesStep({
  left,
  right,
  name,
  onNameChange,
  defaultName,
  onSwap,
  nameId,
}: Readonly<{
  left: Device;
  right: Device;
  name: string;
  onNameChange: (name: string) => void;
  defaultName: string;
  onSwap: () => void;
  nameId: string;
}>) {
  const { t } = useTranslation();
  const mismatch = firmwareMismatch(left, right);
  return (
    <>
      <div className="sp-sides">
        <h3 className="ui-h3" tabIndex={-1} data-step-title>
          {t("stereo.dlg.sidesTitle")}
        </h3>
        <p className="sp-reason">{t("stereo.dlg.sidesHint")}</p>
      </div>
      <div className="sp-slots">
        {[
          { role: "LEFT" as const, dev: left },
          { role: "RIGHT" as const, dev: right },
        ].map(({ role, dev }, i) => (
          <div key={role} className={`sp-slot${i === 1 ? " sp-slot--right" : ""}`}>
            <div className="sp-slot-head">
              <SideTile role={role} />
              <span className="sp-slot-label">
                {role === "LEFT" ? t("stereo.left") : t("stereo.right")}
              </span>
            </div>
            <span className="sp-slot-name">{dev.name}</span>
            <span className="mr-dev-model">{dev.model}</span>
          </div>
        ))}
        <button type="button" className="btn btn-secondary sp-swap" onClick={onSwap}>
          <span className="sp-swap-icon" aria-hidden="true">
            {Icon.ArrowLeftRight(18)}
          </span>
          <span>{t("stereo.dlg.swap")}</span>
        </button>
      </div>
      <div className="wz-status mr-info">
        <span className="wz-icon" aria-hidden="true">
          {Icon.Info(22)}
        </span>
        <div className="wz-status-body">
          <p>{t("stereo.dlg.masterHint")}</p>
        </div>
      </div>
      {mismatch && (
        <output className="wz-status wz-status--warning">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert(22)}
          </span>
          <div className="wz-status-body">
            <p>{t("stereo.dlg.firmwareWarn", { left: left.firmware, right: right.firmware })}</p>
          </div>
        </output>
      )}
      <div className="ui-field">
        <label htmlFor={nameId} className="ui-label">
          {t("stereo.dlg.nameLabel")}
        </label>
        <input
          id={nameId}
          className="ui-input"
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder={defaultName}
          maxLength={PAIR_NAME_MAX}
          autoComplete="off"
        />
        <p className="ui-field-hint">{t("stereo.dlg.nameHint", { name: defaultName })}</p>
      </div>
    </>
  );
}

function RunningPanel({ create }: Readonly<{ create: StereoPairCreate }>) {
  const { t } = useTranslation();
  const doneCount = create.steps.filter((s) => s.state === "done").length;
  const current = create.steps.find((s) => s.state === "running");
  return (
    <>
      <div className="sp-run-head">
        <h3 className="ui-h3" tabIndex={-1} data-step-title>
          {t("stereo.dlg.runningTitle")}
        </h3>
        <p className="sp-reason">
          {t("stereo.dlg.runningHint")} {t("stereo.duration")}
        </p>
      </div>
      <progress
        className="sp-bar"
        aria-label={t("stereo.dlg.runningTitle")}
        max={STEP_KEYS.length}
        value={doneCount}
      />
      <output className="visually-hidden">
        {current
          ? t("stereo.dlg.stepAnn", {
              n: STEP_KEYS.indexOf(current.key) + 1,
              label: t(`stereo.step.${current.key}`),
            })
          : ""}
      </output>
    </>
  );
}

function SucceededPanel({ create }: Readonly<{ create: StereoPairCreate }>) {
  const { t } = useTranslation();
  return (
    <output className="wz-status wz-status--success">
      <span className="wz-icon" aria-hidden="true">
        {Icon.CircleCheck(24)}
      </span>
      <div className="wz-status-body">
        <h3 className="wz-status-title">
          {t("stereo.dlg.successTitle", {
            name: create.pair?.name ?? create.request?.defaultName,
          })}
        </h3>
        <p>
          {t("stereo.dlg.successText", {
            left: create.request?.leftName,
            right: create.request?.rightName,
          })}
        </p>
      </div>
    </output>
  );
}

/** The operation did not succeed, or its result did not arrive. */
function FailedPanel({
  create,
  degraded,
  repairError,
}: Readonly<{ create: StereoPairCreate; degraded: boolean; repairError?: string | null }>) {
  const { t } = useTranslation();
  const warning = degraded || create.phase === "unknown";
  let title = t("stereo.dlg.failedTitle");
  if (degraded) title = t("stereo.degradedTitle");
  else if (create.phase === "unknown") title = t("stereo.dlg.unknownTitle");
  return (
    <div
      className={`wz-status ${warning ? "wz-status--warning" : "wz-status--error"}`}
      role="alert"
    >
      <span className="wz-icon" aria-hidden="true">
        {warning ? Icon.Alert(24) : Icon.CircleX(24)}
      </span>
      <div className="wz-status-body">
        <h3 className="wz-status-title">{title}</h3>
        {create.error && <p>{errorText(t, create.error.code)}</p>}
        {degraded && <p>{t("stereo.dlg.degradedText")}</p>}
        {nothingChanged(create) && <p>{t("stereo.dlg.failedNothing")}</p>}
        {create.error && (
          <p className="sp-code">{t("stereo.dlg.failedCode", { code: create.error.code })}</p>
        )}
        {repairError && (
          <p className="ui-field-error">
            {Icon.CircleX(16)}
            <span>{repairError}</span>
          </p>
        )}
      </div>
    </div>
  );
}

function RunStep({
  create,
  degraded,
  repairError,
}: Readonly<{ create: StereoPairCreate; degraded: boolean; repairError?: string | null }>) {
  const { t } = useTranslation();
  // Only what happened: no line for a step that has not run, and none that "runs" without news
  const steps = create.steps.filter(
    (s) => s.state !== "waiting" && !(s.state === "running" && create.phase === "unknown")
  );
  return (
    <div className="sp-run">
      {create.phase === "running" && <RunningPanel create={create} />}
      {create.phase === "succeeded" && <SucceededPanel create={create} />}
      {(create.phase === "failed" || create.phase === "unknown") && (
        <FailedPanel create={create} degraded={degraded} repairError={repairError} />
      )}

      {steps.length > 0 && (
        <ol className="sp-ops" aria-label={t("stereo.dlg.stepsLabel")}>
          {steps.map((s) => (
            <li key={s.key} className={`sp-op sp-op--${s.state}`}>
              <span className="sp-op-icon" aria-hidden="true">
                {s.state === "running" && Icon.Clock(22)}
                {s.state === "done" && Icon.CircleCheck(22)}
                {s.state === "failed" && Icon.CircleX(22)}
              </span>
              <span className="sp-op-text">
                <span className="sp-op-label">{t(`stereo.step.${s.key}`)}</span>
                <span className="sp-op-state">{t(`stereo.stepState.${s.state}`)}</span>
              </span>
            </li>
          ))}
        </ol>
      )}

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
  onRepair: (pair: StereoPair) => void;
  onStart: () => void;
  onBackToSides: () => void;
  onCloseAndRestart: () => void;
}>) {
  const { t } = useTranslation();
  const pair = create.pair;
  return (
    <>
      <button type="button" className="btn btn-secondary" onClick={onCloseAndRestart}>
        {t("common.close")}
      </button>
      {degraded && pair ? (
        <button
          type="button"
          className="btn btn-primary"
          {...busyProps(repairing)}
          onClick={() => {
            if (!repairing) onRepair(pair);
          }}
          data-autofocus
        >
          {repairing ? <span className="ui-spin">{Icon.Loader(18)}</span> : Icon.Wrench(18)}
          <span>{repairing ? t("stereo.repairing") : t("stereo.repair")}</span>
        </button>
      ) : (
        <>
          <button type="button" className="btn btn-secondary" onClick={onBackToSides}>
            {t("stereo.dlg.back")}
          </button>
          <button type="button" className="btn btn-primary" onClick={onStart} data-autofocus>
            {Icon.RefreshCw(18)}
            <span>{t("stereo.dlg.retry")}</span>
          </button>
        </>
      )}
    </>
  );
}

function StepLine({ step, descId }: Readonly<{ step: 1 | 2 | 3; descId: string }>) {
  const { t } = useTranslation();
  const stepLabels = {
    1: t("stereo.dlg.step1"),
    2: t("stereo.dlg.step2"),
    3: t("stereo.dlg.step3"),
  };
  return (
    <div className="sp-stepline">
      <p id={descId} className="sp-stepline-text">
        <span className="sp-stepline-num">{t("stereo.dlg.stepOf", { current: step })}</span>
        <span aria-hidden="true"> · </span>
        <span>{stepLabels[step]}</span>
      </p>
      <div className="sp-stepline-bar" aria-hidden="true">
        {[1, 2, 3].map((n) => (
          <span
            key={n}
            className={n <= step ? "sp-stepline-seg sp-stepline-seg--on" : "sp-stepline-seg"}
          />
        ))}
      </div>
    </div>
  );
}

export default function StereoPairCreateDialog({
  open,
  onClose,
  devices,
  create,
  repairing,
  repairError,
  onRepair,
}: Readonly<Props>) {
  const { t } = useTranslation();
  const titleId = useId();
  const descId = useId();
  const nameId = useId();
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

  // After a step change the button that was pressed is gone. The focus goes to the title of the new
  // step, so nothing of its content is skipped; a result has one next action, which gets it.
  const view = step === 3 ? create.phase : `step${step}`;
  const shownViewRef = useRef<string | null>(null);
  useEffect(() => {
    const changed = shownViewRef.current !== null && shownViewRef.current !== view;
    shownViewRef.current = open ? view : null;
    if (!open || !changed) return; // on opening Modal places the focus
    const dialog = bodyRef.current?.closest("dialog");
    dialog?.querySelector<HTMLElement>("[data-autofocus], [data-step-title]")?.focus();
  }, [open, view]);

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

  const closeLabel = t(create.phase === "running" ? "stereo.background" : "common.close");

  return (
    <Modal open={open} onClose={onClose} size="lg" labelledBy={titleId} describedBy={descId}>
      <div className="dlg-head">
        <h2 id={titleId} className="dlg-title">
          {t("stereo.create")}
        </h2>
        <button
          type="button"
          className="btn btn-ghost btn-icon dlg-close"
          onClick={onClose}
          title={closeLabel}
          aria-label={closeLabel}
        >
          {Icon.X(22)}
        </button>
      </div>

      <StepLine step={step} descId={descId} />

      <div className="dlg-body sp-body" ref={bodyRef}>
        {step === 1 && (
          <PickStep
            candidates={candidates}
            selected={selected}
            onToggle={toggle}
            descId={descId}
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
            nameId={nameId}
          />
        )}
        {step === 3 && <RunStep create={create} degraded={degraded} repairError={repairError} />}
      </div>

      <div className="dlg-actions">
        {step === 1 && (
          <>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              {t("common.cancel")}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={selected.length < 2}
              onClick={() => setLocalStep(2)}
            >
              {t("stereo.dlg.next")}
            </button>
          </>
        )}
        {step === 2 && (
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setLocalStep(1)}>
              {t("stereo.dlg.back")}
            </button>
            <button type="button" className="btn btn-primary" onClick={start}>
              {Icon.Plus(18)}
              <span>{t("stereo.create")}</span>
            </button>
          </>
        )}
        {step === 3 && create.phase === "running" && (
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t("stereo.background")}
          </button>
        )}
        {step === 3 && create.phase === "succeeded" && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={closeAndRestart}
            data-autofocus
          >
            {t("stereo.dlg.done")}
          </button>
        )}
        {step === 3 && create.phase === "unknown" && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={closeAndRestart}
            data-autofocus
          >
            {t("common.close")}
          </button>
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
      </div>
    </Modal>
  );
}
