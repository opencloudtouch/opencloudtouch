/**
 * Step 2: USB Preparation (tracker step 1)
 * Logic, props, API call and t() keys unchanged. Library components: DescriptionList, Alert, ExternalLink, NumberedSteps,
 * CopyableCode (via CopyableCommand) and Checklist. The three check boxes only tick items off: Next is gated by the third one.
 */
import { useState, useEffect } from "react";
import { Trans, useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import CopyableCommand from "./CopyableCommand";
import { Icon } from "./Icon";
import { getModelInstructions, type ModelInstructions } from "../../api/setup";
import {
  Alert,
  Checklist,
  DescriptionList,
  ExternalLink,
  NumberedSteps,
  Select,
  type ChecklistEntry,
} from "../../ui";
import "./wizard-base.css";
import "./Step2USBPreparation.css";

interface Step2Props {
  deviceModel: string;
  onNext: () => void;
  onPrevious: () => void;
}

type Platform = "windows" | "macos" | "linux" | "unknown";

function detectPlatform(): Platform {
  const userAgent = navigator.userAgent.toLowerCase();
  const plat = navigator.platform?.toLowerCase();
  if (plat?.includes("win") || userAgent.includes("windows")) return "windows";
  if (plat?.includes("mac") || userAgent.includes("mac")) return "macos";
  if (plat?.includes("linux") || userAgent.includes("linux")) return "linux";
  return "unknown";
}

/** Map i18n language to Amazon marketplace domain. */
const AMAZON_DOMAINS: Record<string, string> = {
  de: "amazon.de",
  en: "amazon.com",
  fr: "amazon.fr",
  es: "amazon.es",
  it: "amazon.it",
  nl: "amazon.nl",
  pl: "amazon.pl",
  sv: "amazon.se",
  ja: "amazon.co.jp",
  "pt-BR": "amazon.com.br",
};

function getAmazonSearchUrl(query: string, lang: string): string {
  const domain = AMAZON_DOMAINS[lang] ?? AMAZON_DOMAINS["en"] ?? "amazon.com";
  return `https://www.${domain}/s?k=${encodeURIComponent(query)}`;
}

export default function Step2USBPreparation({ deviceModel, onNext, onPrevious }: Step2Props) {
  const { t, i18n } = useTranslation();
  const [platform, setPlatform] = useState<Platform>(detectPlatform);
  const [usbReady, setUsbReady] = useState(false);
  // The first two boxes do not gate Next (unchanged behaviour); they only tick the item off.
  const [fat32Checked, setFat32Checked] = useState(false);
  const [fileChecked, setFileChecked] = useState(false);
  const [instructions, setInstructions] = useState<ModelInstructions | null>(null);

  useEffect(() => {
    getModelInstructions(deviceModel)
      .then(setInstructions)
      .catch(() => {}); // fallback to deviceModel string
  }, [deviceModel]);

  const usbTypes = instructions?.usb_port_types ?? [instructions?.usb_port_type ?? "micro-usb"];
  const hasBothTypes = usbTypes.length > 1;
  const portLocation = instructions?.usb_port_location ?? "";
  const adapterNeeded = instructions?.adapter_needed ?? true;

  const getFormatInstructions = (): { title: string; steps: string[] } => {
    switch (platform) {
      case "windows":
        return {
          title: t("setup.wizard.step2.platformWindowsTitle"),
          steps: [
            t("setup.wizard.step2.windowsStep1"),
            t("setup.wizard.step2.windowsStep2"),
            t("setup.wizard.step2.windowsStep3"),
            t("setup.wizard.step2.windowsStep4"),
            t("setup.wizard.step2.windowsStep5"),
            t("setup.wizard.step2.windowsStep6"),
          ],
        };
      case "macos":
        return {
          title: t("setup.wizard.step2.platformMacTitle"),
          steps: [
            t("setup.wizard.step2.macStep1"),
            t("setup.wizard.step2.macStep2"),
            t("setup.wizard.step2.macStep3"),
            t("setup.wizard.step2.macStep4"),
            t("setup.wizard.step2.macStep5"),
            t("setup.wizard.step2.macStep6"),
            t("setup.wizard.step2.macStep7"),
          ],
        };
      case "linux":
        return {
          title: t("setup.wizard.step2.platformLinuxTitle"),
          steps: [
            t("setup.wizard.step2.linuxStep1"),
            t("setup.wizard.step2.linuxStep2"),
            t("setup.wizard.step2.linuxStep3"),
            t("setup.wizard.step2.linuxStep4"),
            t("setup.wizard.step2.linuxStep5"),
          ],
        };
      default:
        return {
          title: t("setup.wizard.step2.platformDefaultTitle"),
          steps: [t("setup.wizard.step2.defaultStep1"), t("setup.wizard.step2.defaultStep2")],
        };
    }
  };

  const needsMicroUsbAdapter = adapterNeeded && usbTypes.includes("micro-usb");
  const lang = i18n.language;
  const formatInstructions = getFormatInstructions();
  const externalLabel = t("setup.opensInNewTab", "opens in a new tab");
  /** Labels in the translations end with a colon ("Model:"); as a term of a description list the colon is dropped. */
  const term = (text: string) => text.replace(/\s*:\s*$/, "");

  const deviceRows = [
    {
      id: "port",
      label: term(t("setup.wizard.step2.deviceNeeds")),
      value: hasBothTypes
        ? usbTypes.map((u) => u.toUpperCase()).join(` ${t("common.or", "oder")} `)
        : usbTypes[0]?.toUpperCase(),
    },
    ...(portLocation
      ? [
          {
            id: "location",
            label: t("setup.wizard.step2.portLocation", "Location"),
            value: portLocation,
          },
        ]
      : []),
    { id: "model", label: term(t("setup.wizard.step2.model")), value: deviceModel },
  ];

  const checklistEntries: ChecklistEntry[] = [
    {
      id: "fat32",
      label: t("setup.wizard.step2.checkFat32"),
      checked: fat32Checked,
      onChange: setFat32Checked,
    },
    {
      id: "file",
      label: t("setup.wizard.step2.checkFileEmpty"),
      checked: fileChecked,
      onChange: setFileChecked,
    },
    {
      id: "ready",
      label: <strong>{t("setup.wizard.step2.checkReady")}</strong>,
      checked: usbReady,
      onChange: setUsbReady,
    },
  ];

  return (
    <WizardStep
      stepNumber={1}
      title={t("setup.wizard.step2.title")}
      description={t("setup.wizard.step2.description")}
      warning={t("setup.wizard.step2.warning")}
      onNext={onNext}
      onPrevious={onPrevious}
      isNextDisabled={!usbReady}
      nextDisabledReason={t("setup.wizard.step2.nextDisabled")}
    >
      <div className="usb-preparation wizard-stack">
        {/* Device info */}
        <section className="usb-device-info wizard-section">
          <h3 className="ui-h3 wizard-section-title">
            <span className="usb-icon" aria-hidden="true">
              {Icon.Plug(20)}
            </span>
            {t("setup.wizard.step2.deviceNeedsTitle", "What your device needs")}
          </h3>
          <DescriptionList compact className="usb-device-details" items={deviceRows} />
          {hasBothTypes && (
            <Alert variant="info" className="usb-dual-hint">
              {t(
                "setup.wizard.step2.dualUsbHint",
                "Dein Gerät hat je nach Baujahr Micro-USB oder USB-A. Schau auf die Rückseite welcher Port vorhanden ist."
              )}
            </Alert>
          )}
          {needsMicroUsbAdapter && (
            <Alert variant="info" className="usb-adapter-hint">
              <p className="usb-adapter-text">
                {t(
                  "setup.wizard.step2.adapterNeeded",
                  "Dein Gerät hat einen Micro-USB Port. Du brauchst einen OTG-Adapter:"
                )}
              </p>
              <ul className="usb-adapter-links">
                <li>
                  <ExternalLink
                    externalLabel={externalLabel}
                    href={getAmazonSearchUrl(
                      t(
                        "setup.wizard.step2.adapterSearchUsba",
                        "USB-A auf Micro-USB OTG Adapter"
                      ),
                      lang
                    )}
                  >
                    {t("setup.wizard.step2.adapterUsba", "USB-A → Micro-USB OTG Adapter")}
                  </ExternalLink>{" "}
                  <span className="usb-adapter-price ui-small">
                    (~{t("setup.wizard.step2.adapterUsbaPriceHint", "6 €")})
                  </span>
                </li>
                <li>
                  <ExternalLink
                    externalLabel={externalLabel}
                    href={getAmazonSearchUrl(
                      t(
                        "setup.wizard.step2.adapterSearchUsbc",
                        "USB-C auf Micro-USB OTG Adapter"
                      ),
                      lang
                    )}
                  >
                    {t("setup.wizard.step2.adapterUsbc", "USB-C → Micro-USB OTG Adapter")}
                  </ExternalLink>{" "}
                  <span className="usb-adapter-price ui-small">
                    (~{t("setup.wizard.step2.adapterUsbcPriceHint", "10 €")})
                  </span>
                </li>
              </ul>
            </Alert>
          )}
        </section>

        {/* Format instructions */}
        <section className="usb-section wizard-section">
          <div className="ui-field">
            <label htmlFor="usb-platform-select" className="ui-label">
              {t("setup.wizard.step2.platformLabel")}
            </label>
            <Select
              id="usb-platform-select"
              value={platform}
              onChange={(e) => setPlatform(e.target.value as Platform)}
            >
              <option value="windows">Windows</option>
              <option value="macos">macOS</option>
              <option value="linux">Linux</option>
            </Select>
          </div>
          <h3 className="ui-h3 wizard-section-title">{formatInstructions.title}</h3>
          <NumberedSteps
            className="usb-instruction-list"
            aria-label={formatInstructions.title}
            steps={formatInstructions.steps.map((step) => ({ id: step, title: step }))}
          />
        </section>

        {/* Create file */}
        <section className="usb-section wizard-section">
          <h3 className="ui-h3 wizard-section-title">
            {t("setup.wizard.step2.sectionCreateFile")}
          </h3>
          <p className="usb-section-description">
            <Trans
              i18nKey="setup.wizard.step2.createFileDesc"
              components={[<code className="ui-code" key="file" />, <strong key="empty" />]}
            />
          </p>
          <CopyableCommand
            compact
            command="remote_services"
            label={t("setup.wizard.step2.fileNameLabel", "File name")}
          />
        </section>

        {/* Verification */}
        <section className="usb-section wizard-section">
          <Checklist
            className="usb-checklist"
            legend={t("setup.wizard.step2.sectionVerify")}
            entries={checklistEntries}
          />
        </section>
      </div>
    </WizardStep>
  );
}
