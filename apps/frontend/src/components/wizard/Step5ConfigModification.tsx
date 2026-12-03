/**
 * Step 5: Config Modification (tracker step 4, "Verbindung")
 * Logic, props, API calls and t() keys unchanged. Library components: StateBox, ResultCard, Alert, BeforeAfter, DiffView, Button.
 * The input error is shown in the field (aria-invalid + described by) and the field takes the focus.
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
import WizardField from "./WizardField";
import { parseDiffLines } from "./diffLines";
import { Icon } from "./Icon";
import { Alert, BeforeAfter, Button, DiffView, ResultCard, StateBox } from "../../ui";
import "./wizard-base.css";
import "./Step5ConfigModification.css";
import { userErrorMessage } from "../../utils/errorMessages";
import { isApiErrorInstance } from "../../api/types";

interface Step5Props {
  deviceId: string;
  deviceIp: string;
  deviceName: string;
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
  if (!value || !value.trim()) {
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
  // deviceName,
  octUrl,
  onNext,
  onPrevious,
  onConfigModified,
  onStrategyDetected,
}: Step5Props) {
  const { t } = useTranslation();
  const [customUrl, setCustomUrl] = useState(octUrl);
  const [validationError, setValidationError] = useState("");
  const [modifying, setModifying] = useState(false);
  const [modifyData, setModifyData] = useState<ModifyConfigResponse | null>(null);
  const [error, setError] = useState("");
  const [showDiff, setShowDiff] = useState(false);
  const [strategy, setStrategy] = useState<DetectStrategyResponse | null>(null);
  const [detecting, setDetecting] = useState(true);
  const [dnsWarning, setDnsWarning] = useState<ValidateHostnameResponse | null>(null);
  const [serverIp, setServerIp] = useState<string | null>(null);
  const [bypassDnsCheck, setBypassDnsCheck] = useState(false);
  const urlInputRef = useRef<HTMLInputElement>(null);

  // Auto-detect strategy and fill server URL on mount
  useEffect(() => {
    const init = async () => {
      setDetecting(true);
      try {
        const [info, detected] = await Promise.all([getServerInfo(), detectStrategy()]);
        setCustomUrl(info.server_url);
        setServerIp(info.server_ip);
        setStrategy(detected);
        onStrategyDetected?.(detected);
      } catch {
        // Fallback: assume bmx_and_hosts
        setCustomUrl(octUrl);
        setStrategy({
          proxy_available: false,
          strategy: "bmx_and_hosts",
          message: t("setup.wizard.step5.detecting"),
        });
      } finally {
        setDetecting(false);
      }
    };
    init();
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
        resolvable: false,
        resolved_ip: null,
        matches_expected: null,
        oct_reachable: false,
        error: t("setup.wizard.step5.dnsCheckFailed"),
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
    const targetUrl = customUrl;
    const shouldBypassDns = options?.bypassDns ?? bypassDnsCheck;

    // Validate input
    const validation = validateTargetAddr(targetUrl, t);
    if (!validation.valid) {
      setValidationError(validation.error || t("errors.badRequest"));
      urlInputRef.current?.focus();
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
        urlInputRef.current?.focus();
      } else {
        setError(userErrorMessage(err));
      }
    } finally {
      setModifying(false);
    }
  };

  const stripSymbol = (text: string) => text.replace(/^[^\p{L}\p{N}]+/u, "");
  const term = (text: string) => text.replace(/\s*:\s*$/, "");

  return (
    <WizardStep
      stepNumber={4}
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
      isNextDisabled={detecting || (!strategy?.proxy_available && !modifyData?.success)}
      nextDisabledReason={
        detecting
          ? t("setup.wizard.step5.nextDisabledDetecting")
          : t("setup.wizard.step5.nextDisabledApply")
      }
    >
      <div className="config-modification wizard-stack">
        {/* Detection spinner */}
        {detecting && (
          <StateBox
            className="config-detecting"
            variant="loading"
            inline
            compact
            headingLevel={3}
            title={t("setup.wizard.step5.detecting")}
          />
        )}

        {/* Proxy detected → hosts-only strategy */}
        {!detecting && strategy?.proxy_available && (
          <ResultCard
            className="config-success"
            tone="info"
            title={t("setup.wizard.step5.proxySuccessTitle")}
            message={t(
              strategy.proxy_available
                ? "setup.wizard.step5.strategyMessageProxy"
                : "setup.wizard.step5.strategyMessageBmx"
            )}
            items={[
              {
                id: "strategy",
                term: term(t("setup.wizard.step5.strategyLabel")),
                description: t("setup.wizard.step5.strategyValue"),
              },
              {
                id: "bmx",
                term: term(t("setup.wizard.step5.bmxLabel")),
                description: t("setup.wizard.step5.bmxValue"),
              },
              {
                id: "reason",
                term: term(t("setup.wizard.step5.reasonLabel")),
                description: t("setup.wizard.step5.reasonValue"),
              },
            ]}
          >
            <p className="config-proxy-hint">{t("setup.wizard.step5.proxyHint")}</p>
          </ResultCard>
        )}

        {/* No proxy → need BMX URL modification */}
        {!detecting && !strategy?.proxy_available && (
          <section className="config-input-section wizard-section">
            <h3 className="ui-h3 wizard-section-title">{t("setup.wizard.step5.configTitle")}</h3>
            <p className="config-description">{t("setup.wizard.step5.configDesc")}</p>

            <WizardField
              id="oct-url"
              ref={urlInputRef}
              className="config-input"
              label={t("setup.wizard.step5.urlLabel")}
              hint={t("setup.wizard.step5.urlHint")}
              error={validationError || undefined}
              value={customUrl}
              onChange={(e) => handleInputChange(e.target.value)}
              placeholder="http://192.168.1.100:7777"
              inputMode="url"
              autoCapitalize="none"
              spellCheck={false}
            />

            {/* Reachability Warning (DNS or OCT) */}
            {dnsWarning && (
              <div data-test="dns-warning" className="config-dns-warning">
                <Alert
                  variant="warning"
                  title={
                    dnsWarning.oct_reachable
                      ? t("setup.wizard.step5.dnsWarningTitle")
                      : t("setup.wizard.step5.octUnreachableTitle")
                  }
                  actions={
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setDnsWarning(null);
                        setBypassDnsCheck(true);
                        handleModifyConfig({ bypassDns: true });
                      }}
                      data-test="dns-proceed"
                    >
                      {t("setup.wizard.step5.dnsProceed")}
                    </Button>
                  }
                >
                  {/* DNS resolution failed (hostnames only) */}
                  {!dnsWarning.resolvable && (
                    <p>{dnsWarning.error || t("setup.wizard.step5.dnsUnresolvable")}</p>
                  )}
                  {/* DNS resolved but IP mismatch (hostnames only) */}
                  {dnsWarning.resolvable && dnsWarning.matches_expected === false && (
                    <p>
                      {t("setup.wizard.step5.dnsMismatch", {
                        resolved: dnsWarning.resolved_ip,
                        expected: serverIp,
                      })}
                    </p>
                  )}
                  {/* OCT not reachable (hostnames and IPs) */}
                  {!dnsWarning.oct_reachable && dnsWarning.oct_error && (
                    <p>{dnsWarning.oct_error}</p>
                  )}
                </Alert>
              </div>
            )}

            <div className="config-change-preview">
              <h4 className="ui-label config-preview-title">
                {t("setup.wizard.step5.changePreviewTitle")}
              </h4>
              <BeforeAfter
                aria-label={t("setup.wizard.step5.changePreviewTitle")}
                beforeLabel={t("setup.wizard.step5.changeFrom")}
                afterLabel={t("setup.wizard.step5.changeTo")}
                before="https://streaming.bose.com/..."
                after={normalizeUrl(customUrl)}
              />
            </div>

            <div>
              <Button
                className="config-modify-btn"
                busy={modifying}
                disabled={!customUrl}
                icon={Icon.Settings(18)}
                onClick={() => handleModifyConfig()}
              >
                {modifying ? t("setup.wizard.step5.btnApplying") : t("setup.wizard.step5.btnApply")}
              </Button>
            </div>
          </section>
        )}

        {/* Error */}
        {error && (
          <Alert
            variant="error"
            emphasis="loud"
            className="config-error"
            title={t("setup.wizard.step5.errorTitle")}
          >
            {error}
          </Alert>
        )}

        {/* Success */}
        {modifyData?.success && (
          <ResultCard
            className="config-success"
            tone="success"
            title={t("setup.wizard.step5.successTitle")}
            message={t("setup.wizard.step5.configApplied")}
            items={[
              {
                id: "old",
                term: term(t("setup.wizard.step5.oldUrl")),
                description: modifyData.old_url || "N/A",
                code: true,
              },
              {
                id: "new",
                term: term(t("setup.wizard.step5.newUrl")),
                description: normalizeUrl(modifyData.new_url || customUrl),
                code: true,
              },
              ...(modifyData.backup_path
                ? [
                    {
                      id: "backup",
                      term: term(t("setup.wizard.step5.backupLabel")),
                      description: modifyData.backup_path,
                      code: true,
                    },
                  ]
                : []),
            ]}
          >
            {/* Diff Viewer */}
            {modifyData.diff && (
              <div className="config-diff-section">
                <Button
                  variant="outline"
                  className="config-diff-toggle"
                  onClick={() => setShowDiff(!showDiff)}
                  aria-expanded={showDiff}
                  aria-controls="config-diff-content"
                >
                  {showDiff
                    ? stripSymbol(t("setup.wizard.step5.btnHideChanges"))
                    : stripSymbol(t("setup.wizard.step5.btnShowChanges"))}
                </Button>

                {showDiff && (
                  <DiffView
                    id="config-diff-content"
                    className="config-diff"
                    regionLabel={t("setup.wizard.diffLabel", "File changes")}
                    lines={parseDiffLines(modifyData.diff)}
                  />
                )}
              </div>
            )}
          </ResultCard>
        )}
      </div>
    </WizardStep>
  );
}
