/**
 * Step 5: Config Modification (tracker step 4, "Verbindung")
 * Address, detection and result live in the wizard memory; the change can be applied again, Back is locked while it runs.
 * Additive attributes on #oct-url: inputMode, autoCapitalize, spellCheck, aria-invalid.
 */
import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  modifyConfig,
  ModifyConfigResponse,
  getServerInfo,
  detectStrategy,
  DetectStrategyResponse,
  validateHostname,
  ValidateHostnameResponse,
} from "../../api/wizard";
import WizardStep from "./WizardStep";
import StepNotice from "./StepNotice";
import { Icon } from "./Icon";
import "./wizard-base.css";
import "./Step5ConfigModification.css";
import { userErrorMessage } from "../../utils/errorMessages";
import { isApiErrorInstance } from "../../api/types";
import { useWizardState } from "../../hooks/useWizardState";
import { busyProps } from "../../utils/busy";
import RepeatPanel from "./RepeatPanel";

interface Step5Props {
  deviceId: string;
  deviceIp: string;
  octUrl: string;
  onNext: () => void;
  onPrevious: () => void;
  onConfigModified: (data: ModifyConfigResponse) => void;
  onStrategyDetected?: (strategy: DetectStrategyResponse) => void;
}

// Validation pattern: (protocol)?(hostname|ip)(:port)?
const TARGET_ADDR_PATTERN = /^(https?:\/\/)?([a-zA-Z0-9][a-zA-Z0-9.-]*|[\d.]+)(:\d+)?$/;

function validateTargetAddr(
  value: string,
  t: (key: string) => string
): { valid: boolean; error?: string } {
  if (!value?.trim()) {
    return { valid: false, error: t("setup.wizard.step5.validationEmpty") };
  }

  const trimmed = value.trim();
  if (!TARGET_ADDR_PATTERN.test(trimmed)) {
    return {
      valid: false,
      error: t("setup.wizard.step5.validationInvalid"),
    };
  }

  return { valid: true };
}

export default function Step5ConfigModification({
  deviceId: _deviceId,
  deviceIp,
  octUrl,
  onNext,
  onPrevious,
  onConfigModified,
  onStrategyDetected,
}: Readonly<Step5Props>) {
  const { t } = useTranslation();
  // Address, detection and result live in the wizard memory: going back shows them as they were left
  const [customUrl, setCustomUrl] = useWizardState("config:url", octUrl);
  const [validationError, setValidationError] = useState("");
  const [modifying, setModifying] = useState(false);
  const [modifyData, setModifyData] = useWizardState<ModifyConfigResponse | null>(
    "config:result",
    null
  );
  const [error, setError] = useWizardState("config:error", "");
  const [showDiff, setShowDiff] = useState(false);
  const [strategy, setStrategy] = useWizardState<DetectStrategyResponse | null>(
    "config:strategy",
    null
  );
  const [detecting, setDetecting] = useState(strategy === null);
  const [dnsWarning, setDnsWarning] = useState<ValidateHostnameResponse | null>(null);
  const [serverIp, setServerIp] = useWizardState<string | null>("config:serverIp", null);
  const [bypassDnsCheck, setBypassDnsCheck] = useState(false);
  // The address the speaker got: the field may be edited afterwards without applying it
  const [appliedUrl, setAppliedUrl] = useWizardState<string | null>("config:applied", null);
  const [detectionFailed, setDetectionFailed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const applyRef = useRef<HTMLButtonElement>(null);
  // Retry and "use default" go away with their warning box: the focus moves on before it closes
  const areaRef = useRef<HTMLDivElement>(null);
  const applied = Boolean(modifyData?.success) && appliedUrl === customUrl.trim();

  const detect = async () => {
    setDetectionFailed(false);
    setDetecting(true);
    try {
      const [info, detected] = await Promise.all([getServerInfo(), detectStrategy()]);
      setCustomUrl(info.server_url);
      setServerIp(info.server_ip);
      setStrategy(detected);
      onStrategyDetected?.(detected);
    } catch (err) {
      console.error("strategy detection failed:", err);
      setDetectionFailed(true);
    } finally {
      setDetecting(false);
    }
  };

  /** The user goes on without a detected strategy: no proxy, and the address of this page. */
  const chooseDefault = () => {
    const fallback: DetectStrategyResponse = {
      proxy_available: false,
      strategy: "bmx_and_hosts",
      message: "",
    };
    areaRef.current?.focus();
    setCustomUrl(octUrl);
    setDetectionFailed(false);
    setStrategy(fallback);
    onStrategyDetected?.(fallback);
    requestAnimationFrame(() => inputRef.current?.focus()); // the address field the user now checks
  };

  const retryDetect = () => {
    areaRef.current?.focus();
    void detect();
  };

  // Auto-detect strategy and fill server URL on the first visit (a later visit keeps what the user typed)
  useEffect(() => {
    if (!strategy) void detect();
  }, []); // eslint-disable-line @eslint-react/exhaustive-deps

  const handleInputChange = (value: string) => {
    setCustomUrl(value);
    setValidationError("");
    setDnsWarning(null);
    setBypassDnsCheck(false); // Reset bypass when user changes URL
  };

  /** Extract host (hostname or IP) from URL string (strip protocol and port). */
  const extractHost = (url: string): string | null => {
    const regex = /^(?:https?:\/\/)?([a-zA-Z0-9][a-zA-Z0-9.-]*|[\d.]+)(?::\d+)?$/;
    const match = regex.exec(url.trim());
    if (!match?.[1]) return null;
    return match[1];
  };

  /** Check if a host string is an IP address (not a hostname). */
  const isIpAddress = (host: string): boolean => {
    return /^\d+\.\d+\.\d+\.\d+$/.test(host);
  };

  /** Extract port from URL string (default: 7777). */
  const extractPort = (url: string): number => {
    const regex = /^(?:https?:\/\/)?[a-zA-Z0-9][a-zA-Z0-9.-]*:(\d+)$/;
    const match = regex.exec(url.trim());
    return match?.[1] ? Number.parseInt(match[1], 10) : 7777;
  };

  /** Normalize URL to show what will actually be written (add protocol and port if missing). */
  const normalizeUrl = (url: string): string => {
    const trimmed = url.trim();
    if (!trimmed) return "http://..."; // NOSONAR - placeholder only, not a real URL

    // Pattern: (protocol)?(hostname|ip)(:port)?
    const regex =
      /^(?:(?<protocol>https?):\/\/)?(?<host>[a-zA-Z0-9][a-zA-Z0-9.-]*|[\d.]+)(?::(?<port>\d+))?$/;
    const match = regex.exec(trimmed);

    if (!match?.groups) return trimmed; // Invalid format - show as-is

    const protocol = match.groups.protocol || "http";
    const host = match.groups.host;
    const port = match.groups.port || "7777";

    return `${protocol}://${host}:${port}`;
  };

  /**
   * Perform reachability validation for hostname or IP input.
   * For hostnames: validates DNS resolution and OCT reachability.
   * For IPs: validates only OCT reachability (no DNS check needed).
   * Returns true if validation passed or was bypassed, false if validation failed.
   */
  const performReachabilityCheck = async (
    targetUrl: string,
    shouldBypassDns: boolean
  ): Promise<boolean> => {
    const host = extractHost(targetUrl);
    if (!host || shouldBypassDns) {
      return true; // Skip validation if no host extracted or when bypassed
    }

    try {
      const port = extractPort(targetUrl);
      const isIp = isIpAddress(host);

      const result = await validateHostname({
        hostname: host, // Backend accepts both hostnames and IPs
        port,
        expected_ip: isIp ? null : serverIp, // Only check IP match for hostnames
      });

      // For hostnames: check DNS resolution and IP match
      if (!isIp && (!result.resolvable || result.matches_expected === false)) {
        setDnsWarning(result);
        return false;
      }

      // For both hostnames and IPs: check OCT reachability
      if (!result.oct_reachable) {
        setDnsWarning(result);
        return false;
      }

      return true;
    } catch {
      // Validation failed — show warning
      setDnsWarning({
        resolvable: true,
        resolved_ip: null,
        matches_expected: null,
        oct_reachable: false,
        error: null,
        oct_error: null,
      });
      return false;
    }
  };

  /**
   * Handle config modification API call.
   * Validates input, checks reachability, and submits to backend.
   */
  const handleModifyConfig = async (options?: { bypassDns?: boolean }) => {
    if (modifying) return;
    const targetUrl = customUrl;
    const shouldBypassDns = options?.bypassDns ?? bypassDnsCheck;

    // Validate input
    const validation = validateTargetAddr(targetUrl, t);
    if (!validation.valid) {
      setValidationError(validation.error || t("errors.badRequest"));
      inputRef.current?.focus();
      return;
    }

    setModifying(true);
    setError("");
    setValidationError("");

    // Reachability validation for hostnames and IPs
    const reachable = await performReachabilityCheck(targetUrl, shouldBypassDns);
    if (!reachable) {
      setModifying(false);
      return;
    }

    try {
      const result = await modifyConfig({
        device_ip: deviceIp,
        target_addr: targetUrl, // Backend normalizes this
      });

      setModifyData(result);
      if (result.success) setAppliedUrl(targetUrl.trim());
      onConfigModified(result);
      setBypassDnsCheck(false); // Reset bypass after successful submit

      if (!result.success) {
        setError(t("errors.unknown"));
      }
    } catch (err) {
      // A rejected input (HTTP 422) is shown at the input; everything else as a translated error
      const rejected =
        isApiErrorInstance(err) && (err.status === 422 || err.fieldErrors.length > 0);
      if (rejected) {
        setValidationError(t("setup.wizard.step5.validationInvalid"));
        inputRef.current?.focus();
      } else {
        setError(userErrorMessage(err));
      }
    } finally {
      setModifying(false);
    }
  };

  /** The sentence for the case; the server's own text is English and technical. */
  const dnsText = (warning: ValidateHostnameResponse) => {
    if (!warning.resolvable) return t("setup.wizard.step5.dnsUnresolvable");
    if (warning.matches_expected === false)
      return t("setup.wizard.step5.dnsMismatch", {
        resolved: warning.resolved_ip,
        expected: serverIp,
      });
    return t("setup.wizard.step5.octUnreachable");
  };

  let nextDisabledReason = t("setup.wizard.step5.nextDisabledApply");
  if (detecting) nextDisabledReason = t("setup.wizard.step5.nextDisabledDetecting");
  else if (!strategy) nextDisabledReason = t("setup.wizard.step5.nextDisabledChoose");
  const notApplied = Boolean(modifyData?.success) && !applied;

  return (
    <WizardStep
      title={
        strategy?.proxy_available
          ? t("setup.wizard.step5.titleProxy")
          : t("setup.wizard.step5.titleNoProxy")
      }
      description={
        strategy?.proxy_available
          ? t("setup.wizard.step5.descProxy")
          : t("setup.wizard.step5.descNoProxy")
      }
      warning={strategy?.proxy_available ? undefined : t("setup.wizard.step5.warningNoProxy")}
      onNext={onNext}
      onPrevious={onPrevious}
      busy={modifying}
      isNextDisabled={!strategy || (!strategy.proxy_available && !applied)}
      nextDisabledReason={nextDisabledReason}
      actionPending={!strategy?.proxy_available && !applied}
      status={modifyData?.success ? t("setup.wizard.step5.successTitle") : ""}
    >
      <div ref={areaRef} tabIndex={-1} className="config-modification">
        {detecting && (
          <output className="config-detecting wz-status">
            <span className="wz-spinner" aria-hidden="true" />
            <div className="wz-status-body">
              <p>{t("setup.wizard.step5.detecting")}</p>
            </div>
          </output>
        )}

        {detectionFailed && (
          <StepNotice
            tone="warning"
            className="config-detection-failed"
            title={t("setup.wizard.step5.detectionFailed")}
            text={t("setup.wizard.step5.detectionFailedHint")}
          >
            <button className="btn btn-primary" onClick={retryDetect}>
              {t("common.retry")}
            </button>
            <button className="btn btn-secondary" onClick={chooseDefault}>
              {t("setup.wizard.step5.btnUseDefault")}
            </button>
          </StepNotice>
        )}

        {/* Proxy detected → hosts-only strategy */}
        {!detecting && strategy?.proxy_available && (
          <div className="config-success wz-result">
            <span className="success-icon" aria-hidden="true">
              {Icon.Lock(28)}
            </span>
            <h3 className="success-title">{t("setup.wizard.step5.proxySuccessTitle")}</h3>
            <p className="success-message">{t("setup.wizard.step5.strategyMessageProxy")}</p>
            <div className="config-details">
              <div className="config-detail-item">
                <strong>{t("setup.wizard.step5.strategyLabel")}</strong>
                <span>{t("setup.wizard.step5.strategyValue")}</span>
              </div>
              <div className="config-detail-item">
                <strong>{t("setup.wizard.step5.bmxLabel")}</strong>
                <span>{t("setup.wizard.step5.bmxValue")}</span>
              </div>
              <div className="config-detail-item">
                <strong>{t("setup.wizard.step5.reasonLabel")}</strong>
                <span>{t("setup.wizard.step5.reasonValue")}</span>
              </div>
            </div>
            <p className="config-proxy-hint">{t("setup.wizard.step5.proxyHint")}</p>
          </div>
        )}

        {/* No proxy → need BMX URL modification */}
        {strategy && !strategy.proxy_available && (
          <div className="config-input-section">
            <h3 className="config-title">{t("setup.wizard.step5.configTitle")}</h3>
            <p className="config-description">{t("setup.wizard.step5.configDesc")}</p>

            <div className="config-input-group">
              <label htmlFor="oct-url" className="config-label">
                {t("setup.wizard.step5.urlLabel")}
              </label>
              <input
                id="oct-url"
                ref={inputRef}
                type="text"
                className="ui-input config-input"
                value={customUrl}
                onChange={(e) => handleInputChange(e.target.value)}
                readOnly={modifying}
                placeholder="http://192.168.1.100:7777"
                inputMode="url"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={Boolean(validationError)}
                aria-describedby={validationError ? "oct-url-error oct-url-hint" : "oct-url-hint"}
              />
              {validationError && (
                <p
                  id="oct-url-error"
                  className="config-validation-error ui-field-error"
                  role="alert"
                >
                  {Icon.CircleX(16)}
                  <span>{validationError}</span>
                </p>
              )}
              {notApplied && (
                <p className="config-not-applied">{t("setup.wizard.step5.notApplied")}</p>
              )}
              <small id="oct-url-hint" className="wz-hint">
                {t("setup.wizard.step5.urlHint")}
              </small>
            </div>

            {dnsWarning && (
              <StepNotice
                tone="warning"
                className="config-dns-warning"
                dataTest="dns-warning"
                title={
                  dnsWarning.oct_reachable
                    ? t("setup.wizard.step5.dnsWarningTitle")
                    : t("setup.wizard.step5.octUnreachableTitle")
                }
                text={dnsText(dnsWarning)}
              >
                <button
                  className="btn btn-secondary"
                  onClick={() => {
                    // This button goes away with its box; the action it starts shows in the button below
                    applyRef.current?.focus();
                    setDnsWarning(null);
                    setBypassDnsCheck(true);
                    void handleModifyConfig({ bypassDns: true });
                  }}
                  data-test="dns-proceed"
                >
                  {t("setup.wizard.step5.dnsProceed")}
                </button>
              </StepNotice>
            )}
            <div className="config-change-preview">
              <h4 className="config-preview-title">{t("setup.wizard.step5.changePreviewTitle")}</h4>
              <div className="config-change-item">
                <div className="config-change-from">
                  <span className="config-change-label">{t("setup.wizard.step5.changeFrom")}</span>
                  <code>https://streaming.bose.com/...</code>
                </div>
                <div className="config-change-arrow" aria-hidden="true">
                  {Icon.ArrowRight(22)}
                </div>
                <div className="config-change-to">
                  <span className="config-change-label">{t("setup.wizard.step5.changeTo")}</span>
                  <code>{normalizeUrl(customUrl)}</code>
                </div>
              </div>
            </div>

            <RepeatPanel finished={Boolean(modifyData?.success)} cost={t("setup.repeatCost")}>
              <button
                className={`btn ${modifyData?.success ? "btn-outline" : "btn-primary"} config-modify-btn`}
                ref={applyRef}
                onClick={() => void handleModifyConfig()}
                disabled={!customUrl}
                {...busyProps(modifying)}
              >
                {modifying ? (
                  <>
                    <span className="spinner-small" aria-hidden="true" />
                    {t("setup.wizard.step5.btnApplying")}
                  </>
                ) : (
                  <>
                    {Icon.Settings(20)}{" "}
                    {modifyData?.success
                      ? t("setup.wizard.step5.btnApplyAgain")
                      : t("setup.wizard.step5.btnApply")}
                  </>
                )}
              </button>
            </RepeatPanel>
          </div>
        )}

        {error && (
          <StepNotice
            tone="error"
            className="config-error"
            title={t("setup.wizard.step5.errorTitle")}
            text={error}
          />
        )}

        {/* Success */}
        {modifyData?.success && (
          <div className="config-success wz-result">
            <span className="success-icon" aria-hidden="true">
              {Icon.CircleCheck(28)}
            </span>
            <h3 className="success-title">{t("setup.wizard.step5.successTitle")}</h3>
            <p className="success-message">{t("setup.wizard.step5.configApplied")}</p>

            <div className="config-details">
              <div className="config-detail-item">
                <strong>{t("setup.wizard.step5.oldUrl")}</strong>
                <code>{modifyData.old_url || "—"}</code>
              </div>
              <div className="config-detail-item">
                <strong>{t("setup.wizard.step5.newUrl")}</strong>
                <code>{normalizeUrl(modifyData.new_url || customUrl)}</code>
              </div>
              {modifyData.backup_path && (
                <div className="config-detail-item">
                  <strong>{t("setup.wizard.step5.backupLabel")}</strong>
                  <code
                    tabIndex={0} // NOSONAR(S6845): keyboard-focusable so scrollable content can be scrolled
                  >
                    {modifyData.backup_path}
                  </code>
                </div>
              )}
            </div>

            {/* Diff Viewer */}
            {modifyData.diff && (
              <div className="config-diff-section">
                <button
                  className="btn btn-outline config-diff-toggle"
                  onClick={() => setShowDiff(!showDiff)}
                  aria-expanded={showDiff}
                  aria-controls="config-diff-content"
                >
                  {showDiff ? Icon.ChevronDown() : Icon.ChevronRight(18)}
                  {showDiff ? t("setup.hideChanges") : t("setup.showChanges")}
                </button>

                {showDiff && (
                  <pre
                    className="config-diff"
                    id="config-diff-content"
                    tabIndex={0} // NOSONAR(S6845): keyboard-focusable so scrollable content can be scrolled
                  >
                    <code>{modifyData.diff}</code>
                  </pre>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </WizardStep>
  );
}
