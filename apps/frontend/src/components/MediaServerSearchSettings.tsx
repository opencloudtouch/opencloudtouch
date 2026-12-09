import { useEffect, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";
import type { DlnaRetestResult, DlnaSearchSetting } from "../api/dlna";
import {
  useRescanSearchSettings,
  useRetestSearch,
  useSearchSettings,
  useSetSearchEnabled,
} from "../hooks/useDlna";
import { formatDay } from "../utils/formatDay";
import "./MediaServerSearchSettings.css";

const TONE = {
  ok: "ok",
  autoSlow: "warn",
  autoError: "warn",
  runtime: "warn",
  userOnFailed: "warn",
  userOff: "muted",
  unsupported: "muted",
  untested: "info",
} as const;
const STATUS_ICON = { ok: Icon.Check, warn: Icon.Alert, info: Icon.Info, muted: Icon.Ban };
const STEPS = [
  ["dc:title", "title"],
  ["upnp:album", "album"],
  ["upnp:artist", "artist"],
] as const;
const OUTCOME_TAIL = { switched_on: "passedOn", kept: "kept", unchanged: "", failed: "" } as const;

type Retest = { running: true } | { running: false; answer: DlnaRetestResult | null };

const NO_LINE = { line: "", warn: true };

function describeResult(
  t: TFunction,
  answer: DlnaRetestResult | null,
  seconds: number | null | undefined
) {
  const failedStep = answer?.steps.find((s) => s.result !== "passed");
  if (!answer || (answer.outcome === "failed" && !failedStep)) {
    return { line: t("settings.dlnaServers.result.failed"), warn: true };
  }
  if (failedStep?.result === "slow") {
    return { line: t("settings.dlnaServers.result.slow", { seconds }), warn: true };
  }
  if (failedStep) {
    const code = answer.setting.error_code ?? "";
    return { line: t("settings.dlnaServers.result.error", { code }), warn: true };
  }
  const tail = OUTCOME_TAIL[answer.outcome];
  const titleSeconds = answer.steps.find((s) => s.field === "dc:title")?.seconds ?? 0;
  const line = [
    t("settings.dlnaServers.result.passed", { seconds: Math.round(titleSeconds * 10) / 10 }),
    tail && t(`settings.dlnaServers.result.${tail}`),
  ]
    .filter(Boolean)
    .join(" ");
  return { line, warn: false };
}

function stepStateOf(
  running: boolean,
  answer: DlnaRetestResult | null,
  field: string,
  index: number
) {
  if (running) return index === 0 ? "run" : "wait";
  const step = answer?.steps.find((s) => s.field === field);
  if (!step) return "wait";
  return step.result === "passed" ? "done" : "fail";
}

function RetestButton({
  name,
  running,
  onClick,
}: Readonly<{ name: string; running: boolean; onClick: () => void }>) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className="btn btn-secondary btn-sm"
      aria-busy={running}
      aria-disabled={running}
      aria-label={running ? undefined : t("settings.dlnaServers.retestLabel", { name })}
      onClick={onClick}
    >
      {running ? (
        <>
          <span className="spinner-small" aria-hidden="true" />
          {t("settings.dlnaServers.testing")}
        </>
      ) : (
        <>
          {Icon.RefreshCw(18)}
          {t("settings.dlnaServers.retest")}
        </>
      )}
    </button>
  );
}

function StepList({ stateOf }: Readonly<{ stateOf: (field: string, index: number) => string }>) {
  const { t } = useTranslation();
  return (
    <ol className="ms-steps" aria-label={t("settings.dlnaServers.steps.label")}>
      {STEPS.map(([field, key], i) => {
        const s = stateOf(field, i);
        return (
          <li key={field} data-s={s}>
            <span className="ms-dot" aria-hidden="true">
              {s === "run" && <span className="spinner-small" />}
              {s === "done" && Icon.Check(14)}
              {s === "fail" && Icon.Alert(14)}
            </span>
            {t(`settings.dlnaServers.steps.${key}`)}
          </li>
        );
      })}
    </ol>
  );
}

function ServerRow({ setting }: Readonly<{ setting: DlnaSearchSetting }>) {
  const { t, i18n } = useTranslation();
  const setEnabled = useSetSearchEnabled();
  const retest = useRetestSearch();
  const [toggleFailed, setToggleFailed] = useState(false);
  const [result, setResult] = useState<Retest | null>(null);
  const { state, timeout_seconds: seconds } = setting;
  const canSearch = state !== "unsupported";
  const running = result?.running === true;
  // The switch shows the wanted value while the save runs; on failure it returns.
  const checked = setEnabled.isPending ? setEnabled.variables.enabled : setting.enabled;
  const tone = running ? "info" : TONE[state];
  const Ico = STATUS_ICON[tone];
  const date = formatDay(
    state === "ok" ? setting.probed_at : (setting.failed_at ?? setting.probed_at),
    i18n.language
  );
  const text = `settings.dlnaServers.status.${running ? "testing" : state}`;

  const toggle = () => {
    setToggleFailed(false);
    setEnabled.mutate(
      { serverId: setting.server_id, enabled: !checked },
      { onError: () => setToggleFailed(true) }
    );
  };
  const test = () => {
    if (running) return;
    setResult({ running: true });
    retest.mutate(setting.server_id, {
      onSuccess: (answer) => setResult({ running: false, answer }),
      onError: () => setResult({ running: false, answer: null }),
    });
  };

  const answer = result?.running === false ? result.answer : null;
  const { line, warn } = result?.running === false ? describeResult(t, answer, seconds) : NO_LINE;
  const stepState = (field: string, index: number) => stepStateOf(running, answer, field, index);

  return (
    <li id={`st-dlna-${setting.server_id}`} tabIndex={-1} className={`ms-row ms-tone--${tone}`}>
      <div className="ms-id">
        <span className="ui-source" aria-hidden="true">
          {Icon.Server(18)}
        </span>
        <div>
          <h3 className="ms-name">{setting.name}</h3>
          {setting.host && <span className="ms-meta">{setting.host}</span>}
        </div>
      </div>
      <div className="ms-ctl">
        <span className="ms-ctl-label">{t("settings.dlnaServers.searchLabel")}</span>
        <button
          type="button"
          role="switch"
          aria-checked={canSearch && checked}
          aria-label={t("settings.dlnaServers.switchLabel", { name: setting.name })}
          className="ui-switch"
          disabled={!canSearch}
          onClick={toggle}
        >
          <span className="ui-switch-val" aria-hidden="true">
            {t(`settings.dlnaServers.${canSearch && checked ? "on" : "off"}`)}
          </span>
          <span className="ui-switch-track" aria-hidden="true" />
        </button>
      </div>
      <output className="ms-state">
        <span className="ms-ico" aria-hidden="true">
          {Ico(20)}
        </span>
        <span className="ms-state-t">{t(`${text}.title`)}</span>
        <span className="ms-state-d">
          {t(`${text}.detail`, { date, seconds, code: setting.error_code ?? "" })}
        </span>
        {toggleFailed && (
          <span className="ms-state-d">{t("settings.dlnaServers.toggleFailed")}</span>
        )}
      </output>
      {canSearch && (
        <div className="ms-act">
          <RetestButton name={setting.name} running={running} onClick={test} />
          {result && <StepList stateOf={stepState} />}
          {line && (
            <output className="ms-result" data-tone={warn ? "warn" : undefined}>
              {line}
            </output>
          )}
        </div>
      )}
    </li>
  );
}

/** Settings section: library search switch, state and re-test per media server. */
export default function MediaServerSearchSettings() {
  const { t } = useTranslation();
  const settings = useSearchSettings();
  const rescan = useRescanSearchSettings();
  const list = settings.data;

  // The DLNA tab links to /settings#st-dlna-{serverId}: the row takes focus on arrival.
  useEffect(() => {
    if (!list) return;
    const hash = decodeURIComponent(window.location.hash.slice(1));
    if (!hash.startsWith("st-dlna-")) return;
    const row = document.getElementById(hash);
    row?.focus();
    row?.scrollIntoView({ block: "center" });
  }, [list]);

  let body;
  if (settings.isError || rescan.isError) {
    body = (
      <p className="ui-field-error" role="alert">
        {Icon.CircleX(16)}
        <span>{t("settings.dlnaServers.loadError")}</span>
      </p>
    );
  } else if (list?.length === 0) {
    body = (
      <div className="ui-state">
        <div className="ui-state-icon" aria-hidden="true">
          {Icon.Server(32)}
        </div>
        <h3>{t("settings.dlnaServers.empty.title")}</h3>
        <p>{t("settings.dlnaServers.empty.text")}</p>
        <button
          type="button"
          className="btn btn-secondary"
          aria-busy={rescan.isPending}
          disabled={rescan.isPending}
          onClick={() => rescan.mutate()}
        >
          {rescan.isPending ? (
            <span className="spinner-small" aria-hidden="true" />
          ) : (
            Icon.Search(18)
          )}
          {t("settings.dlnaServers.empty.action")}
        </button>
      </div>
    );
  } else {
    body = (
      <ul className="ms-list">
        {list?.map((s) => (
          <ServerRow key={s.server_id} setting={s} />
        ))}
      </ul>
    );
  }

  return (
    <section className="st-section" aria-labelledby="st-dlna-title">
      <h2 id="st-dlna-title" className="ui-h2 st-h2">
        <span className="st-h2-icon" aria-hidden="true">
          {Icon.Server(22)}
        </span>
        {t("settings.dlnaServers.title")}
      </h2>
      <div className="ui-card st-card ms-card">
        <p className="ms-intro">{t("settings.dlnaServers.description")}</p>
        {body}
      </div>
    </section>
  );
}
