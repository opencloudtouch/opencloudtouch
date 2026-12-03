/**
 * Step 8: Verification & Test (tracker step 7, "Prüfung")
 *
 * Flow: Finalize → Reboot (mandatory) → Post-reboot full verification
 * Props, state machine, API calls, 100 s reboot wait, check mapping and t() keys unchanged. The three phases are numbered
 * cards with a state badge (symbol and word); the 100 s wait is the library Countdown (timestamp based, announced politely),
 * result rows are ChecklistResults, the overall result is a ResultCard.
 */
import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { verifyRedirect, rebootDevice, finalizeDevice, verifySetup } from "../../api/wizard";
import type { VerifyCheck, FinalizeResponse } from "../../api/wizard";
import WizardStep from "./WizardStep";
import { Icon } from "./Icon";
import {
  Alert,
  Badge,
  Button,
  ChecklistGroup,
  ChecklistGroupHeading,
  ChecklistResults,
  Countdown,
  ProgressBar,
  ResultCard,
  StateBox,
  cx,
  type CheckResult,
} from "../../ui";
import "./wizard-base.css";
import "./Step8Verification.css";
import { userErrorMessage } from "../../utils/errorMessages";

interface Step8Props {
  readonly deviceIp: string;
  readonly deviceId: string;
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
/** Wording for the UUID line: kept from the device, newly set, or replaced after a collision. */
function uuidMessageKey(source: FinalizeResponse["uuid_source"]): string {
  if (source === "existing") return "setup.wizard.step8.finalizeUuidKept";
  if (source === "collision_fallback") return "setup.wizard.step8.finalizeUuidReplaced";
  return "setup.wizard.step8.finalizeUuid";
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
  octIp,
  ntpServer,
  onNext,
  onPrevious,
  onSkip,
}: Step8Props) {
  const { t } = useTranslation();
  const [testResults, setTestResults] = useState<TestResult[]>([]);
  const [allTestsPassed, setAllTestsPassed] = useState(false);

  type RebootState = "idle" | "rebooting" | "waiting" | "done" | "error";
  const [rebootState, setRebootState] = useState<RebootState>("idle");
  const [rebootError, setRebootError] = useState("");

  // Finalize & Verify state (Issue #184)
  type SetupPhase =
    | "idle"
    | "finalizing"
    | "done_finalize"
    | "rebooting"
    | "post_reboot_verify"
    | "done"
    | "error";
  const [setupPhase, setSetupPhase] = useState<SetupPhase>("idle");
  const [finalizeResult, setFinalizeResult] = useState<FinalizeResponse | null>(null);
  const [verifyChecks, setVerifyChecks] = useState<VerifyCheck[]>([]);
  const [setupError, setSetupError] = useState("");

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

  const handleFinalizeAndVerify = async () => {
    setSetupPhase("finalizing");
    setSetupError("");
    setFinalizeResult(null);
    setVerifyChecks([]);

    try {
      // Phase 1: Finalize (UUID + Sources.xml + SystemConfigurationDB.xml)
      const finResult = await finalizeDevice({
        device_ip: deviceIp,
        device_id: deviceId,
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
      setRebootState("waiting");
    } catch (err) {
      const msg = userErrorMessage(err);
      setRebootError(msg);
      setRebootState("error");
    }
  };

  const handleFullVerification = async () => {
    setSetupPhase("post_reboot_verify");
    setVerifyChecks([]);
    setTestResults([]);
    setAllTestsPassed(false);
    setSetupError("");

    try {
      // Phase 1: Run verify_setup (11 comprehensive checks)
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

  // Phase cards: state of each numbered phase (symbol and word, never colour alone)
  let currentPhase = 1;
  if (finalizeResult?.success) currentPhase = rebootState === "done" ? 3 : 2;
  const hasError = setupPhase === "error" || rebootState === "error";
  type PhaseState = "done" | "active" | "pending" | "error";
  const phaseState = (n: number): PhaseState => {
    if (n === 3 && setupPhase === "done" && !allTestsPassed) return "error";
    if (n < currentPhase || (n === 3 && allTestsPassed)) return "done";
    if (n === currentPhase) return hasError ? "error" : "active";
    return "pending";
  };

  const resultStatusLabels = {
    pass: t("setup.wizard.step8.resultStatus.pass", "Passed"),
    fail: t("setup.wizard.step8.resultStatus.fail", "Failed"),
    warn: t("setup.wizard.step8.resultStatus.warn", "Warning"),
    pending: t("setup.wizard.step8.resultStatus.pending", "Open"),
  };
  const toResult = (passed: boolean, text: ReactNode, id: string): CheckResult => ({
    id,
    status: passed ? "pass" : "fail",
    text,
  });

  const finalizeResults: CheckResult[] = finalizeResult?.success
    ? [
        toResult(
          true,
          t(uuidMessageKey(finalizeResult.uuid_source), { uuid: finalizeResult.uuid }),
          "uuid"
        ),
        toResult(finalizeResult.sources_written, t("setup.wizard.step8.finalizeSources"), "sources"),
        toResult(true, t("setup.wizard.step8.finalizeSystemConfig"), "systemconfig"),
      ]
    : [];
  const checkResult = (check: VerifyCheck): CheckResult =>
    toResult(check.passed, getCheckMessage(check), check.name);
  const ungroupedChecks = verifyChecks.filter(
    (c) => !HIDDEN_CHECKS.has(c.name) && !GROUPED_CHECKS.has(c.name)
  );
  const summaryResults: CheckResult[] = [
    toResult(summaryConfigPassed, t("setup.wizard.step8.summaryConfigCorrect"), "config"),
    toResult(summaryRedirectsPassed, t("setup.wizard.step8.summaryRedirectsCorrect"), "redirects"),
    toResult(summarySourcesPassed, t("setup.wizard.step8.summarySourcesPresent"), "sources"),
  ];

  const phaseCard = (n: number, key: string, fallback: string, children?: ReactNode) => (
    <PhaseCard
      n={n}
      title={t(key, fallback)}
      state={phaseState(n)}
      stateLabels={{
        pending: t("setup.wizard.step8.phaseState.pending", "Open"),
        active: t("setup.wizard.step8.phaseState.active", "In progress"),
        done: t("setup.wizard.step8.phaseState.done", "Done"),
        error: t("setup.wizard.step8.phaseState.error", "Error"),
      }}
    >
      {children}
    </PhaseCard>
  );

  const showReboot = setupPhase === "done_finalize" || rebootState !== "idle";
  const showVerifyStart =
    rebootState === "done" && setupPhase !== "post_reboot_verify" && setupPhase !== "done";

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
      <div className="verification wizard-stack">
        {/* Phase 1: Finalize */}
        {phaseCard(
          1,
          PHASES[0]!.key,
          PHASES[0]!.fallback,
          <>
            {setupPhase === "idle" && (
              <div className="finalize-section">
                <Button onClick={handleFinalizeAndVerify}>
                  {t("setup.wizard.step8.btnFinalize", "Finalize Device Setup")}
                </Button>
              </div>
            )}

            {setupPhase === "finalizing" && (
              <StateBox
                className="finalize-status"
                variant="loading"
                inline
                compact
                headingLevel={4}
                title={t("setup.wizard.step8.finalizing", "Setting up device...")}
              />
            )}

            {setupPhase === "error" && (
              <Alert
                variant="error"
                emphasis="loud"
                className="setup-error"
                actions={
                  <Button variant="secondary" onClick={handleFinalizeAndVerify}>
                    {t("setup.wizard.step8.btnRetryFinalize", "Retry")}
                  </Button>
                }
              >
                {setupError}
              </Alert>
            )}

            {finalizeResult?.success && (
              <div className="verify-checklist">
                <ChecklistResults
                  aria-label={t(PHASES[0]!.key, PHASES[0]!.fallback)}
                  results={finalizeResults}
                  statusLabels={resultStatusLabels}
                />
              </div>
            )}
          </>
        )}

        {/* Phase 2: Reboot, visible after finalize succeeds */}
        {phaseCard(
          2,
          PHASES[1]!.key,
          PHASES[1]!.fallback,
          showReboot ? (
            <div className="reboot-section">
              <p className="reboot-hint">
                <span className="reboot-icon" aria-hidden="true">
                  {Icon.Rotate(18)}
                </span>{" "}
                <strong>{t("setup.wizard.step8.rebootHeader")}</strong>{" "}
                {t(
                  "setup.wizard.step8.rebootMandatoryHint",
                  "A reboot is required for the configuration changes to take effect. The device must restart before verification."
                )}
              </p>

              {rebootState === "idle" && setupPhase === "done_finalize" && (
                <div className="reboot-action">
                  <Button className="reboot-btn" icon={Icon.Rotate(18)} onClick={handleReboot}>
                    {t("setup.wizard.step8.btnReboot")}
                  </Button>
                </div>
              )}

              {rebootState === "rebooting" && (
                <StateBox
                  className="reboot-status reboot-status--progress"
                  variant="loading"
                  inline
                  compact
                  headingLevel={4}
                  title={t("setup.wizard.step8.rebootRebooting")}
                />
              )}

              {rebootState === "waiting" && (
                <div className="reboot-status reboot-status--waiting">
                  <Countdown
                    seconds={REBOOT_WAIT_SECONDS}
                    noPause
                    expireTo="done"
                    title={t("setup.wizard.step8.rebootWaiting")}
                    labels={{ pause: "", resume: "", check: "", checking: "", retry: "" }}
                    announcements={{
                      remaining: (seconds) => t("setup.countdown.remaining", { seconds }),
                    }}
                    barLabel={t("setup.wizard.step8.rebootWaiting")}
                    onDone={() => setRebootState("done")}
                  />
                </div>
              )}

              {rebootState === "done" && (
                <Alert variant="success" className="reboot-status reboot-status--done">
                  {t("setup.wizard.step8.rebootDone")}
                </Alert>
              )}

              {rebootState === "error" && (
                <Alert
                  variant="error"
                  emphasis="loud"
                  className="reboot-status reboot-status--error"
                  actions={
                    <Button variant="secondary" className="reboot-retry" onClick={handleReboot}>
                      {t("setup.wizard.step8.btnRetryReboot")}
                    </Button>
                  }
                >
                  {rebootError}
                </Alert>
              )}
            </div>
          ) : undefined
        )}

        {/* Phase 3: Post-reboot full verification, visible after the reboot completes */}
        {phaseCard(
          3,
          PHASES[2]!.key,
          PHASES[2]!.fallback,
          <>
            {showVerifyStart && (
              <div className="verification-start">
                <h4 className="ui-label">
                  {t("setup.wizard.step8.fullVerifyTitle", "Full System Verification")}
                </h4>
                <ul className="verification-info">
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

                <Button
                  className="verification-test-btn"
                  icon={Icon.Rocket(18)}
                  onClick={handleFullVerification}
                >
                  {t("setup.wizard.step8.btnRunFullVerify", "Run Full Verification")}
                </Button>
              </div>
            )}

            {setupPhase === "post_reboot_verify" && (
              <div className="verify-status" role="status" aria-live="polite">
                <ProgressBar
                  indeterminate
                  showElapsed
                  label={t("setup.wizard.step8.fullVerifying", "Running full system verification...")}
                />
              </div>
            )}

            {/* Combined results: verify_setup checks + DNS tests */}
            {setupPhase === "done" && (
              <>
                {verifyChecks.length > 0 && (
                  <div className="verify-checklist">
                    <ChecklistGroup>
                      <ChecklistGroupHeading>
                        {t("setup.wizard.step8.verifyTitle", "Setup Verification")}
                      </ChecklistGroupHeading>
                      {ungroupedChecks.length > 0 && (
                        <ChecklistResults
                          aria-label={t("setup.wizard.step8.verifyTitle", "Setup Verification")}
                          results={ungroupedChecks.map(checkResult)}
                          statusLabels={resultStatusLabels}
                        />
                      )}
                      {CHECK_GROUPS.map((group) => {
                        const groupChecks = verifyChecks.filter(
                          (c) => group.checks.includes(c.name) && !HIDDEN_CHECKS.has(c.name)
                        );
                        if (groupChecks.length === 0) return null;
                        return (
                          <div key={group.labelKey} className="verify-group">
                            <p className="ui-label verify-group-title">{t(group.labelKey)}</p>
                            <ChecklistResults
                              aria-label={t(group.labelKey)}
                              results={groupChecks.map(checkResult)}
                              statusLabels={resultStatusLabels}
                            />
                          </div>
                        );
                      })}
                    </ChecklistGroup>
                  </div>
                )}

                {testResults.length > 0 && (
                  <div className="verification-results">
                    <ChecklistGroup>
                      <ChecklistGroupHeading>
                        {t("setup.wizard.step8.resultsTitle")}
                      </ChecklistGroupHeading>
                      <ChecklistResults
                        className="verification-summary-list"
                        aria-label={t("setup.wizard.step8.resultsTitle")}
                        results={summaryResults}
                        statusLabels={resultStatusLabels}
                      />
                    </ChecklistGroup>
                  </div>
                )}

                {/* Overall result */}
                {allTestsPassed ? (
                  <ResultCard
                    className="verification-success"
                    tone="success"
                    title={t("setup.wizard.step8.allPassedTitle")}
                    message={t("setup.wizard.step8.allPassedMessage")}
                  />
                ) : (
                  <ResultCard
                    className="verification-failed"
                    tone="warning"
                    title={t("setup.wizard.step8.someFailedTitle")}
                    message={t("setup.wizard.step8.someFailedMessage")}
                    actions={
                      <>
                        <Button
                          variant="secondary"
                          className="verification-retry-btn"
                          icon={Icon.Rotate(18)}
                          onClick={handleFullVerification}
                        >
                          {t("setup.wizard.step8.btnRetryFullVerify", "Run Verification Again")}
                        </Button>
                        {onSkip && (
                          <Button
                            variant="ghost"
                            className="verification-skip-btn"
                            onClick={onSkip}
                          >
                            {t("setup.wizard.step8.btnSkip")}
                          </Button>
                        )}
                      </>
                    }
                  />
                )}
              </>
            )}
          </>
        )}
      </div>
    </WizardStep>
  );
}

const REBOOT_WAIT_SECONDS = 100;

interface PhaseCardProps {
  readonly n: number;
  readonly title: string;
  readonly state: "done" | "active" | "pending" | "error";
  readonly stateLabels: Record<"done" | "active" | "pending" | "error", string>;
  readonly children?: ReactNode;
}

/** Numbered card of one verification phase: number, title, state badge (symbol and word) and the phase content. */
function PhaseCard({ n, title, state, stateLabels, children }: PhaseCardProps) {
  const id = useId();
  const badge = {
    done: { variant: "success", icon: Icon.Check(14) },
    active: { variant: "info", icon: Icon.Hourglass(14) },
    pending: { variant: "neutral", icon: Icon.Clock(14) },
    error: { variant: "danger", icon: Icon.X(14) },
  } as const;
  return (
    <section
      className={cx("verify-phase", `verify-phase--${state}`)}
      aria-labelledby={id}
      aria-current={state === "active" ? "step" : undefined}
    >
      <header className="verify-phase-head">
        <span className="verify-phase-num" aria-hidden="true">
          {n}
        </span>
        <h3 className="ui-h3 verify-phase-title" id={id}>
          {title}
        </h3>
        <Badge size="small" variant={badge[state].variant} icon={badge[state].icon}>
          {stateLabels[state]}
        </Badge>
      </header>
      {children ? <div className="verify-phase-body">{children}</div> : null}
    </section>
  );
}
