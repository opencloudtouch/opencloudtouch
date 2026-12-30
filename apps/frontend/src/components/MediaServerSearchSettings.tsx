import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { busyProps } from "../utils/busy";
import EmptyNotice from "./EmptyNotice";
import { Icon } from "./Icon";
import LoadError from "./LoadError";
import Loading from "./Loading";
import SettingRow from "./SettingRow";
import Switch from "./Switch";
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

function stepStateOf(answer: DlnaRetestResult | null, field: string) {
  const step = answer?.steps.find((s) => s.field === field);
  if (!step) return null;
  return step.result === "passed" ? "done" : "fail";
}

function RetestButton({
  nameId,
  running,
  onClick,
}: Readonly<{ nameId: string; running: boolean; onClick: () => void }>) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <button
      type="button"
      id={id}
      className="btn btn-secondary btn-sm"
      // the visible text plus the server it belongs to
      aria-labelledby={`${id} ${nameId}`}
      {...busyProps(running)}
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

/** The result of the test per search field: only the fields that were tested, each with an icon. */
function StepList({ answer }: Readonly<{ answer: DlnaRetestResult }>) {
  const { t } = useTranslation();
  return (
    <ol className="ms-steps" aria-label={t("settings.dlnaServers.steps.label")}>
      {STEPS.map(([field, key]) => {
        const s = stepStateOf(answer, field);
        if (!s) return null;
        return (
          <li key={field} data-s={s}>
            <span className="ms-dot" aria-hidden="true">
              {s === "done" ? Icon.Check(16) : Icon.Alert(16)}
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
  const id = useId();
  const nameId = `${id}-name`;
  const searchId = `${id}-search`;
  const visibleId = `${id}-visible`;
  const setEnabled = useSetSearchEnabled();
  const setHidden = useSetServerHidden();
  const retest = useRetestSearch();
  const [failed, setFailed] = useState<"search" | "visible" | null>(null);
  const failedText = (which: typeof failed) =>
    failed === which ? t("settings.dlnaServers.toggleFailed") : null;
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
  const status = running ? "testing" : state;

  const toggle = () => {
    setFailed(null);
    setEnabled.mutate(
      { serverId: setting.server_id, enabled: !checked },
      { onError: () => setFailed("search") }
    );
  };
  const toggleShown = () => {
    setFailed(null);
    setHidden.mutate(
      { serverId: setting.server_id, hidden: shown },
      { onError: () => setFailed("visible") }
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
          <h3 className="ms-name" id={nameId}>
            {setting.name}
          </h3>
          {setting.host && <span className="ms-meta">{setting.host}</span>}
        </div>
      </div>
      <div className="ms-settings">
        <SettingRow
          label={t("settings.dlnaServers.searchLabel")}
          labelId={searchId}
          hint={t(`settings.dlnaServers.searchHint.${searchHint}`)}
          error={failedText("search")}
        >
          <Switch
            checked={searchOn}
            labelledBy={`${searchId} ${nameId}`}
            describedBy={`${searchId}-hint`}
            busy={setEnabled.isPending}
            disabled={!canSearch}
            onToggle={toggle}
          />
        </SettingRow>
        <SettingRow
          label={t("settings.dlnaServers.visibleLabel")}
          labelId={visibleId}
          hint={t(`settings.dlnaServers.visibleHint.${shown ? "on" : "off"}`)}
          error={failedText("visible")}
        >
          <Switch
            checked={shown}
            labelledBy={`${visibleId} ${nameId}`}
            describedBy={`${visibleId}-hint`}
            busy={setHidden.isPending}
            onToggle={toggleShown}
          />
        </SettingRow>
      </div>
      <output className="ms-state">
        <span className="ms-ico" aria-hidden="true">
          {Ico(20)}
        </span>
        <span className="ms-state-t">{t(`settings.dlnaServers.status.${status}.title`)}</span>
        <span className="ms-state-d">
          {t(`settings.dlnaServers.status.${status}.detail`, {
            date,
            seconds,
            code: setting.error_code ?? "",
          })}
        </span>
      </output>
      {canSearch && (
        <div className="ms-act">
          <RetestButton nameId={nameId} running={running} onClick={test} />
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
  const failed = settings.isError || rescan.isError;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const handledHashRef = useRef("");

  // Links from the DLNA tab: /settings#st-dlna-{serverId} (a row) or #st-dlna-title (this card).
  // Each is followed once: the hash stays in the address, and every saved switch brings a new list.
  const ready = list !== undefined || failed;
  useEffect(() => {
    if (!ready) return;
    const hash = decodeURIComponent(window.location.hash.slice(1));
    if (!hash.startsWith("st-dlna-") || handledHashRef.current === hash) return;
    const target = document.getElementById(hash);
    if (!target) return;
    handledHashRef.current = hash;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "center" });
  }, [ready, list]);

  const search = (e: MouseEvent<HTMLButtonElement>) => {
    if (rescan.isPending) return;
    const button = e.currentTarget;
    rescan.mutate(undefined, {
      // The found servers replace the button: the focus goes to the title above them
      onSuccess: (found) => {
        if (found.length > 0 && document.activeElement === button) titleRef.current?.focus();
      },
    });
  };
  const retry = () => (rescan.isError ? rescan.mutate() : void settings.refetch());

  let body: ReactNode;
  if (!list) {
    body = failed ? (
      <LoadError variant="inline" message={t("settings.dlnaServers.loadError")} onRetry={retry} />
    ) : (
      <Loading label={t("settings.dlnaServers.loading")} />
    );
  } else if (list.length === 0) {
    body = (
      <EmptyNotice
        plain
        icon={Icon.Server(32)}
        text={t("settings.dlnaServers.empty.title")}
        action={
          <button
            type="button"
            className="btn btn-outline"
            {...busyProps(rescan.isPending)}
            onClick={search}
          >
            {rescan.isPending ? (
              <span className="spinner-small" aria-hidden="true" />
            ) : (
              Icon.Search(18)
            )}
            {t("settings.dlnaServers.empty.action")}
          </button>
        }
      />
    );
  } else {
    body = (
      <ul className="ms-list">
        {list.map((s) => (
          <ServerRow key={s.server_id} setting={s} />
        ))}
      </ul>
    );
  }

  return (
    <section className="ui-card st-card ms-card" aria-labelledby="st-dlna-title">
      <h2 id="st-dlna-title" ref={titleRef} tabIndex={-1} className="ui-h2 st-h2">
        <span className="st-h2-icon" aria-hidden="true">
          {Icon.Server(22)}
        </span>
        {t("settings.dlnaServers.title")}
      </h2>
      {/* the last known list stays when a refresh fails */}
      {list && failed && (
        <LoadError
          variant="inline"
          message={t("settings.dlnaServers.refreshError")}
          onRetry={retry}
        />
      )}
      {list && list.length > 0 && (
        <div className="ms-used">
          <span className="ui-setting-hint">{t("settings.dlnaServers.usedIn")}</span>
          <Link className="ui-link" to="/">
            {t("settings.dlnaServers.toPresets")}
          </Link>
        </div>
      )}
      {body}
    </section>
  );
}
