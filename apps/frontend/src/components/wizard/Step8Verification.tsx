/**
 * Step 8: Verification & Test (tracker step 7, "Prüfung")
 *
 * Flow: Finalize → Reboot (mandatory) → Pair account (setMargeAccount) → Post-reboot full verification
 * After the restart command it asks OCT's diagnosis of the speaker every 3 s and continues once the speaker was gone
 * and came back (plan W7); the progress bar slows down and never reaches 100 % by itself.
 *  - a three-segment phase indicator at the top (fixed height, never changes size),
 *  - `nextDisabledReason` (new key setup.wizard.step8.nextDisabled),
 *  - results kept in the wizard memory (going back shows them as they were left), Back locked while an action
 *    or the restart wait runs, and "Run verification again" after a passed check (the restart is not repeated).
 */
import { useRef, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import {
  verifyRedirect,
  rebootDevice,
  finalizeDevice,
  pairAccount,
  verifySetup,
} from "../../api/wizard";
import type { VerifyCheck, FinalizeResponse } from "../../api/wizard";
import { speakerAnswers, useRestartWait } from "../../hooks/useRestartWait";
import { useFocusOnPhaseChange } from "../../hooks/useFocusOnPhaseChange";
import { busyProps } from "../../utils/busy";
import StepNotice from "./StepNotice";
import WizardStep from "./WizardStep";
import { Icon } from "./Icon";
import "./wizard-base.css";
import "./Step8Verification.css";
import { userErrorMessage } from "../../utils/errorMessages";
import { useWizardState } from "../../hooks/useWizardState";

interface Step8Props {
  readonly deviceIp: string;
  readonly deviceId: string;
  readonly deviceName: string;
  readonly octIp: string;
  /** NTP server applied in the (optional, skippable) NTP step — null if skipped. */
  readonly ntpServer: string | null;
  /** The hosts step ran (HTTPS proxy path): the backend then checks the hosts file. */
  readonly hostsExpected?: boolean;
  readonly onNext: () => void;
  readonly onPrevious: () => void;
  readonly onSkip?: () => void;
}

const TEST_DOMAINS = [
  { domain: "bose.vtuner.com", descriptionKey: "setup.wizard.step8.domainInternetRadio" },
  { domain: "streaming.bose.com", descriptionKey: "setup.wizard.step8.domainStreaming" },
];

// Checks already shown by finalize results — hide from verify list
/** Wording for the UUID line: the shared household account, or a plain UUID. */
function uuidMessageKey(source: FinalizeResponse["uuid_source"]): string {
  return source === "household"
    ? "setup.wizard.step8.finalizeHouseholdAccount"
    : "setup.wizard.step8.finalizeUuid";
}

const HIDDEN_CHECKS = new Set(["uuid_present", "system_config_present"]);

// Group verify checks by file/category for tree display
const CHECK_GROUPS = [
  { labelKey: "setup.wizard.step8.groupSources", checks: ["sources_complete"] },
  {
    labelKey: "setup.wizard.step8.groupConfig",
    checks: ["config_files_present", "config_files_identical", "config_bmx_url"],
  },
  {
    labelKey: "setup.wizard.step8.groupHosts",
    checks: ["hosts_oct_block", "hosts_domains_complete", "hosts_ip_correct"],
  },
  { labelKey: "setup.wizard.step8.groupSystemConfig", checks: ["system_config_uuid_match"] },
];
const GROUPED_CHECKS = new Set(CHECK_GROUPS.flatMap((g) => g.checks));

const PHASES = [
  { n: 1, key: "setup.wizard.step8.phaseFinalize" },
  { n: 2, key: "setup.wizard.step8.phaseReboot" },
  { n: 3, key: "setup.wizard.step8.phaseVerify" },
];

interface TestResult {
  domain: string;
  success: boolean;
  resolved_ip: string;
  expected_ip: string;
  matches_expected: boolean;
  message: string;
}

function formatBmxHostPort(bmxUrl: string | undefined): string | null {
  if (!bmxUrl) return null;
  try {
    const parsed = new URL(bmxUrl);
    return parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname;
  } catch {
    return null;
  }
}

const PASS_KEY_MAP: Record<string, string> = {
  uuid_in_db: "setup.wizard.step8.checkUuidInDb",
  sources_complete: "setup.wizard.step8.checkSourcesComplete",
  config_files_present: "setup.wizard.step8.checkConfigPresent",
  config_files_identical: "setup.wizard.step8.checkConfigIdentical",
  hosts_oct_block: "setup.wizard.step8.checkHostsOctBlock",
  hosts_domains_complete: "setup.wizard.step8.checkHostsDomains",
  system_config_uuid_match: "setup.wizard.step8.checkSysConfigUuid",
};

const FAIL_KEY_MAP: Record<string, string> = {
  sources_complete: "setup.wizard.step8.checkSourcesMissing",
  config_files_present: "setup.wizard.step8.checkConfigMissing",
  config_files_identical: "setup.wizard.step8.checkConfigDiffer",
  hosts_oct_block: "setup.wizard.step8.checkHostsOctBlockMissing",
  hosts_domains_complete: "setup.wizard.step8.checkHostsDomainsMissing",
  hosts_ip_correct: "setup.wizard.step8.checkHostsIpWrong",
  system_config_uuid_match: "setup.wizard.step8.checkSysConfigUuidMismatch",
  uuid_in_db: "setup.wizard.step8.checkUuidNotInDb",
};

const UNMAPPED_FAIL_KEYS: Record<string, string> = {
  config_bmx_url: "setup.wizard.step8.checkBmxUrlWrong",
  connection: "setup.wizard.step8.checkConnectionFailed",
};

/** Translate verify check messages — both passed and failed use i18n when available */
function checkMessage(
  check: VerifyCheck,
  t: TFunction,
  octIp: string,
  ntpServer: string | null | undefined
): string {
  if (check.name === "config_bmx_url" && check.passed) {
    const hostPort = formatBmxHostPort(check.details?.bmx_url as string);
    if (hostPort) return t("setup.wizard.step8.checkBmxUrl", { hostPort });
  }

  if (check.name === "hosts_ip_correct" && check.passed) {
    return t("setup.wizard.step8.checkHostsIp", { ip: octIp });
  }

  if (check.name === "ntp_server_correct") {
    return check.passed
      ? t("setup.wizard.step8.checkNtpServer", {
          server: (check.details?.ntp_server as string) || ntpServer || "",
        })
      : t("setup.wizard.step8.checkNtpServerWrong", {
          found: (check.details?.ntp_server as string) || "—",
          expected: ntpServer ?? "",
        });
  }

  if (!check.passed) {
    const failKey = FAIL_KEY_MAP[check.name];
    if (failKey) {
      const missing = (check.details?.missing as string[])?.join(", ");
      return t(failKey, { missing: missing || "" });
    }
    // never show the raw backend text (always translated)
    return t(UNMAPPED_FAIL_KEYS[check.name] ?? "setup.wizard.step8.checkFailedGeneric");
  }

  const key = PASS_KEY_MAP[check.name];
  return t(key ?? "setup.wizard.step8.checkPassedGeneric");
}

/** DNS redirect checks of the given domains on the speaker, one after the other. */
async function runRedirectTests(
  deviceIp: string,
  octIp: string,
  domains: string[],
  t: TFunction
): Promise<TestResult[]> {
  const dnsResults: TestResult[] = [];
  for (const domain of domains) {
    try {
      // NOSONAR(S9382): sequential on purpose, each check opens its own SSH session (ping) on the
      // speaker; one session at a time keeps the embedded SSH server from refusing connections
      const result = await verifyRedirect({
        device_ip: deviceIp,
        domain,
        expected_ip: octIp,
      });
      dnsResults.push({
        domain,
        success: result.success,
        resolved_ip: result.resolved_ip,
        expected_ip: result.expected_ip || octIp,
        matches_expected: result.matches_expected,
        message: result.message,
      });
    } catch (err) {
      const message = userErrorMessage(err);
      dnsResults.push({
        domain,
        success: false,
        resolved_ip: "N/A",
        expected_ip: octIp,
        matches_expected: false,
        message: `${t("common.error")}: ${message}`,
      });
    }
  }
  return dnsResults;
}

/** Why "Back" is locked, if it is. */
function backLockedReason(
  rebootState: string,
  setupPhase: string,
  t: TFunction
): string | undefined {
  if (rebootState === "waiting" || rebootState === "rebooting") {
    return t("setup.wizard.step8.rebootLocked");
  }
  if (setupPhase === "post_reboot_verify") return t("setup.wizard.step8.pairLocked");
  return undefined;
}

/** The three phases, or the "not checked" list after an earlier step was repeated. */
function PhaseOverview({
  showReset,
  phaseState,
  t,
}: Readonly<{
  showReset: boolean;
  phaseState: (n: number) => "done" | "active" | "pending";
  t: TFunction;
}>) {
  if (showReset) {
    return (
      <>
        <output className="wz-status">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Info(22)}
          </span>
          <div className="wz-status-body">
            <strong className="wz-status-title">{t("setup.wizard.step8.resetTitle")}</strong>
            <p>{t("setup.wizard.step8.resetBody")}</p>
          </div>
        </output>
        <ul className="verify-checklist">
          {PHASES.map((p) => (
            <li key={p.n} className="verify-check-item">
              <span className="check-icon wz-icon" aria-hidden="true">
                {Icon.CircleHelp(18)}
              </span>
              <span className="check-message">
                {t("setup.wizard.step8.notChecked", { name: t(p.key) })}
              </span>
            </li>
          ))}
        </ul>
      </>
    );
  }
  return (
    <ol className="verify-phases">
      {PHASES.map((p) => {
        const state = phaseState(p.n);
        return (
          <li
            key={p.n}
            className={`verify-phase verify-phase--${state}`}
            aria-current={state === "active" ? "step" : undefined}
          >
            <span className="verify-phase-num" aria-hidden="true">
              {state === "done" ? Icon.Check(14) : p.n}
            </span>
            <span className="verify-phase-label">{t(p.key)}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** One result: a check mark or a cross, and the sentence. */
function CheckRow({ passed, text }: Readonly<{ passed: boolean; text: string }>) {
  const { t } = useTranslation();
  return (
    <li className={`verify-check-item ${passed ? "passed" : "failed"}`}>
      <span
        className="check-icon wz-icon"
        role="img"
        aria-label={t(passed ? "setup.wizard.step8.passed" : "setup.wizard.step8.failed")}
      >
        {passed ? Icon.Check(18) : Icon.X(18)}
      </span>
      <span className="check-message">{text}</span>
    </li>
  );
}

/** Phase 1 is done: what the setup wrote on the speaker. */
function FinalizeSummary({ result }: Readonly<{ result: FinalizeResponse }>) {
  const { t } = useTranslation();
  return (
    <ul className="verify-checklist">
      <CheckRow passed text={t(uuidMessageKey(result.uuid_source), { uuid: result.uuid })} />
      {/* Sources.xml: only a created file or a failure is worth a line; "left alone" is not */}
      {(!result.sources_written || result.sources_created) && (
        <CheckRow
          passed={result.sources_written}
          text={
            result.sources_written
              ? t("setup.wizard.step8.finalizeSources")
              : t("setup.wizard.step8.finalizeSourcesFailed")
          }
        />
      )}
      {result.language_changed && (
        <CheckRow passed text={t("setup.wizard.step8.finalizeLanguageSet")} />
      )}
      {result.language_error && (
        <li className="verify-check-item warning">
          <span className="check-icon wz-icon" aria-hidden="true">
            {Icon.Alert(18)}
          </span>
          <span className="check-message">{t("setup.wizard.step8.finalizeLanguageFailed")}</span>
        </li>
      )}
    </ul>
  );
}

type RebootState = "idle" | "rebooting" | "waiting" | "done" | "timeout" | "error";

/** Phase 2: the restart, its wait and its end. */
function RestartSection({
  state,
  error,
  deviceName,
  checkingAgain,
  onReboot,
  onCheckAgain,
}: Readonly<{
  state: RebootState;
  error: string;
  deviceName: string;
  checkingAgain: boolean;
  onReboot: () => void;
  onCheckAgain: () => void;
}>) {
  const { t } = useTranslation();
  return (
    <section className="reboot-section">
      <h3 className="verification-title">{t("setup.wizard.step8.rebootHeader")}</h3>

      {(state === "idle" || state === "rebooting") && (
        <>
          <p className="reboot-hint">{t("setup.wizard.step8.rebootMandatoryHint")}</p>
          <button
            className="btn btn-primary reboot-btn"
            onClick={onReboot}
            {...busyProps(state === "rebooting")}
          >
            {state === "rebooting" ? (
              <>
                <span className="spinner-small" aria-hidden="true" />
                {t("setup.wizard.step8.rebootRebooting")}
              </>
            ) : (
              <>
                {Icon.Rotate()} {t("setup.wizard.step8.btnReboot")}
              </>
            )}
          </button>
        </>
      )}

      {state === "waiting" && (
        <div className="reboot-status--waiting wz-status" tabIndex={-1}>
          {/* OCT cannot know the remaining time: no countdown, a bar that only says things move.
              The sub-steps (gone, back) stay internal: the user only needs "restarting". */}
          <div className="wz-status-body">
            <strong className="wz-status-title">{t("setup.wizard.step8.rebootProgress")}</strong>
            <span className="wz-progress wz-progress--indeterminate" aria-hidden="true">
              <span className="wz-progress-bar" />
            </span>
            <p>{t("common.restartDuration")}</p>
            <p>{t("setup.wizard.step8.rebootWaitingHint")}</p>
          </div>
        </div>
      )}

      {state === "done" && (
        <StepNotice
          tone="success"
          className="reboot-status--done"
          title={t("setup.wizard.step8.rebootBackTitle", { name: deviceName })}
        />
      )}

      {state === "timeout" && (
        <StepNotice
          tone="warning"
          title={t("setup.wizard.step8.rebootTimeoutTitle")}
          text={t("setup.wizard.step8.rebootTimeoutBody")}
        >
          <button
            className="btn btn-primary reboot-retry"
            onClick={onCheckAgain}
            {...busyProps(checkingAgain)}
          >
            {checkingAgain && <span className="spinner-small" aria-hidden="true" />}
            {checkingAgain
              ? t("setup.wizard.step8.btnCheckingAgain")
              : t("setup.wizard.step8.btnCheckAgain")}
          </button>
        </StepNotice>
      )}

      {state === "error" && (
        <StepNotice tone="error" className="reboot-status--error" text={error}>
          <button className="btn btn-primary reboot-retry" onClick={onReboot}>
            {t("common.retry")}
          </button>
        </StepNotice>
      )}
    </section>
  );
}

/**
 * Which element has the focus when a phase takes away the pressed button. Never a box that is a live
 * region: it reads itself, and the focus would read it again.
 */
function focusTargetOf(
  setupPhase: string,
  rebootState: RebootState,
  { finalized, allPassed }: { finalized: boolean; allPassed: boolean }
): string {
  if (setupPhase === "error") return ".setup-error .btn";
  if (setupPhase === "done") return allPassed ? ".wizard-btn-next" : ".verification-failed .btn";
  if (rebootState === "done") return ".verification-test-btn";
  if (rebootState === "waiting") return ".reboot-status--waiting";
  if (rebootState === "timeout" || rebootState === "error") return ".reboot-retry";
  return finalized ? ".reboot-btn" : ".finalize-section .btn";
}

export default function Step8Verification({
  deviceIp,
  deviceId,
  deviceName,
  octIp,
  ntpServer,
  hostsExpected = false,
  onNext,
  onPrevious,
  onSkip,
}: Readonly<Step8Props>) {
  const { t, i18n } = useTranslation();
  // Results live in the wizard memory (keys "verify:*"); the wizard forgets them when steps 4 to 6 change the speaker
  const [testResults, setTestResults] = useWizardState<TestResult[]>("verify:dns", []);
  const [allTestsPassed, setAllTestsPassed] = useWizardState("verify:allPassed", false);

  const [rebootState, setRebootState] = useWizardState<RebootState>("verify:reboot", "idle");
  // Which part of the pairing runs, for the words only: pairing (and the speaker writing its files), then the check
  const [pairStage, setPairStage] = useState<"pairing" | "verifying">("pairing");
  const [checkingAgain, setCheckingAgain] = useState(false);
  const [rebootError, setRebootError] = useWizardState("verify:rebootError", "");

  // Finalize & Verify state (Issue #184)
  type SetupPhase =
    | "idle"
    | "finalizing"
    | "done_finalize"
    | "rebooting"
    | "post_reboot_verify"
    | "done"
    | "error";
  const [setupPhase, setSetupPhase] = useWizardState<SetupPhase>("verify:phase", "idle");
  const [finalizeResult, setFinalizeResult] = useWizardState<FinalizeResponse | null>(
    "verify:finalize",
    null
  );
  const [verifyChecks, setVerifyChecks] = useWizardState<VerifyCheck[]>("verify:checks", []);
  const [setupError, setSetupError] = useWizardState("verify:error", "");
  // Set by the wizard when an earlier step was repeated after a check had started: this step begins again
  const [restarted, setRestarted] = useWizardState("verify:reset", false);
  const busy =
    setupPhase === "finalizing" ||
    setupPhase === "post_reboot_verify" ||
    rebootState === "rebooting" ||
    rebootState === "waiting";

  // The speaker was gone (mirrored for the words only)
  useRestartWait(rebootState === "waiting", deviceId, setRebootState);

  const handleCheckAgain = async () => {
    if (checkingAgain) return;
    setCheckingAgain(true);
    if (await speakerAnswers(deviceId)) setRebootState("done");
    setCheckingAgain(false);
  };

  const handleFinalizeAndVerify = async () => {
    if (busy) return;
    setRestarted(false);
    setSetupPhase("finalizing");
    setSetupError("");
    setFinalizeResult(null);
    setVerifyChecks([]);

    try {
      // Phase 1: Finalize (Sources.xml; the account is paired after the reboot)
      // A speaker without a language (0) gets this page's language: else it wakes into setup
      const finResult = await finalizeDevice({
        device_ip: deviceIp,
        device_id: deviceId,
        language: i18n.language,
      });
      setFinalizeResult(finResult);

      if (!finResult.success) {
        console.error("finalize failed:", finResult.error);
        setSetupError(t("setup.wizard.step8.finalizeFailed"));
        setSetupPhase("error");
        return;
      }

      // Finalize succeeded — move to reboot phase
      setSetupPhase("done_finalize");
    } catch (err) {
      const msg = userErrorMessage(err);
      setSetupError(msg);
      setSetupPhase("error");
    }
  };

  const handleReboot = async () => {
    if (busy) return;
    setRebootState("rebooting");
    setRebootError("");
    try {
      await rebootDevice({ ip: deviceIp });
      setRebootState("waiting");
    } catch (err) {
      const msg = userErrorMessage(err);
      setRebootError(msg);
      setRebootState("error");
    }
  };

  const handleFullVerification = async () => {
    if (busy) return;
    setPairStage("pairing");
    setSetupPhase("post_reboot_verify");
    setVerifyChecks([]);
    setTestResults([]);
    setAllTestsPassed(false);
    setSetupError("");

    try {
      // The OCT override is active now: pair the speaker through its own
      // setMargeAccount so it registers at OCT and keeps its account itself (GAP-03).
      const pairResult = await pairAccount({ device_ip: deviceIp, device_id: deviceId });
      if (!pairResult.success) {
        console.error("pairing failed:", pairResult.error);
        setSetupError(t("setup.wizard.step8.pairFailed"));
        setSetupPhase("error");
        return;
      }

      setPairStage("verifying");
      // Run verify_setup (comprehensive checks)
      const verResult = await verifySetup({
        device_ip: deviceIp,
        device_id: deviceId,
        expected_oct_ip: octIp,
        expected_ntp_server: ntpServer ?? undefined,
        hosts_expected: hostsExpected,
      });
      setVerifyChecks(verResult.checks);

      // Phase 2: Run DNS redirect tests (only a hosts-based setup redirects Bose names to OCT)
      const dnsResults = await runRedirectTests(
        deviceIp,
        octIp,
        hostsExpected ? TEST_DOMAINS.map((d) => d.domain) : [],
        t
      );
      setTestResults(dnsResults);

      const allVerifyPassed = verResult.checks.every((c: VerifyCheck) => c.passed);
      const allDnsPassed = dnsResults.every((r) => r.success && r.matches_expected);
      setAllTestsPassed(allVerifyPassed && allDnsPassed);
      setSetupPhase("done");
    } catch (err) {
      const msg = userErrorMessage(err);
      setSetupError(msg);
      setSetupPhase("error");
    }
  };

  // Pre-compute summary flags for test results section
  const configChecks = verifyChecks.filter((c) =>
    ["config_files_present", "config_files_identical", "config_bmx_url"].includes(c.name)
  );
  const summaryConfigPassed = configChecks.length > 0 && configChecks.every((c) => c.passed);
  const summaryRedirectsPassed = testResults.every((r) => r.success && r.matches_expected);
  const summarySourcesPassed =
    verifyChecks.find((c) => c.name === "sources_complete")?.passed ?? false;

  // Phase indicator (display only)
  let currentPhase = 1;
  if (finalizeResult?.success) currentPhase = rebootState === "done" ? 3 : 2;
  const phaseState = (n: number): "done" | "active" | "pending" => {
    if (n < currentPhase || (n === 3 && allTestsPassed)) return "done";
    return n === currentPhase ? "active" : "pending";
  };

  const previousDisabledReason = backLockedReason(rebootState, setupPhase, t);

  const checkRow = (key: string, passed: boolean, text: string) => (
    <CheckRow key={key} passed={passed} text={text} />
  );

  const finalized = Boolean(finalizeResult?.success);
  const finalizing = setupPhase === "finalizing";
  const verifying = setupPhase === "post_reboot_verify";
  const startLabel = t(
    restarted ? "setup.wizard.step8.btnStartVerify" : "setup.wizard.step8.btnFinalize"
  );
  const showStart = setupPhase === "idle" || finalizing;
  const showVerifyStart = rebootState === "done" && setupPhase !== "done" && setupPhase !== "error";

  const areaRef = useRef<HTMLDivElement>(null);
  const focusTarget = focusTargetOf(setupPhase, rebootState, {
    finalized,
    allPassed: allTestsPassed,
  });
  useFocusOnPhaseChange(areaRef, `${setupPhase}/${rebootState}`, focusTarget);

  return (
    <WizardStep
      title={t("setup.wizard.step8.title")}
      description={t("setup.wizard.step8.description")}
      warning={t("setup.wizard.step8.warning")}
      onNext={onNext}
      onPrevious={onPrevious}
      busy={busy}
      previousDisabledReason={previousDisabledReason}
      isNextDisabled={!allTestsPassed}
      nextDisabledReason={t("setup.wizard.step8.nextDisabled")}
      actionPending={!allTestsPassed}
    >
      <div className="verification" ref={areaRef}>
        <PhaseOverview
          showReset={restarted && setupPhase === "idle"}
          phaseState={phaseState}
          t={t}
        />

        {/* Phase 1: Finalize */}
        {showStart && (
          <div className="finalize-section">
            <button
              className="btn btn-primary"
              onClick={() => void handleFinalizeAndVerify()}
              {...busyProps(finalizing)}
            >
              {finalizing && <span className="spinner-small" aria-hidden="true" />}
              {finalizing ? t("setup.wizard.step8.finalizing") : startLabel}
            </button>
          </div>
        )}

        {finalizeResult?.success && <FinalizeSummary result={finalizeResult} />}

        {setupPhase === "error" && (
          <StepNotice tone="error" className="setup-error" text={setupError}>
            {/* Repeats the part that failed: the setup, or the pairing after the restart */}
            <button
              className="btn btn-primary"
              onClick={() =>
                void (finalized ? handleFullVerification() : handleFinalizeAndVerify())
              }
            >
              {t("common.retry")}
            </button>
          </StepNotice>
        )}

        {/* Phase 2: Restart, after the setup succeeded */}
        {(setupPhase === "done_finalize" || rebootState !== "idle") && (
          <RestartSection
            state={rebootState}
            error={rebootError}
            deviceName={deviceName}
            checkingAgain={checkingAgain}
            onReboot={() => void handleReboot()}
            onCheckAgain={() => void handleCheckAgain()}
          />
        )}

        {/* Phase 3: pairing and check, after the restart */}
        {showVerifyStart && (
          <section className="verification-start">
            <h3 className="verification-title">{t("setup.wizard.step8.fullVerifyTitle")}</h3>
            <ul className="verification-info">
              <li>{t("setup.wizard.step8.fullVerifyItem1")}</li>
              <li>{t("setup.wizard.step8.fullVerifyItem2")}</li>
              <li>{t("setup.wizard.step8.fullVerifyItem3")}</li>
              {hostsExpected && <li>{t("setup.wizard.step8.fullVerifyItem4")}</li>}
              {ntpServer && <li>{t("setup.wizard.step8.fullVerifyItem5")}</li>}
            </ul>
            <button
              className="btn btn-primary verification-test-btn"
              onClick={() => void handleFullVerification()}
              {...busyProps(verifying)}
            >
              {verifying ? (
                <>
                  <span className="spinner-small" aria-hidden="true" />
                  {t("setup.wizard.step8.fullVerifying")}
                </>
              ) : (
                <>
                  {Icon.Rocket(20)} {t("setup.wizard.step8.btnRunFullVerify")}
                </>
              )}
            </button>
            {verifying && (
              <output className="verify-status">
                {/* What runs right now, in words; the button has the one spinner */}
                <strong>
                  {pairStage === "pairing"
                    ? t("setup.wizard.step8.pairingNow", { name: deviceName })
                    : t("setup.wizard.step8.checkingNow", { name: deviceName })}
                </strong>
                <span>{t("setup.wizard.step8.verifyDuration")}</span>
                {/* The speaker writes its own files: OCT writes none to it in this step */}
                <span>{t("setup.wizard.step8.pairHint")}</span>
              </output>
            )}
          </section>
        )}

        {/* Combined Results: verify_setup checks + DNS tests */}
        {setupPhase === "done" && (
          <>
            {/* Pairing came first and succeeded: the checks below follow from it */}
            <StepNotice
              tone="success"
              className="pairing-done"
              title={t("setup.wizard.step8.pairedTitle", { name: deviceName })}
              text={t("setup.wizard.step8.pairedBody")}
            />
            {verifyChecks.length > 0 && (
              <section className="verify-results">
                <h3 className="verification-title">{t("setup.wizard.step8.verifyTitle")}</h3>
                {/* Ungrouped checks (not hidden, not in any group) */}
                <ul className="verify-checklist">
                  {verifyChecks
                    .filter((c) => !HIDDEN_CHECKS.has(c.name) && !GROUPED_CHECKS.has(c.name))
                    .map((c) => checkRow(c.name, c.passed, checkMessage(c, t, octIp, ntpServer)))}
                </ul>
                {/* Grouped checks by file */}
                {CHECK_GROUPS.map((group) => {
                  const groupChecks = verifyChecks.filter(
                    (c) => group.checks.includes(c.name) && !HIDDEN_CHECKS.has(c.name)
                  );
                  if (groupChecks.length === 0) return null;
                  return (
                    <div key={group.labelKey} className="verify-group">
                      <h4 className="verify-group-title">{t(group.labelKey)}</h4>
                      <ul className="verify-checklist">
                        {groupChecks.map((c) =>
                          checkRow(c.name, c.passed, checkMessage(c, t, octIp, ntpServer))
                        )}
                      </ul>
                    </div>
                  );
                })}
              </section>
            )}

            {testResults.length > 0 && (
              <section className="verification-results">
                <h3 className="verification-title">{t("setup.wizard.step8.resultsTitle")}</h3>
                <ul className="verify-checklist">
                  {checkRow(
                    "config",
                    summaryConfigPassed,
                    summaryConfigPassed
                      ? t("setup.wizard.step8.summaryConfigCorrect")
                      : t("setup.wizard.step8.summaryConfigWrong")
                  )}
                  {checkRow(
                    "redirects",
                    summaryRedirectsPassed,
                    summaryRedirectsPassed
                      ? t("setup.wizard.step8.summaryRedirectsCorrect")
                      : t("setup.wizard.step8.summaryRedirectsWrong")
                  )}
                  {checkRow(
                    "sources",
                    summarySourcesPassed,
                    summarySourcesPassed
                      ? t("setup.wizard.step8.summarySourcesPresent")
                      : t("setup.wizard.step8.summarySourcesMissing")
                  )}
                </ul>
              </section>
            )}

            {/* Overall Result */}
            {allTestsPassed ? (
              <StepNotice
                tone="success"
                className="verification-success"
                title={t("setup.wizard.step8.allPassedTitle")}
                text={t("setup.wizard.step8.allPassedMessage")}
              >
                <button
                  className="btn btn-outline verification-retry-btn"
                  onClick={() => void handleFullVerification()}
                >
                  {Icon.Rotate()} {t("setup.wizard.step8.btnRetryFullVerify")}
                </button>
              </StepNotice>
            ) : (
              <StepNotice
                tone="warning"
                className="verification-failed"
                title={t("setup.wizard.step8.someFailedTitle")}
                text={t("setup.wizard.step8.someFailedMessage")}
              >
                <button
                  className="btn btn-primary verification-retry-btn"
                  onClick={() => void handleFullVerification()}
                >
                  {Icon.Rotate()} {t("setup.wizard.step8.btnRetryFullVerify")}
                </button>
                {onSkip && (
                  <>
                    <button
                      className="btn btn-secondary verification-skip-btn"
                      onClick={onSkip}
                      aria-describedby="verification-skip-hint"
                    >
                      {t("setup.wizard.step8.btnSkip")}
                    </button>
                    <span id="verification-skip-hint" className="wz-status-text">
                      {t("setup.wizard.step8.skipHint")}
                    </span>
                  </>
                )}
              </StepNotice>
            )}
          </>
        )}
      </div>
    </WizardStep>
  );
}
