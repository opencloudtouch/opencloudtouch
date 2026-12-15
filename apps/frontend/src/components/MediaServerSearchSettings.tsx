import { useEffect, useId, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";
import type { DlnaRetestResult, DlnaSearchSetting } from "../api/dlna";
import {
  useRescanSearchSettings,
  useRetestSearch,
  useSearchSettings,
  useSetSearchEnabled,
  useSetServerHidden,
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

function stepOf(answer: DlnaRetestResult | null, field: string) {
  return answer?.steps.find((s) => s.field === field) ?? null;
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

/** The result of the test per search field: only the fields that were tested, each with an icon
 * and its result as a word (passed, too slow, error), so it never rests on icon and colour. */
function StepList({ answer }: Readonly<{ answer: DlnaRetestResult }>) {
  const { t } = useTranslation();
  return (
    <ol className="ms-steps" aria-label={t("settings.dlnaServers.steps.label")}>
      {STEPS.map(([field, key]) => {
        const step = stepOf(answer, field);
        if (!step) return null;
        const s = step.result === "passed" ? "done" : "fail";
        return (
          <li key={field} data-s={s}>
            <span className="ms-dot" aria-hidden="true">
              {s === "done" ? Icon.Check(16) : Icon.Alert(16)}
            </span>
            <span>
              {t(`settings.dlnaServers.steps.${key}`)}
              {": "}
            </span>
            <span className="ms-step-result">
              {t(`settings.dlnaServers.steps.result.${step.result}`)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** One setting: what it is called, what it does right now, the switch and its failed save. */
function SettingLine({
  label,
  hint,
  switchLabel,
  checked,
  disabled,
  error,
  onToggle,
}: Readonly<{
  label: string;
  hint: string;
  switchLabel: string;
  checked: boolean;
  disabled?: boolean;
  /** Text of the failed save of this switch; shown under it and read with it. */
  error?: string;
  onToggle: () => void;
}>) {
  const { t } = useTranslation();
  const errorId = useId();
  return (
    <div className="ms-setting">
      <div className="ms-setting-text">
        <span className="ms-setting-label">{label}</span>
        <span className="ms-hint">{hint}</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={switchLabel}
        aria-describedby={error ? errorId : undefined}
        className="ui-switch"
        disabled={disabled}
        onClick={onToggle}
      >
        <span className="ui-switch-val" aria-hidden="true">
          {t(`settings.dlnaServers.${checked ? "on" : "off"}`)}
        </span>
        <span className="ui-switch-track" aria-hidden="true" />
      </button>
      {error && (
        <p id={errorId} className="ui-field-error ms-setting-error" role="alert">
          {Icon.CircleX(16)}
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}

function ServerRow({ setting }: Readonly<{ setting: DlnaSearchSetting }>) {
  const { t, i18n } = useTranslation();
  const setEnabled = useSetSearchEnabled();
  const setHidden = useSetServerHidden();
  const retest = useRetestSearch();
  // The switch whose last save failed: its error shows under it until the next toggle.
  const [toggleFailed, setToggleFailed] = useState<"search" | "visible" | null>(null);
  const [result, setResult] = useState<Retest | null>(null);
  const { state, timeout_seconds: seconds } = setting;
  const canSearch = state !== "unsupported";
  const running = result?.running === true;
  // The switch shows the wanted value while the save runs; on failure it returns.
  const checked = setEnabled.isPending ? setEnabled.variables.enabled : setting.enabled;
  const shown = !(setHidden.isPending ? setHidden.variables.hidden : setting.hidden);
  const searchOn = canSearch && checked;
  let searchHint = "off";
  if (!canSearch) searchHint = "unsupported";
  else if (searchOn) searchHint = "on";
  const tone = running ? "info" : TONE[state];
  const Ico = STATUS_ICON[tone];
  const date = formatDay(
    state === "ok" ? setting.probed_at : (setting.failed_at ?? setting.probed_at),
    i18n.language
  );
  const text = `settings.dlnaServers.status.${running ? "testing" : state}`;

  const toggle = () => {
    setToggleFailed(null);
    setEnabled.mutate(
      { serverId: setting.server_id, enabled: !checked },
      { onError: () => setToggleFailed("search") }
    );
  };
  const toggleShown = () => {
    setToggleFailed(null);
    setHidden.mutate(
      { serverId: setting.server_id, hidden: shown },
      { onError: () => setToggleFailed("visible") }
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
      <div className="ms-settings">
        <SettingLine
          label={t("settings.dlnaServers.searchLabel")}
          hint={t(`settings.dlnaServers.searchHint.${searchHint}`)}
          switchLabel={t("settings.dlnaServers.switchLabel", { name: setting.name })}
          checked={searchOn}
          disabled={!canSearch}
          error={
            toggleFailed === "search" ? t("settings.dlnaServers.toggleFailedSearch") : undefined
          }
          onToggle={toggle}
        />
        <SettingLine
          label={t("settings.dlnaServers.visibleLabel")}
          hint={t(`settings.dlnaServers.visibleHint.${shown ? "on" : "off"}`)}
          switchLabel={t("settings.dlnaServers.visibleSwitchLabel", { name: setting.name })}
          checked={shown}
          error={
            toggleFailed === "visible" ? t("settings.dlnaServers.toggleFailedVisible") : undefined
          }
          onToggle={toggleShown}
        />
      </div>
      <output className="ms-state">
        <span className="ms-ico" aria-hidden="true">
          {Ico(20)}
        </span>
        <span className="ms-state-t">{t(`${text}.title`)}</span>
        <span className="ms-state-d">
          {t(`${text}.detail`, { date, seconds, code: setting.error_code ?? "" })}
        </span>
      </output>
      {canSearch && (
        <div className="ms-act">
          <RetestButton name={setting.name} running={running} onClick={test} />
          {answer && <StepList answer={answer} />}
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

  // The DLNA tab links to /settings#st-dlna-{serverId}: the row takes focus on arrival only.
  // Later list updates (a toggle, a re-test, a refetch) leave the focus where the user put it.
  const hashHandledRef = useRef(false);
  useEffect(() => {
    if (!list || hashHandledRef.current) return;
    hashHandledRef.current = true;
    const hash = decodeURIComponent(window.location.hash.slice(1));
    if (!hash.startsWith("st-dlna-")) return;
    const row = document.getElementById(hash);
    row?.focus();
    row?.scrollIntoView({ block: "center" });
  }, [list]);

  let body;
  if (settings.isPending) {
    body = (
      <p className="ms-loading">
        <span className="spinner-small" aria-hidden="true" />
        {t("settings.dlnaServers.loading")}
      </p>
    );
  } else if (settings.isError && !list) {
    body = (
      <div className="ms-load-error">
        <p className="ui-field-error" role="alert">
          {Icon.CircleX(16)}
          <span>{t("settings.dlnaServers.loadError")}</span>
        </p>
        <button type="button" className="btn btn-secondary" onClick={() => void settings.refetch()}>
          {Icon.RefreshCw(18)}
          {t("settings.dlnaServers.retry")}
        </button>
      </div>
    );
  } else if (list?.length === 0) {
    body = (
      <div className="ui-state">
        <div className="ui-state-icon" aria-hidden="true">
          {Icon.Server(32)}
        </div>
        <h3>{t("settings.dlnaServers.empty.title")}</h3>
        <p>{t("settings.dlnaServers.empty.text")}</p>
        {/* A failed rescan keeps this state and says so here; the button retries it. */}
        {rescan.isError && (
          <p className="ui-field-error ms-rescan-error" role="alert">
            {Icon.CircleX(16)}
            <span>{t("settings.dlnaServers.rescanError")}</span>
          </p>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          aria-busy={rescan.isPending}
          // Busy keeps the focus on the pressed button: aria-disabled, never disabled.
          aria-disabled={rescan.isPending || undefined}
          onClick={rescan.isPending ? undefined : () => rescan.mutate()}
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
      <div className="ui-card st-card ms-card">{body}</div>
    </section>
  );
}
