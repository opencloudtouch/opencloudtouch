/**
 * Step 6: Hosts Modification (tracker step 5, "DNS")
 * Props, hooks, API call and t() keys unchanged. Library components: Checklist (locked required rows), Button (busy),
 * Alert, ResultCard, DiffView.
 * One render condition changed: the form stays visible until the change succeeded
 * (`!modifyData?.success` instead of `!modifyData`), so a result with success=false can be retried.
 * Same pattern as Step4Backup.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { modifyHosts, ModifyHostsResponse } from "../../api/wizard";
import WizardStep from "./WizardStep";
import WizardField from "./WizardField";
import { parseDiffLines } from "./diffLines";
import { Icon } from "./Icon";
import { Alert, Button, Checklist, DiffView, ResultCard, type ChecklistEntry } from "../../ui";
import "./wizard-base.css";
import "./Step6HostsModification.css";
import { userErrorMessage } from "../../utils/errorMessages";

interface Step6Props {
  deviceId: string;
  deviceIp: string;
  deviceName: string;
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
  // deviceName,
  octIp,
  onNext,
  onPrevious,
  onHostsModified,
}: Step6Props) {
  const { t } = useTranslation();
  const [customIp, setCustomIp] = useState(octIp);
  const [selectedDomains, setSelectedDomains] = useState<string[]>([...REQUIRED_DOMAINS]);
  const [modifying, setModifying] = useState(false);
  const [modifyData, setModifyData] = useState<ModifyHostsResponse | null>(null);
  const [error, setError] = useState("");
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

  const stripSymbol = (text: string) => text.replace(/^[^\p{L}\p{N}]+/u, "");
  const term = (text: string) => text.replace(/\s*:\s*$/, "");

  const domainEntries: ChecklistEntry[] = [
    { heading: t("setup.wizard.step6.domainsRequired") },
    ...REQUIRED_DOMAINS.map(
      (domain): ChecklistEntry => ({
        id: domain,
        label: <code className="hosts-domain-name">{domain}</code>,
        checked: selectedDomains.includes(domain),
        locked: true,
        badge: t("setup.wizard.step6.domainRequiredBadge"),
        badgeTone: "neutral",
        badgeLocked: true,
      })
    ),
    { heading: t("setup.wizard.step6.domainsOptional") },
    ...OPTIONAL_DOMAINS.map(
      (domain): ChecklistEntry => ({
        id: domain,
        label: <code className="hosts-domain-name">{domain}</code>,
        checked: selectedDomains.includes(domain),
        onChange: () => handleDomainToggle(domain),
      })
    ),
  ];

  return (
    <WizardStep
      stepNumber={5}
      title={t("setup.wizard.step6.title")}
      description={t("setup.wizard.step6.description")}
      warning={t("setup.wizard.step6.warning")}
      onNext={onNext}
      onPrevious={onPrevious}
      isNextDisabled={!modifyData?.success}
      nextDisabledReason={t("setup.wizard.step6.nextDisabled")}
    >
      <div className="hosts-modification wizard-stack">
        {/* Configuration: stays visible until the change succeeded, so a failure can be repeated */}
        {!modifyData?.success && (
          <div className="hosts-config-section wizard-stack">
            <WizardField
              id="oct-ip"
              className="hosts-input"
              label={term(t("setup.wizard.step6.ipLabel"))}
              hint={t("setup.wizard.step6.ipHint")}
              value={customIp}
              onChange={(e) => setCustomIp(e.target.value)}
              placeholder="192.168.1.100"
              inputMode="url"
              autoCapitalize="none"
              spellCheck={false}
            />

            {/* Domain selection */}
            <Checklist
              className="hosts-domains-section"
              legend={t("setup.wizard.step6.domainsTitle")}
              entries={domainEntries}
            />

            <div>
              <Button
                className="hosts-modify-btn"
                busy={modifying}
                disabled={!customIp || selectedDomains.length === 0}
                icon={Icon.Globe(18)}
                onClick={handleModifyHosts}
              >
                {modifying
                  ? t("setup.wizard.step6.btnModifying")
                  : t("setup.wizard.step6.btnModify")}
              </Button>
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <Alert
            variant="error"
            emphasis="loud"
            className="hosts-error"
            title={t("setup.wizard.step6.errorTitle")}
          >
            {error}
          </Alert>
        )}

        {/* Success */}
        {modifyData?.success && (
          <ResultCard
            className="hosts-success"
            tone="success"
            title={t("setup.wizard.step6.successTitle")}
            items={
              modifyData.backup_path
                ? [
                    {
                      id: "backup",
                      term: term(t("setup.wizard.step6.backupLabel")),
                      description: modifyData.backup_path,
                      code: true,
                    },
                  ]
                : undefined
            }
          >
            {/* Diff Viewer */}
            {modifyData.diff && (
              <div className="hosts-diff-section">
                <Button
                  variant="outline"
                  className="hosts-diff-toggle"
                  onClick={() => setShowDiff(!showDiff)}
                  aria-expanded={showDiff}
                  aria-controls="hosts-diff-content"
                >
                  {showDiff
                    ? stripSymbol(t("setup.wizard.step6.btnHideChanges"))
                    : stripSymbol(t("setup.wizard.step6.btnShowChanges"))}
                </Button>

                {showDiff && (
                  <DiffView
                    id="hosts-diff-content"
                    className="hosts-diff"
                    regionLabel={term(t("setup.wizard.step6.changedEntries"))}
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
