/**
 * Step 8: Verification & Test (tracker step 7, "Prüfung")
 *
 * Flow: Finalize → Reboot (mandatory) → Pair account (setMargeAccount) → Post-reboot full verification
 * Props, state machine, API calls, 100 s countdown, check mapping and t() keys unchanged.
 * Markup/classNames/icons only, plus:
 *  - a three-segment phase indicator at the top (fixed height, never changes size),
 *  - `nextDisabledReason` (new key setup.wizard.step8.nextDisabled),
 *  - a countdown progress bar (aria-hidden, no text).
 * Accessibility (WIZ-06, WIZ-09, WIZ-10):
 *  - an action button stays in place (aria-disabled) while its action runs; when a result removes it,
 *    focus moves to a named successor (next action, status, result heading or retry button),
 *  - progress and results are announced in one persistent live region; role="alert" only wraps new
 *    error text, never buttons,
 *  - check rows are list items with a pass/fail word, not only an icon and a colour.
 * Reboot outcome (WIZ-03): the reboot counts as done only when the speaker is observed back: the live
 * event stream reports it offline and then connected again, or, once the expected time is over, the
 * read-only diagnosis finds it answering with its identity. The 100 s timer only drives the "still
 * waiting" state; after it the step says that the speaker has not answered yet and offers "Check again"
 * (plus an automatic re-check every 15 s). The remaining time is readable text, not only a picture.
 * `onBusyChange` reports the reboot (sent until back or failed) so the wizard locks the header reboot (WIZ-16).
 * State model (WIZ-01): finalize result, reboot start/outcome and the verification live in the wizard store
 * (`saved`). Re-entering the step shows them; a reboot that is still pending resumes its wait from the stored
 * start time instead of starting the 100 s again (and no second reboot is sent).
 */
import { useState, useEffect, useRef, useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  verifyRedirect,
  rebootDevice,
  finalizeDevice,
  pairAccount,
  verifySetup,
} from "../../api/wizard";
import type { VerifyCheck, FinalizeResponse } from "../../api/wizard";
import WizardStep from "./WizardStep";
import { Icon } from "./Icon";
import WizardLiveStatus from "./WizardLiveStatus";
import { getDeviceDiagnosis } from "../../api/diagnostics";
import { useDeviceEventContext } from "../../contexts/DeviceEventContext";
import { isOfflineConnection } from "../../hooks/useDeviceEvents";
import "./wizard-base.css";
import "./Step8Verification.css";
import { userErrorMessage } from "../../utils/errorMessages";
import type { RedirectTestResult, VerifySaved } from "./setupWizardStore";

interface Step8Props {
  readonly deviceIp: string;
  readonly deviceId: string;
  readonly octIp: string;
  /** NTP server applied in the (optional, skippable) NTP step — null if skipped. */
  readonly ntpServer: string | null;
  readonly onNext: () => void;
  readonly onPrevious: () => void;
  readonly onSkip?: () => void;
  /** Reports while the step's own reboot runs (sent, speaker not back yet), see WIZ-16. */
  readonly onBusyChange?: (busy: boolean) => void;
  /** The step's stored result from an earlier visit or before a reload (WIZ-01). */
  readonly saved?: VerifySaved;
  /** Reports finalize, reboot and verification results to the wizard store. */
  readonly onSave?: (value: VerifySaved) => void;
}

/** Expected restart time: drives the "still waiting" display only, never the outcome. */
export const REBOOT_EXPECTED_SECONDS = 100;
/** After the expected time, check again this often until the speaker answers. */
export const REBOOT_RECHECK_MS = 15_000;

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

/** Focus `el` only when the previously focused control was removed (focus fell back to <body>). */
function focusIfLost(el: HTMLElement | null) {
  const active = document.activeElement;
  if (!active || active === document.body) el?.focus();
}

type TestResult = RedirectTestResult;

type RebootState = "idle" | "rebooting" | "waiting" | "checking" | "late" | "done" | "error";
type SetupPhase =
  | "idle"
  | "finalizing"
  | "done_finalize"
  | "rebooting"
  | "post_reboot_verify"
  | "done"
  | "error";

/** Seconds of the expected restart time left since `sentAt` (0 when it is over). */
function remainingRebootSeconds(sentAt: number): number {
  const elapsed = Math.floor((Date.now() - sentAt) / 1000);
  return Math.max(0, REBOOT_EXPECTED_SECONDS - elapsed);
}

/** Where a re-entered step continues: the stored results decide, never a fresh start. */
function initialPhases(saved: VerifySaved | undefined): {
  setupPhase: SetupPhase;
  rebootState: RebootState;
  countdown: number;
} {
  let setupPhase: SetupPhase = "idle";
  if (saved?.verified) setupPhase = "done";
  else if (saved?.finalizeResult?.success) setupPhase = "done_finalize";
  let rebootState: RebootState = "idle";
  let countdown = 0;
  if (saved?.rebootDone) rebootState = "done";
  else if (saved?.rebootSentAt) {
    countdown = remainingRebootSeconds(saved.rebootSentAt);
    rebootState = countdown > 0 ? "waiting" : "checking";
  }
  return { setupPhase, rebootState, countdown };
}

export default function Step8Verification({
  deviceIp,
  deviceId,
  octIp,
  ntpServer,
  onNext,
  onPrevious,
  onSkip,
  onBusyChange,
  saved,
  onSave,
}: Readonly<Step8Props>) {
  const { t, i18n } = useTranslation();
  const [initial] = useState(() => initialPhases(saved));
  const [testResults, setTestResults] = useState<TestResult[]>(saved?.testResults ?? []);
  const [allTestsPassed, setAllTestsPassed] = useState(saved?.allTestsPassed ?? false);

  // waiting: within the expected time; checking: first check after it; late: not observed back yet
  const [rebootState, setRebootState] = useState<RebootState>(initial.rebootState);
  const [rebootSentAt, setRebootSentAt] = useState<number | null>(saved?.rebootSentAt ?? null);
  const [rechecking, setRechecking] = useState(false);
  const rebootSeenRef = useRef(false);
  const { subscribe } = useDeviceEventContext();
  const [rebootCountdown, setRebootCountdown] = useState(initial.countdown);
  const [rebootError, setRebootError] = useState("");
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Finalize & Verify state (Issue #184)
  const [setupPhase, setSetupPhase] = useState<SetupPhase>(initial.setupPhase);
  const [finalizeResult, setFinalizeResult] = useState<FinalizeResponse | null>(
    saved?.finalizeResult ?? null
  );
  const [verifyChecks, setVerifyChecks] = useState<VerifyCheck[]>(saved?.verifyChecks ?? []);
  const [setupError, setSetupError] = useState("");

  // Focus successors for controls that disappear when their action finishes (WIZ-06)
  const finalizeBtnRef = useRef<HTMLButtonElement>(null);
  const rebootBtnRef = useRef<HTMLButtonElement>(null);
  const rebootStatusRef = useRef<HTMLDivElement>(null);
  const rebootRetryRef = useRef<HTMLButtonElement>(null);
  const recheckBtnRef = useRef<HTMLButtonElement>(null);
  const verifyBtnRef = useRef<HTMLButtonElement>(null);
  const setupRetryRef = useRef<HTMLButtonElement>(null);
  const resultHeadingRef = useRef<HTMLHeadingElement>(null);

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

  useEffect(() => {
    return () => {
      if (countdownRef.current) clearInterval(countdownRef.current);
    };
  }, []);

  useEffect(() => {
    if (setupPhase === "finalizing") focusIfLost(finalizeBtnRef.current);
    else if (setupPhase === "done_finalize") focusIfLost(rebootBtnRef.current);
    else if (setupPhase === "post_reboot_verify") focusIfLost(verifyBtnRef.current);
    else if (setupPhase === "error") focusIfLost(setupRetryRef.current);
    else if (setupPhase === "done") focusIfLost(resultHeadingRef.current);
  }, [setupPhase]);

  const rebootPending =
    rebootState === "rebooting" ||
    rebootState === "waiting" ||
    rebootState === "checking" ||
    rebootState === "late";
  useEffect(() => {
    onBusyChange?.(rebootPending);
  }, [rebootPending, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  const stopCountdown = () => {
    if (countdownRef.current) clearInterval(countdownRef.current);
    countdownRef.current = null;
  };

  /** Count the expected restart time down; at 0 the outcome check takes over. */
  const startCountdown = (seconds: number) => {
    stopCountdown();
    setRebootCountdown(seconds);
    countdownRef.current = setInterval(() => {
      setRebootCountdown((prev) => {
        if (prev <= 1) {
          stopCountdown();
          // The timer only ends the waiting display; the outcome comes from the check
          setRebootState((state) => (state === "waiting" ? "checking" : state));
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  // Re-entered while the reboot is pending: resume the wait from the stored start time
  useEffect(() => {
    if (initial.rebootState === "waiting") startCountdown(initial.countdown);
  }, []); // eslint-disable-line @eslint-react/exhaustive-deps

  // Report the results to the wizard store, so "Back" and a reload keep them
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  useEffect(() => {
    onSaveRef.current?.({
      finalizeResult,
      rebootSentAt: rebootState === "done" ? null : rebootSentAt,
      rebootDone: rebootState === "done",
      verifyChecks,
      testResults,
      allTestsPassed,
      verified: setupPhase === "done",
    });
  }, [
    finalizeResult,
    rebootSentAt,
    rebootState,
    verifyChecks,
    testResults,
    allTestsPassed,
    setupPhase,
  ]);

  /** The speaker was observed back: end the wait. */
  const markBack = useCallback(() => {
    if (countdownRef.current) clearInterval(countdownRef.current);
    countdownRef.current = null;
    setRebootCountdown(0);
    setRebootState("done");
  }, []);

  /** Ask the read-only diagnosis whether the speaker answers with its identity. */
  const checkSpeakerBack = useCallback(async (): Promise<boolean> => {
    try {
      const codes = new Set((await getDeviceDiagnosis(deviceId)).findings.map((f) => f.code));
      return codes.has("reachable.ok") && codes.has("identity.ok");
    } catch {
      return false;
    }
  }, [deviceId]);

  const observing =
    rebootState === "waiting" || rebootState === "checking" || rebootState === "late";

  // Live event stream: offline, then connected again, is the speaker coming back
  useEffect(() => {
    if (!observing) return undefined;
    return subscribe("connection", deviceId, (data) => {
      if (isOfflineConnection(data.connection_state)) rebootSeenRef.current = true;
      else if (data.connection_state === "connected" && rebootSeenRef.current) markBack();
    });
  }, [observing, subscribe, deviceId, markBack]);

  // The expected time is over: check once; not back yet means "late", never "done"
  useEffect(() => {
    if (rebootState !== "checking") return undefined;
    let cancelled = false;
    void checkSpeakerBack().then((back) => {
      if (cancelled) return;
      if (back) markBack();
      else setRebootState((prev) => (prev === "checking" ? "late" : prev));
    });
    return () => {
      cancelled = true;
    };
  }, [rebootState, checkSpeakerBack, markBack]);

  const handleRecheck = useCallback(async () => {
    if (rechecking) return;
    setRechecking(true);
    const back = await checkSpeakerBack();
    setRechecking(false);
    if (back) markBack();
  }, [rechecking, checkSpeakerBack, markBack]);

  // While late, keep checking on a slow interval
  useEffect(() => {
    if (rebootState !== "late") return undefined;
    const timer = setInterval(() => void handleRecheck(), REBOOT_RECHECK_MS);
    return () => clearInterval(timer);
  }, [rebootState, handleRecheck]);

  useEffect(() => {
    if (rebootState === "rebooting") focusIfLost(rebootBtnRef.current);
    else if (rebootState === "waiting") focusIfLost(rebootStatusRef.current);
    else if (rebootState === "error") focusIfLost(rebootRetryRef.current);
    else if (rebootState === "done") {
      // The countdown ended: offer the next action to a user who is still on the status
      if (document.activeElement === rebootStatusRef.current) verifyBtnRef.current?.focus();
      else focusIfLost(verifyBtnRef.current);
    }
  }, [rebootState]);

  const handleFinalizeAndVerify = async () => {
    if (setupPhase === "finalizing") return;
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
    if (rebootState === "rebooting") return;
    setRebootState("rebooting");
    setRebootError("");
    stopCountdown();
    rebootSeenRef.current = false;
    try {
      await rebootDevice({ ip: deviceIp });
      setRebootSentAt(Date.now());
      setRebootState("waiting");
      startCountdown(REBOOT_EXPECTED_SECONDS);
    } catch (err) {
      const msg = userErrorMessage(err);
      setRebootError(msg);
      setRebootSentAt(null);
      setRebootState("error");
    }
  };

  const handleFullVerification = async () => {
    if (setupPhase === "post_reboot_verify") return;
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
  const ungroupedChecks = verifyChecks.filter(
    (c) => !HIDDEN_CHECKS.has(c.name) && !GROUPED_CHECKS.has(c.name)
  );
  const summarySourcesPassed =
    verifyChecks.find((c) => c.name === "sources_complete")?.passed ?? false;

  // Phase indicator (display only)
  let currentPhase = 1;
  if (finalizeResult?.success) currentPhase = rebootState === "done" ? 3 : 2;
  const phaseState = (n: number): "done" | "active" | "pending" => {
    if (n < currentPhase || (n === 3 && allTestsPassed)) return "done";
    return n === currentPhase ? "active" : "pending";
  };

  // Icon for sighted users, a pass/fail word for everyone else (WIZ-10)
  const checkIcon = (passed: boolean) => (
    <>
      <span className="check-icon wz-icon" aria-hidden="true">
        {passed ? Icon.Check(18) : Icon.X(18)}
      </span>
      <span className="visually-hidden">
        {passed
          ? t("setup.wizard.step8.checkStatePassed")
          : t("setup.wizard.step8.checkStateFailed")}
      </span>
    </>
  );

  // One persistent live region for progress and results; errors use role="alert" instead
  let liveMessage = "";
  if (setupPhase === "finalizing") {
    liveMessage = t("setup.wizard.step8.finalizing", "Setting up device...");
  } else if (setupPhase === "post_reboot_verify") {
    liveMessage = t("setup.wizard.step8.fullVerifying", "Running full system verification...");
  } else if (setupPhase === "done") {
    liveMessage = allTestsPassed
      ? t("setup.wizard.step8.allPassedTitle")
      : t("setup.wizard.step8.someFailedTitle");
  } else if (setupPhase !== "error") {
    if (rebootState === "rebooting") liveMessage = t("setup.wizard.step8.rebootRebooting");
    else if (rebootState === "waiting") liveMessage = t("setup.wizard.step8.rebootWaiting");
    else if (rebootState === "checking") liveMessage = t("setup.wizard.step8.rebootChecking");
    else if (rebootState === "late") liveMessage = t("setup.wizard.step8.rebootLate");
    else if (rebootState === "done") liveMessage = t("setup.wizard.step8.rebootDone");
  }
  const finalizing = setupPhase === "finalizing";
  const rebooting = rebootState === "rebooting";
  const verifying = setupPhase === "post_reboot_verify";

  return (
    <WizardStep
      stepNumber={7}
      title={t("setup.wizard.step8.title")}
      description={t("setup.wizard.step8.description")}
      warning={t("setup.wizard.step8.warning")}
      onNext={onNext}
      onPrevious={onPrevious}
      isNextDisabled={!allTestsPassed}
      nextDisabledReason={t("setup.wizard.step8.nextDisabled")}
    >
      <div className="verification">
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

        {/* Phase 1: Finalize Section */}
        <WizardLiveStatus message={liveMessage} />

        {/* The button stays (aria-disabled) while finalizing, so focus is not lost */}
        {(setupPhase === "idle" || finalizing) && (
          <div className="finalize-section">
            <button
              ref={finalizeBtnRef}
              className="btn btn-primary"
              onClick={handleFinalizeAndVerify}
              aria-disabled={finalizing || undefined}
              aria-busy={finalizing || undefined}
            >
              {finalizing && <span className="spinner-small" />}
              {t("setup.wizard.step8.btnFinalize", "Finalize Device Setup")}
            </button>
          </div>
        )}

        {finalizing && (
          <div className="finalize-status wz-status">
            <span className="spinner-small" />
            {t("setup.wizard.step8.finalizing", "Setting up device...")}
          </div>
        )}

        {setupPhase === "error" && (
          <div className="setup-error wz-status wz-status--error">
            <div className="failed-icon" aria-hidden="true">
              {Icon.Alert()}
            </div>
            <p role="alert">{setupError}</p>
            <button
              ref={setupRetryRef}
              className="btn btn-secondary"
              onClick={handleFinalizeAndVerify}
            >
              {t("setup.wizard.step8.btnRetryFinalize", "Retry")}
            </button>
          </div>
        )}

        {finalizeResult?.success && (
          <ul className="verify-checklist wz-check-list">
            <li className="verify-check-item passed">
              {checkIcon(true)}
              <span className="check-message">
                {t(uuidMessageKey(finalizeResult.uuid_source), { uuid: finalizeResult.uuid })}
              </span>
            </li>
            <li
              className={`verify-check-item ${finalizeResult.sources_written ? "passed" : "failed"}`}
            >
              {checkIcon(finalizeResult.sources_written)}
              <span className="check-message">{t("setup.wizard.step8.finalizeSources")}</span>
            </li>
            <li className="verify-check-item passed">
              {checkIcon(true)}
              <span className="check-message">{t("setup.wizard.step8.finalizeSystemConfig")}</span>
            </li>
            {finalizeResult.language_changed && (
              <li className="verify-check-item passed">
                {checkIcon(true)}
                <span className="check-message">{t("setup.wizard.step8.finalizeLanguageSet")}</span>
              </li>
            )}
            {finalizeResult.language_error && (
              <li className="verify-check-item failed">
                {checkIcon(false)}
                <span className="check-message">
                  {t("setup.wizard.step8.finalizeLanguageFailed")}
                </span>
              </li>
            )}
          </ul>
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

            {(rebootState === "idle" || rebooting) && setupPhase === "done_finalize" && (
              <div className="reboot-action">
                <button
                  ref={rebootBtnRef}
                  className="btn btn-primary reboot-btn"
                  onClick={handleReboot}
                  aria-disabled={rebooting || undefined}
                  aria-busy={rebooting || undefined}
                >
                  {Icon.Rotate()} {t("setup.wizard.step8.btnReboot")}
                </button>
              </div>
            )}

            {rebooting && (
              <div className="reboot-status reboot-status--progress">
                <span className="spinner-small" />
                {t("setup.wizard.step8.rebootRebooting")}
              </div>
            )}

            {/* One element for waiting and done, so focus placed on it survives the end of the countdown.
                Announcements come from the live region above. */}
            {(observing || rebootState === "done") && (
              <div
                ref={rebootStatusRef}
                tabIndex={-1}
                className={`reboot-status reboot-status--${rebootState === "done" ? "done" : "waiting"}`}
              >
                {rebootState === "waiting" && (
                  <>
                    <span className="reboot-countdown" aria-hidden="true">
                      {rebootCountdown}s
                    </span>
                    <span className="reboot-status-text">
                      {t("setup.wizard.step8.rebootWaiting")}
                      <span className="visually-hidden">
                        {" "}
                        {t("setup.wizard.step8.rebootRemaining", { seconds: rebootCountdown })}
                      </span>
                    </span>
                    <span className="reboot-progress" aria-hidden="true">
                      <span
                        className="reboot-progress-bar"
                        style={{
                          width: `${((REBOOT_EXPECTED_SECONDS - rebootCountdown) / REBOOT_EXPECTED_SECONDS) * 100}%`,
                        }}
                      />
                    </span>
                  </>
                )}
                {rebootState === "checking" && (
                  <>
                    <span className="spinner-small" />
                    <span className="reboot-status-text">
                      {t("setup.wizard.step8.rebootChecking")}
                    </span>
                  </>
                )}
                {rebootState === "late" && (
                  <>
                    <span className="wz-icon" aria-hidden="true">
                      {Icon.Alert()}
                    </span>
                    <span className="reboot-status-text">{t("setup.wizard.step8.rebootLate")}</span>
                    <button
                      ref={recheckBtnRef}
                      className="btn btn-secondary reboot-retry"
                      onClick={() => void handleRecheck()}
                      aria-disabled={rechecking || undefined}
                      aria-busy={rechecking || undefined}
                    >
                      {rechecking && <span className="spinner-small" />}
                      {t("setup.wizard.step8.btnRecheckReboot")}
                    </button>
                  </>
                )}
                {rebootState === "done" && (
                  <>
                    <span className="wz-icon" aria-hidden="true">
                      {Icon.CircleCheck()}
                    </span>
                    <span className="reboot-status-text">{t("setup.wizard.step8.rebootDone")}</span>
                  </>
                )}
              </div>
            )}

            {rebootState === "error" && (
              <div className="reboot-status reboot-status--error">
                <span className="wz-icon" aria-hidden="true">
                  {Icon.CircleX()}
                </span>
                <span className="reboot-status-text" role="alert">
                  {rebootError}
                </span>
                <button
                  ref={rebootRetryRef}
                  className="btn btn-secondary reboot-retry"
                  onClick={handleReboot}
                >
                  {t("setup.wizard.step8.btnRetryReboot")}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Phase 3: Post-reboot Full Verification — visible after reboot completes */}
        {rebootState === "done" && setupPhase !== "done" && (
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
              ref={verifyBtnRef}
              className="btn btn-primary verification-test-btn"
              onClick={handleFullVerification}
              aria-disabled={verifying || undefined}
              aria-busy={verifying || undefined}
            >
              {verifying ? <span className="spinner-small" /> : Icon.Rocket(20)}{" "}
              {t("setup.wizard.step8.btnRunFullVerify", "Run Full Verification")}
            </button>
          </div>
        )}

        {setupPhase === "post_reboot_verify" && (
          <div className="verify-status wz-status">
            <span className="spinner-small" />
            {t("setup.wizard.step8.fullVerifying", "Running full system verification...")}
          </div>
        )}

        {/* Combined Results: verify_setup checks + DNS tests */}
        {setupPhase === "done" && (
          <>
            {/* Grouped Verify Checks */}
            {verifyChecks.length > 0 && (
              <div className="verify-checklist">
                <h3>{t("setup.wizard.step8.verifyTitle", "Setup Verification")}</h3>
                {/* Ungrouped checks (not hidden, not in any group) */}
                {ungroupedChecks.length > 0 && (
                  <ul className="wz-check-list verify-group-items">
                    {ungroupedChecks.map((check) => (
                      <li
                        key={check.name}
                        className={`verify-check-item ${check.passed ? "passed" : "failed"}`}
                      >
                        {checkIcon(check.passed)}
                        <span className="check-message">{getCheckMessage(check)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {/* Grouped checks by file */}
                {CHECK_GROUPS.map((group) => {
                  const groupChecks = verifyChecks.filter(
                    (c) => group.checks.includes(c.name) && !HIDDEN_CHECKS.has(c.name)
                  );
                  if (groupChecks.length === 0) return null;
                  return (
                    <div key={group.labelKey} className="verify-group">
                      <div
                        id={`verify-group-${group.labelKey.split(".").pop()}`}
                        className="verify-group-header verify-group-title"
                      >
                        {t(group.labelKey)}:
                      </div>
                      <ul
                        className="wz-check-list verify-group-items"
                        aria-labelledby={`verify-group-${group.labelKey.split(".").pop()}`}
                      >
                        {groupChecks.map((check) => (
                          <li
                            key={check.name}
                            className={`verify-check-item ${check.passed ? "passed" : "failed"}`}
                          >
                            {checkIcon(check.passed)}
                            <span className="check-message">{getCheckMessage(check)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Test Results — Summary */}
            {testResults.length > 0 && (
              <div className="verification-results">
                <h3 className="verification-title">{t("setup.wizard.step8.resultsTitle")}</h3>

                <ul className="verification-summary-list wz-check-list">
                  <li className={`verify-check-item ${summaryConfigPassed ? "passed" : "failed"}`}>
                    {checkIcon(summaryConfigPassed)}
                    <span className="check-message">
                      {t("setup.wizard.step8.summaryConfigCorrect")}
                    </span>
                  </li>
                  <li
                    className={`verify-check-item ${summaryRedirectsPassed ? "passed" : "failed"}`}
                  >
                    {checkIcon(summaryRedirectsPassed)}
                    <span className="check-message">
                      {t("setup.wizard.step8.summaryRedirectsCorrect")}
                    </span>
                  </li>
                  <li className={`verify-check-item ${summarySourcesPassed ? "passed" : "failed"}`}>
                    {checkIcon(summarySourcesPassed)}
                    <span className="check-message">
                      {t("setup.wizard.step8.summarySourcesPresent")}
                    </span>
                  </li>
                </ul>
              </div>
            )}

            {/* Overall Result */}
            {allTestsPassed ? (
              <div className="verification-success wz-result">
                <div className="success-icon" aria-hidden="true">
                  {Icon.PartyPopper(28)}
                </div>
                <h3 ref={resultHeadingRef} tabIndex={-1} className="success-title">
                  {t("setup.wizard.step8.allPassedTitle")}
                </h3>
                <p className="success-message">{t("setup.wizard.step8.allPassedMessage")}</p>
              </div>
            ) : (
              // Announced once through the live region; focus lands on the heading (WIZ-09)
              <div className="verification-failed wz-result wz-result--warning">
                <div className="failed-icon" aria-hidden="true">
                  {Icon.Alert(28)}
                </div>
                <h3 ref={resultHeadingRef} tabIndex={-1} className="failed-title">
                  {t("setup.wizard.step8.someFailedTitle")}
                </h3>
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
