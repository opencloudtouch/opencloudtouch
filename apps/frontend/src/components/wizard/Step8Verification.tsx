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
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  verifyRedirect,
  rebootDevice,
  finalizeDevice,
  pairAccount,
  verifySetup,
} from "../../api/wizard";
import type { VerifyCheck, FinalizeResponse } from "../../api/wizard";
import { getDeviceDiagnosis } from "../../api/diagnostics";
import WizardStep from "./WizardStep";
import StatusLine from "./StatusLine";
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
  { n: 1, key: "setup.wizard.step8.phaseFinalize", fallback: "Setup" },
  { n: 2, key: "setup.wizard.step8.phaseReboot", fallback: "Restart" },
  { n: 3, key: "setup.wizard.step8.phaseVerify", fallback: "Verify" },
];

const POLL_EVERY_S = 3;
/** Accept an answer without a seen outage only after this long: it still answers a few seconds after the command. */
const MIN_WAIT_S = 100;
const GIVE_UP_S = 240;

/** True when the speaker answers, false when it does not, null when OCT itself failed (proves nothing). */
async function speakerAnswers(deviceId: string): Promise<boolean | null> {
  try {
    const report = await getDeviceDiagnosis(deviceId);
    return report.findings.some((f) => f.code === "reachable.ok");
  } catch {
    return null;
  }
}

interface TestResult {
  domain: string;
  success: boolean;
  resolved_ip: string;
  expected_ip: string;
  matches_expected: boolean;
  message: string;
}

export default function Step8Verification({
  deviceIp,
  deviceId,
  deviceName,
  octIp,
  ntpServer,
  onNext,
  onPrevious,
  onSkip,
}: Readonly<Step8Props>) {
  const { t, i18n } = useTranslation();
  // Results live in the wizard memory (keys "verify:*"); the wizard forgets them when steps 4 to 6 change the speaker
  const [testResults, setTestResults] = useWizardState<TestResult[]>("verify:dns", []);
  const [allTestsPassed, setAllTestsPassed] = useWizardState("verify:allPassed", false);

  type RebootState = "idle" | "rebooting" | "waiting" | "done" | "timeout" | "error";
  const [rebootState, setRebootState] = useWizardState<RebootState>("verify:reboot", "idle");
  // Mirror of what the wait has seen, for the words only: the speaker was gone (the polling itself is unchanged)
  const [goneSeen, setGoneSeen] = useState(false);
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

  const formatBmxHostPort = (bmxUrl: string | undefined): string | null => {
    if (!bmxUrl) return null;
    try {
      const parsed = new URL(bmxUrl);
      return parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname;
    } catch {
      return null;
    }
  };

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
  const getCheckMessage = (check: VerifyCheck): string => {
    if (check.name === "config_bmx_url" && check.passed) {
      const hostPort = formatBmxHostPort(check.details?.bmx_url as string);
      if (hostPort) return t("setup.wizard.step8.checkBmxUrl", { hostPort });
      return check.message;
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
        return t(failKey, { missing: missing || "", defaultValue: check.message });
      }
      // never show the raw backend text (always translated)
      return t(UNMAPPED_FAIL_KEYS[check.name] ?? "setup.wizard.step8.checkFailedGeneric");
    }

    const key = PASS_KEY_MAP[check.name];
    return key ? t(key) : check.message;
  };

  // Seconds are counted by the interval (not the clock), so tests and the e2e specs can drive the wait with fake timers
  useEffect(() => {
    if (rebootState !== "waiting") return;
    let seconds = 0;
    let gone = false;
    let polling = false;
    let stopped = false;
    const stop = (next: RebootState) => {
      stopped = true;
      clearInterval(timer);
      setRebootState(next);
    };
    const timer = setInterval(() => {
      seconds += 1;
      if (seconds >= GIVE_UP_S) return stop("timeout");
      if (seconds % POLL_EVERY_S !== 0 || polling) return;
      polling = true;
      void speakerAnswers(deviceId).then((answers) => {
        polling = false;
        if (stopped) return;
        if (answers === false) {
          gone = true;
          setGoneSeen(true);
        }
        if (answers && (gone || seconds >= MIN_WAIT_S)) stop("done");
      });
    }, 1000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [rebootState, deviceId, setRebootState]);

  const handleCheckAgain = async () => {
    setCheckingAgain(true);
    if (await speakerAnswers(deviceId)) setRebootState("done");
    setCheckingAgain(false);
  };

  const handleFinalizeAndVerify = async () => {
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
        setSetupError(finResult.error || t("errors.unknown"));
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
    setRebootState("rebooting");
    setRebootError("");
    try {
      await rebootDevice({ ip: deviceIp });
      setGoneSeen(false);
      setRebootState("waiting");
    } catch (err) {
      const msg = userErrorMessage(err);
      setRebootError(msg);
      setRebootState("error");
    }
  };

  const handleFullVerification = async () => {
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
        setSetupError(pairResult.error || t("errors.unknown"));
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
      });
      setVerifyChecks(verResult.checks);

      // Phase 2: Run DNS redirect tests
      const dnsResults: TestResult[] = [];
      for (const { domain } of TEST_DOMAINS) {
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

  const checkIcon = (passed: boolean) => (
    <span className="check-icon wz-icon">{passed ? Icon.Check(18) : Icon.X(18)}</span>
  );

  return (
    <WizardStep
      title={t("setup.wizard.step8.title")}
      description={t("setup.wizard.step8.description")}
      warning={t("setup.wizard.step8.warning")}
      onNext={onNext}
      onPrevious={onPrevious}
      isPreviousDisabled={busy}
      previousDisabledReason={
        rebootState === "waiting" || rebootState === "rebooting"
          ? t("setup.wizard.step8.rebootLocked")
          : setupPhase === "post_reboot_verify"
            ? t("setup.wizard.step8.pairLocked")
            : undefined
      }
      isNextDisabled={!allTestsPassed}
      nextDisabledReason={t("setup.wizard.step8.nextDisabled")}
    >
      <div className="verification">
        {restarted && setupPhase === "idle" ? (
          <>
            <div className="wz-status" role="status">
              <span className="wz-icon" aria-hidden="true">
                {Icon.Info(22)}
              </span>
              <div className="wz-status-body">
                <strong className="wz-status-title">{t("setup.wizard.step8.resetTitle")}</strong>
                <p>{t("setup.wizard.step8.resetBody")}</p>
              </div>
            </div>
            <ul className="verify-checklist">
              {PHASES.map((p) => (
                <li key={p.n} className="verify-check-item">
                  <span className="check-icon wz-icon" aria-hidden="true">
                    {Icon.CircleHelp(18)}
                  </span>
                  <span className="check-message">
                    {t("setup.wizard.step8.notChecked", { name: t(p.key, p.fallback) })}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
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
                  <span className="verify-phase-label">{t(p.key, p.fallback)}</span>
                </li>
              );
            })}
          </ol>
        )}

        {/* Phase 1: Finalize Section */}
        {setupPhase === "idle" && (
          <div className="finalize-section">
            <button className="btn btn-primary" onClick={handleFinalizeAndVerify}>
              {restarted
                ? t("setup.wizard.step8.btnStartVerify")
                : t("setup.wizard.step8.btnFinalize", "Finalize Device Setup")}
            </button>
          </div>
        )}

        {setupPhase === "finalizing" && (
          <div className="finalize-status wz-status" role="status" aria-live="polite">
            <span className="spinner-small" />
            {t("setup.wizard.step8.finalizing", "Setting up device...")}
          </div>
        )}

        {setupPhase === "error" && (
          <div className="setup-error wz-status wz-status--error" role="alert">
            <div className="failed-icon">{Icon.Alert()}</div>
            <p>{setupError}</p>
            <button className="btn btn-secondary" onClick={handleFinalizeAndVerify}>
              {t("setup.wizard.step8.btnRetryFinalize", "Retry")}
            </button>
          </div>
        )}

        {finalizeResult?.success && (
          <div className="verify-checklist">
            <div className="verify-check-item passed">
              {checkIcon(true)}
              <span className="check-message">
                {t(uuidMessageKey(finalizeResult.uuid_source), { uuid: finalizeResult.uuid })}
              </span>
            </div>
            <div
              className={`verify-check-item ${finalizeResult.sources_written ? "passed" : "failed"}`}
            >
              {checkIcon(finalizeResult.sources_written)}
              <span className="check-message">
                {/* OCT only creates a missing Sources.xml; the answer does not say which case it was (plan W9) */}
                {finalizeResult.sources_written
                  ? t("setup.wizard.step8.finalizeSources")
                  : t("setup.wizard.step8.finalizeSourcesFailed")}
              </span>
            </div>
            {finalizeResult.language_changed && (
              <div className="verify-check-item passed">
                {checkIcon(true)}
                <span className="check-message">{t("setup.wizard.step8.finalizeLanguageSet")}</span>
              </div>
            )}
            {finalizeResult.language_error && (
              <div className="verify-check-item warning">
                <span className="check-icon wz-icon">{Icon.Alert(18)}</span>
                <span className="check-message">
                  {t("setup.wizard.step8.finalizeLanguageFailed")}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Phase 2: Reboot Section — visible after finalize succeeds */}
        {(setupPhase === "done_finalize" || rebootState !== "idle") && (
          <div className="reboot-section">
            <div className="reboot-header">
              <span className="reboot-icon" aria-hidden="true">
                {Icon.Rotate(22)}
              </span>
              <div>
                <strong>{t("setup.wizard.step8.rebootHeader")}</strong>
                <p className="reboot-hint">
                  {t(
                    "setup.wizard.step8.rebootMandatoryHint",
                    "A reboot is required for the configuration changes to take effect. The device must restart before verification."
                  )}
                </p>
              </div>
            </div>

            {rebootState === "idle" && setupPhase === "done_finalize" && (
              <div className="reboot-action">
                <button className="btn btn-primary reboot-btn" onClick={handleReboot}>
                  {Icon.Rotate()} {t("setup.wizard.step8.btnReboot")}
                </button>
              </div>
            )}

            {rebootState === "rebooting" && (
              <output className="reboot-status reboot-status--progress">
                <span className="spinner-small" />
                {t("setup.wizard.step8.rebootRebooting")}
              </output>
            )}

            {rebootState === "waiting" && (
              <output className="reboot-status reboot-status--waiting">
                {/* OCT cannot know the remaining time: no countdown, a bar that only says things move */}
                <ul className="wz-lines">
                  <StatusLine state="done">{t("setup.wizard.step8.rebootSent")}</StatusLine>
                  {goneSeen && (
                    <StatusLine state="done">{t("setup.wizard.step8.rebootWasGone")}</StatusLine>
                  )}
                  <StatusLine state="run">
                    {goneSeen
                      ? t("setup.wizard.step8.rebootWaitBack")
                      : t("setup.wizard.step8.rebootWaitGone")}
                  </StatusLine>
                  {!goneSeen && (
                    <StatusLine state="later">{t("setup.wizard.step8.rebootThenBack")}</StatusLine>
                  )}
                </ul>
                <span className="wz-progress wz-progress--indeterminate" aria-hidden="true">
                  <span className="wz-progress-bar" />
                </span>
                <span className="reboot-status-hint">
                  {t("setup.wizard.step8.rebootWaitingHint")}
                </span>
              </output>
            )}

            {rebootState === "done" && (
              <output className="reboot-status--done wz-status wz-status--success">
                <span className="wz-icon" aria-hidden="true">
                  {Icon.CircleCheck()}
                </span>
                <div className="wz-status-body">
                  <strong className="wz-status-title">
                    {t("setup.wizard.step8.rebootBackTitle", { name: deviceName })}
                  </strong>
                  <p>{t("setup.wizard.step8.rebootBackBody")}</p>
                </div>
              </output>
            )}

            {rebootState === "timeout" && (
              <>
                <div className="wz-status wz-status--warning" role="alert">
                  <span className="wz-icon" aria-hidden="true">
                    {Icon.Alert()}
                  </span>
                  <div className="wz-status-body">
                    <strong className="wz-status-title">
                      {t("setup.wizard.step8.rebootTimeoutTitle")}
                    </strong>
                    <p>{t("setup.wizard.step8.rebootTimeoutBody")}</p>
                  </div>
                </div>
                <button
                  className="btn btn-primary reboot-retry"
                  onClick={handleCheckAgain}
                  disabled={checkingAgain}
                >
                  {checkingAgain && <span className="spinner-small" />}
                  {checkingAgain
                    ? t("setup.wizard.step8.btnCheckingAgain")
                    : t("setup.wizard.step8.btnCheckAgain")}
                </button>
              </>
            )}

            {rebootState === "error" && (
              <div className="reboot-status reboot-status--error" role="alert">
                <span className="wz-icon">{Icon.CircleX()}</span>
                <span className="reboot-status-text">{rebootError}</span>
                <button className="btn btn-secondary reboot-retry" onClick={handleReboot}>
                  {t("setup.wizard.step8.btnRetryReboot")}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Phase 3: Post-reboot Full Verification — visible after reboot completes */}
        {rebootState === "done" && setupPhase !== "post_reboot_verify" && setupPhase !== "done" && (
          <div className="verification-start">
            <div className="verification-info">
              <div className="info-icon" aria-hidden="true">
                {Icon.Search(22)}
              </div>
              <div className="info-content">
                <h3>{t("setup.wizard.step8.fullVerifyTitle", "Full System Verification")}</h3>
                <ul>
                  <li>
                    {t("setup.wizard.step8.fullVerifyItem1", "Account UUID visible in device info")}
                  </li>
                  <li>
                    {t(
                      "setup.wizard.step8.fullVerifyItem2",
                      "All music sources registered (AUX, TuneIn, Bluetooth, ...)"
                    )}
                  </li>
                  <li>
                    {t(
                      "setup.wizard.step8.fullVerifyItem3",
                      "Configuration files intact after reboot"
                    )}
                  </li>
                  <li>
                    {t(
                      "setup.wizard.step8.fullVerifyItem4",
                      "DNS redirects resolve to OpenCloudTouch server"
                    )}
                  </li>
                  {ntpServer && (
                    <li>
                      {t("setup.wizard.step8.fullVerifyItem5", "NTP server configured on device")}
                    </li>
                  )}
                </ul>
              </div>
            </div>

            <button
              className="btn btn-primary verification-test-btn"
              onClick={handleFullVerification}
            >
              {Icon.Rocket(20)} {t("setup.wizard.step8.btnRunFullVerify", "Run Full Verification")}
            </button>
          </div>
        )}

        {setupPhase === "post_reboot_verify" && (
          <output className="verify-status">
            <ul className="wz-lines">
              <StatusLine state="done">{t("setup.wizard.step8.pairRestartDone")}</StatusLine>
              {pairStage === "pairing" ? (
                <StatusLine state="run">
                  {t("setup.wizard.step8.pairingNow", { name: deviceName })}
                </StatusLine>
              ) : (
                <>
                  <StatusLine state="done">{t("setup.wizard.step8.paired")}</StatusLine>
                  <StatusLine state="run">
                    {t("setup.wizard.step8.fullVerifying", "Running full system verification...")}
                  </StatusLine>
                </>
              )}
            </ul>
            <span className="wz-progress wz-progress--indeterminate" aria-hidden="true">
              <span className="wz-progress-bar" />
            </span>
            {/* The speaker writes its own files: OCT writes none to it in this step */}
            <span className="reboot-status-hint">{t("setup.wizard.step8.pairHint")}</span>
          </output>
        )}

        {/* Combined Results: verify_setup checks + DNS tests */}
        {setupPhase === "done" && (
          <>
            {/* Pairing came first and succeeded: the checks below follow from it */}
            <output className="wz-status wz-status--success pairing-done">
              <span className="wz-icon" aria-hidden="true">
                {Icon.CircleCheck()}
              </span>
              <div className="wz-status-body">
                <strong className="wz-status-title">
                  {t("setup.wizard.step8.pairedTitle", { name: deviceName })}
                </strong>
                <p>{t("setup.wizard.step8.pairedBody")}</p>
              </div>
            </output>
            {/* Grouped Verify Checks */}
            {verifyChecks.length > 0 && (
              <div className="verify-checklist">
                <h3>{t("setup.wizard.step8.verifyTitle", "Setup Verification")}</h3>
                {/* Ungrouped checks (not hidden, not in any group) */}
                {verifyChecks
                  .filter((c) => !HIDDEN_CHECKS.has(c.name) && !GROUPED_CHECKS.has(c.name))
                  .map((check) => (
                    <div
                      key={check.name}
                      className={`verify-check-item ${check.passed ? "passed" : "failed"}`}
                    >
                      {checkIcon(check.passed)}
                      <span className="check-message">{getCheckMessage(check)}</span>
                    </div>
                  ))}
                {/* Grouped checks by file */}
                {CHECK_GROUPS.map((group) => {
                  const groupChecks = verifyChecks.filter(
                    (c) => group.checks.includes(c.name) && !HIDDEN_CHECKS.has(c.name)
                  );
                  if (groupChecks.length === 0) return null;
                  return (
                    <div key={group.labelKey} className="verify-group">
                      <div className="verify-group-header verify-group-title">
                        {t(group.labelKey)}:
                      </div>
                      <div className="verify-group-items">
                        {groupChecks.map((check) => (
                          <div
                            key={check.name}
                            className={`verify-check-item ${check.passed ? "passed" : "failed"}`}
                          >
                            {checkIcon(check.passed)}
                            <span className="check-message">{getCheckMessage(check)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Test Results — Summary */}
            {testResults.length > 0 && (
              <div className="verification-results">
                <h3 className="verification-title">{t("setup.wizard.step8.resultsTitle")}</h3>

                <div className="verification-summary-list">
                  <div className={`verify-check-item ${summaryConfigPassed ? "passed" : "failed"}`}>
                    {checkIcon(summaryConfigPassed)}
                    <span className="check-message">
                      {t("setup.wizard.step8.summaryConfigCorrect")}
                    </span>
                  </div>
                  <div
                    className={`verify-check-item ${summaryRedirectsPassed ? "passed" : "failed"}`}
                  >
                    {checkIcon(summaryRedirectsPassed)}
                    <span className="check-message">
                      {t("setup.wizard.step8.summaryRedirectsCorrect")}
                    </span>
                  </div>
                  <div
                    className={`verify-check-item ${summarySourcesPassed ? "passed" : "failed"}`}
                  >
                    {checkIcon(summarySourcesPassed)}
                    <span className="check-message">
                      {t("setup.wizard.step8.summarySourcesPresent")}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Overall Result */}
            {allTestsPassed ? (
              <output className="verification-success wz-result">
                <div className="success-icon">{Icon.PartyPopper(28)}</div>
                <h3 className="success-title">{t("setup.wizard.step8.allPassedTitle")}</h3>
                <p className="success-message">{t("setup.wizard.step8.allPassedMessage")}</p>
                <button
                  className="btn btn-secondary verification-retry-btn"
                  onClick={handleFullVerification}
                >
                  {Icon.Rotate()}{" "}
                  {t("setup.wizard.step8.btnRetryFullVerify", "Run Verification Again")}
                </button>
              </output>
            ) : (
              <div className="verification-failed wz-result wz-result--warning" role="alert">
                <div className="failed-icon">{Icon.Alert(28)}</div>
                <h3 className="failed-title">{t("setup.wizard.step8.someFailedTitle")}</h3>
                <p className="failed-message">{t("setup.wizard.step8.someFailedMessage")}</p>
                <button
                  className="btn btn-secondary verification-retry-btn"
                  onClick={handleFullVerification}
                >
                  {Icon.Rotate()}{" "}
                  {t("setup.wizard.step8.btnRetryFullVerify", "Run Verification Again")}
                </button>
                {onSkip && (
                  <button className="btn btn-ghost verification-skip-btn" onClick={onSkip}>
                    {t("setup.wizard.step8.btnSkip")}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </WizardStep>
  );
}
