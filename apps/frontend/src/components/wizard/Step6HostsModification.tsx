/**
 * Step 6: Hosts Modification (tracker step 5, "DNS")
 * The form always stays visible: a failed change can be retried, a finished one repeated ("Modify hosts file again").
 * Options and result live in the wizard memory; Back is locked while the change runs. Same pattern as Step4Backup.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { modifyHosts, ModifyHostsResponse } from "../../api/wizard";
import WizardStep from "./WizardStep";
import { Icon } from "./Icon";
import "./wizard-base.css";
import "./Step6HostsModification.css";
import { userErrorMessage } from "../../utils/errorMessages";
import { useWizardState } from "../../hooks/useWizardState";
import RepeatPanel from "./RepeatPanel";

interface Step6Props {
  deviceId: string;
  deviceIp: string;
  /** Pre-filled OCT server IP from /server-info (may be overridden by user). */
  octIp: string;
  onNext: () => void;
  onPrevious: () => void;
  /**
   * Called after hosts modification completes.
   * `effectiveIp` is the IP actually written into /etc/hosts — either the
   * pre-filled `octIp` or a user-entered override (the custom IP field).
   */
  onHostsModified: (data: ModifyHostsResponse, effectiveIp: string) => void;
}

const REQUIRED_DOMAINS = [
  "bose.vtuner.com",
  "bose2.vtuner.com",
  "primary5.vtuner.com",
  "primary6.vtuner.com",
  "streaming.bose.com",
  "bmx.bose.com",
  "api.bosesoundtouch.com",
];
const OPTIONAL_DOMAINS = ["update.bose.com", "analytics.bose.com", "telemetry.bose.com"];

export default function Step6HostsModification({
  deviceId: _deviceId,
  deviceIp,
  octIp,
  onNext,
  onPrevious,
  onHostsModified,
}: Readonly<Step6Props>) {
  const { t } = useTranslation();
  // Options and result live in the wizard memory: going back shows them as they were left
  const [customIp, setCustomIp] = useWizardState("hosts:ip", octIp);
  const [selectedDomains, setSelectedDomains] = useWizardState<string[]>("hosts:domains", [
    ...REQUIRED_DOMAINS,
  ]);
  const [modifying, setModifying] = useState(false);
  const [modifyData, setModifyData] = useWizardState<ModifyHostsResponse | null>(
    "hosts:result",
    null
  );
  const [error, setError] = useWizardState("hosts:error", "");
  const done = Boolean(modifyData?.success);
  const [showDiff, setShowDiff] = useState(false);

  const handleDomainToggle = (domain: string) => {
    if (REQUIRED_DOMAINS.includes(domain)) return; // Required domains cannot be unchecked

    setSelectedDomains((prev) =>
      prev.includes(domain) ? prev.filter((d) => d !== domain) : [...prev, domain]
    );
  };

  const handleModifyHosts = async () => {
    setModifying(true);
    setError("");

    try {
      const result = await modifyHosts({
        device_ip: deviceIp,
        target_addr: customIp,
        include_optional: selectedDomains.some((d) => OPTIONAL_DOMAINS.includes(d)),
      });

      setModifyData(result);
      onHostsModified(result, customIp.trim());

      if (!result.success) {
        setError(t("errors.unknown"));
      }
    } catch (err) {
      const message = userErrorMessage(err);
      setError(message);
    } finally {
      setModifying(false);
    }
  };

  return (
    <WizardStep
      title={t("setup.wizard.step6.title")}
      description={t("setup.wizard.step6.description")}
      warning={t("setup.wizard.step6.warning")}
      onNext={onNext}
      onPrevious={onPrevious}
      isPreviousDisabled={modifying}
      isNextDisabled={modifying || !done}
      nextDisabledReason={t("setup.wizard.step6.nextDisabled")}
    >
      <div className="hosts-modification">
        <p className="hosts-hint wz-hint">{t("setup.wizard.step6.scopeHint")}</p>
        {/* Configuration: always visible, so a failure can be retried and a finished change repeated */}
        <div className="hosts-config-section">
          {/* IP Input */}
          <div className="hosts-input-group wz-field">
            <label htmlFor="oct-ip" className="hosts-label wz-label">
              {t("setup.wizard.step6.ipLabel")}
            </label>
            <input
              id="oct-ip"
              type="text"
              className="hosts-input"
              value={customIp}
              onChange={(e) => setCustomIp(e.target.value)}
              placeholder="192.168.1.100" // NOSONAR - example IP shown as input hint
              inputMode="url"
              autoCapitalize="none"
              spellCheck={false}
            />
            <small className="hosts-hint wz-hint">{t("setup.wizard.step6.ipHint")}</small>
          </div>

          {/* Domain Selection */}
          <div className="hosts-domains-section wz-card">
            <h3 className="hosts-title">{t("setup.wizard.step6.domainsTitle")}</h3>

            <div className="hosts-domains-group">
              <h4 className="hosts-domains-subtitle">{t("setup.wizard.step6.domainsRequired")}</h4>
              {REQUIRED_DOMAINS.map((domain) => (
                <label key={domain} className="hosts-domain-item required">
                  <input
                    className="ui-check"
                    type="checkbox"
                    checked={selectedDomains.includes(domain)}
                    onChange={() => handleDomainToggle(domain)}
                    disabled
                  />
                  <code className="hosts-domain-name">{domain}</code>
                  <span
                    className="hosts-domain-badge"
                    title={t("setup.wizard.step6.domainRequiredTitle")}
                    aria-label={t("setup.wizard.step6.domainRequiredAria")}
                  >
                    {t("setup.wizard.step6.domainRequiredBadge")}
                  </span>
                </label>
              ))}
            </div>

            <div className="hosts-domains-group">
              <h4 className="hosts-domains-subtitle">{t("setup.wizard.step6.domainsOptional")}</h4>
              {OPTIONAL_DOMAINS.map((domain) => (
                <label key={domain} className="hosts-domain-item">
                  <input
                    className="ui-check"
                    type="checkbox"
                    checked={selectedDomains.includes(domain)}
                    onChange={() => handleDomainToggle(domain)}
                  />
                  <code className="hosts-domain-name">{domain}</code>
                </label>
              ))}
            </div>
          </div>

          <RepeatPanel finished={done} cost={t("setup.repeatCost")}>
            <button
              className={`btn ${done ? "btn-outline" : "btn-primary"} hosts-modify-btn`}
              onClick={handleModifyHosts}
              disabled={modifying || !customIp || selectedDomains.length === 0}
            >
              {modifying ? (
                <>
                  <span className="spinner-small" />
                  {t("setup.wizard.step6.btnModifying")}
                </>
              ) : (
                <>
                  {Icon.Globe(20)}{" "}
                  {done
                    ? t("setup.wizard.step6.btnModifyAgain")
                    : t("setup.wizard.step6.btnModify")}
                </>
              )}
            </button>
          </RepeatPanel>
        </div>

        {/* Error */}
        {error && (
          <div className="hosts-error wz-status wz-status--error" role="alert">
            <div className="error-icon">{Icon.CircleX()}</div>
            <div className="error-content">
              <strong>{t("setup.wizard.step6.errorTitle")}</strong>
              <p>{error}</p>
            </div>
          </div>
        )}

        {/* Success */}
        {modifyData?.success && (
          <div className="hosts-success wz-result">
            <div className="success-icon">{Icon.CircleCheck(28)}</div>
            <h3 className="success-title">{t("setup.wizard.step6.successTitle")}</h3>

            <div className="hosts-details">
              <div className="hosts-detail-item">
                <strong>{t("setup.wizard.step6.changedEntries")}</strong>
                <span className="hosts-detail-value">{modifyData.diff || "—"}</span>
              </div>
              {modifyData.backup_path && (
                <div className="hosts-detail-item">
                  <strong>{t("setup.wizard.step6.backupLabel")}</strong>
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
              <div className="hosts-diff-section">
                <button
                  className="btn btn-outline hosts-diff-toggle"
                  onClick={() => setShowDiff(!showDiff)}
                  aria-expanded={showDiff}
                  aria-controls="hosts-diff-content"
                >
                  {showDiff
                    ? t("setup.wizard.step6.btnHideChanges")
                    : t("setup.wizard.step6.btnShowChanges")}
                </button>

                {showDiff && (
                  <pre
                    className="hosts-diff wz-diff"
                    id="hosts-diff-content"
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
