/**
 * Step 6: Hosts Modification (tracker step 5, "DNS")
 * The form always stays visible: a failed change can be retried, a finished one repeated ("Modify hosts file again").
 * Options and result live in the wizard memory; Back is locked while the change runs. Same pattern as Step4Backup.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { modifyHosts, ModifyHostsResponse } from "../../api/wizard";
import WizardStep from "./WizardStep";
import StepNotice from "./StepNotice";
import { Icon } from "./Icon";
import "./wizard-base.css";
import "./Step6HostsModification.css";
import { userErrorMessage } from "../../utils/errorMessages";
import { useWizardState } from "../../hooks/useWizardState";
import { busyProps } from "../../utils/busy";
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
  // The server redirects all optional names or none
  const [includeOptional, setIncludeOptional] = useWizardState("hosts:optional", false);
  const [modifying, setModifying] = useState(false);
  const [modifyData, setModifyData] = useWizardState<ModifyHostsResponse | null>(
    "hosts:result",
    null
  );
  const [error, setError] = useWizardState("hosts:error", "");
  const done = Boolean(modifyData?.success);
  const [showDiff, setShowDiff] = useState(false);

  const handleModifyHosts = async () => {
    if (modifying) return;
    setModifying(true);
    setError("");

    try {
      const result = await modifyHosts({
        device_ip: deviceIp,
        target_addr: customIp,
        include_optional: includeOptional,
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
      busy={modifying}
      actionPending={!done}
      status={done ? t("setup.wizard.step6.successTitle") : ""}
      isNextDisabled={!done}
      nextDisabledReason={t("setup.wizard.step6.nextDisabled")}
    >
      <div className="hosts-modification">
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
              className="ui-input hosts-input"
              value={customIp}
              onChange={(e) => setCustomIp(e.target.value)}
              readOnly={modifying}
              placeholder="192.168.1.100" // NOSONAR - example IP shown as input hint
              inputMode="url"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby="oct-ip-hint"
            />
            <small id="oct-ip-hint" className="wz-hint">
              {t("setup.wizard.step6.ipHint")}
            </small>
          </div>

          <div className="hosts-domains">
            <h3 className="hosts-title">{t("setup.wizard.step6.domainsTitle")}</h3>
            <h4 className="hosts-domains-subtitle">{t("setup.wizard.step6.domainsRequired")}</h4>
            <p id="hosts-required-hint" className="wz-hint">
              {t("setup.wizard.step6.domainsRequiredHint")}
            </p>
            <ul className="hosts-domain-list" aria-describedby="hosts-required-hint">
              {REQUIRED_DOMAINS.map((domain) => (
                <li key={domain}>
                  <span aria-hidden="true">{Icon.Check(18)}</span>
                  <code>{domain}</code>
                </li>
              ))}
            </ul>
            <h4 className="hosts-domains-subtitle">{t("setup.wizard.step6.domainsOptional")}</h4>
            <label className="hosts-optional">
              <input
                className="ui-check"
                type="checkbox"
                checked={includeOptional}
                onChange={(e) => {
                  if (!modifying) setIncludeOptional(e.target.checked);
                }}
                aria-labelledby="hosts-optional-label"
                aria-describedby="hosts-optional-names"
              />
              <span id="hosts-optional-label">{t("setup.wizard.step6.optionalLabel")}</span>
              <code id="hosts-optional-names">{OPTIONAL_DOMAINS.join(", ")}</code>
            </label>
          </div>

          <details className="wz-details">
            <summary>{t("setup.wizard.step6.scopeTitle")}</summary>
            <p>{t("setup.wizard.step6.scopeHint")}</p>
          </details>

          <RepeatPanel finished={done} cost={t("setup.repeatCost")}>
            <button
              className={`btn ${done ? "btn-outline" : "btn-primary"} hosts-modify-btn`}
              onClick={() => void handleModifyHosts()}
              disabled={!customIp}
              {...busyProps(modifying)}
            >
              {modifying ? (
                <>
                  <span className="spinner-small" aria-hidden="true" />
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

        {error && (
          <StepNotice
            tone="error"
            className="hosts-error"
            title={t("setup.wizard.step6.errorTitle")}
            text={error}
          />
        )}

        {/* Success */}
        {modifyData?.success && (
          <div className="hosts-success wz-result">
            <span className="success-icon" aria-hidden="true">
              {Icon.CircleCheck(28)}
            </span>
            <h3 className="success-title">{t("setup.wizard.step6.successTitle")}</h3>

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

            {/* Diff Viewer */}
            {modifyData.diff && (
              <div className="hosts-diff-section">
                <button
                  className="btn btn-outline hosts-diff-toggle"
                  onClick={() => setShowDiff(!showDiff)}
                  aria-expanded={showDiff}
                  aria-controls="hosts-diff-content"
                >
                  {showDiff ? Icon.ChevronDown() : Icon.ChevronRight(18)}
                  {showDiff ? t("setup.hideChanges") : t("setup.showChanges")}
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
