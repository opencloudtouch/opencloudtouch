/**
 * Step 2: USB Preparation (tracker step 1)
 * Next is enabled only when all three verification checkboxes are ticked (WIZ-13).
 */
import { useState, useEffect } from "react";
import { Trans, useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import { Icon } from "./Icon";
import { getModelInstructions, type ModelInstructions } from "../../api/setup";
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

export default function Step2USBPreparation({
  deviceModel,
  onNext,
  onPrevious,
}: Readonly<Step2Props>) {
  const { t, i18n } = useTranslation();
  const [platform, setPlatform] = useState<Platform>(detectPlatform);
  const [checks, setChecks] = useState({ fat32: false, fileEmpty: false, ready: false });
  const usbReady = checks.fat32 && checks.fileEmpty && checks.ready;
  const setCheck = (name: keyof typeof checks, value: boolean) =>
    setChecks((prev) => ({ ...prev, [name]: value }));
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
      <div className="usb-preparation">
        {/* Device Info */}
        <div className="usb-device-info">
          <div className="usb-icon">{Icon.Plug()}</div>
          <div className="usb-device-details">
            <div className="usb-device-needs">
              <strong>{t("setup.wizard.step2.deviceNeeds")}</strong>{" "}
              {hasBothTypes
                ? usbTypes.map((u) => u.toUpperCase()).join(` ${t("common.or", "oder")} `)
                : usbTypes[0]?.toUpperCase()}
            </div>
            {portLocation && (
              <small className="usb-device-line">
                {Icon.MapPin()} <span>{portLocation}</span>
              </small>
            )}
            <small className="usb-device-line">
              <span>
                {t("setup.wizard.step2.model")} {deviceModel}
              </span>
            </small>
            {hasBothTypes && (
              <div className="usb-dual-hint">
                {Icon.Info(18)}
                <span>
                  {t(
                    "setup.wizard.step2.dualUsbHint",
                    "Dein Gerät hat je nach Baujahr Micro-USB oder USB-A. Schau auf die Rückseite welcher Port vorhanden ist."
                  )}
                </span>
              </div>
            )}
            {needsMicroUsbAdapter && (
              <div className="usb-adapter-hint">
                <p className="usb-adapter-text">
                  {Icon.Plug(18)}
                  <span>
                    {t(
                      "setup.wizard.step2.adapterNeeded",
                      "Dein Gerät hat einen Micro-USB Port. Du brauchst einen OTG-Adapter:"
                    )}
                  </span>
                </p>
                <ul className="usb-adapter-links">
                  <li>
                    <a
                      href={getAmazonSearchUrl(
                        t(
                          "setup.wizard.step2.adapterSearchUsba",
                          "USB-A auf Micro-USB OTG Adapter"
                        ),
                        lang
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t("setup.wizard.step2.adapterUsba", "USB-A → Micro-USB OTG Adapter")}
                      {Icon.ExternalLink()}
                    </a>
                    <span className="usb-adapter-price">
                      (~{t("setup.wizard.step2.adapterUsbaPriceHint", "6 €")})
                    </span>
                  </li>
                  <li>
                    <a
                      href={getAmazonSearchUrl(
                        t(
                          "setup.wizard.step2.adapterSearchUsbc",
                          "USB-C auf Micro-USB OTG Adapter"
                        ),
                        lang
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t("setup.wizard.step2.adapterUsbc", "USB-C → Micro-USB OTG Adapter")}
                      {Icon.ExternalLink()}
                    </a>
                    <span className="usb-adapter-price">
                      (~{t("setup.wizard.step2.adapterUsbcPriceHint", "10 €")})
                    </span>
                  </li>
                </ul>
              </div>
            )}
          </div>
        </div>

        {/* Format Instructions */}
        <div className="usb-section">
          <div className="usb-section-header">
            <h3 className="usb-section-title">
              <span className="usb-section-number">1</span>
              <span className="usb-section-title-text">{formatInstructions.title}</span>
            </h3>
            <label htmlFor="usb-platform-select" className="usb-platform-label">
              {t("setup.wizard.step2.platformLabel")}
            </label>
            <select
              id="usb-platform-select"
              className="ui-select usb-platform-select"
              value={platform}
              onChange={(e) => setPlatform(e.target.value as Platform)}
              aria-label={t("setup.wizard.step2.platformAriaLabel")}
            >
              <option value="windows">Windows</option>
              <option value="macos">macOS</option>
              <option value="linux">Linux</option>
            </select>
          </div>
          <ol className="usb-instruction-list">
            {formatInstructions.steps.map((step) => (
              <li key={step} className="usb-instruction-item">
                {step}
              </li>
            ))}
          </ol>
        </div>

        {/* Create File */}
        <div className="usb-section">
          <h3 className="usb-section-title">
            <span className="usb-section-number">2</span>
            <span className="usb-section-title-text">
              {t("setup.wizard.step2.sectionCreateFile")}
            </span>
          </h3>
          <p className="usb-section-description">
            <Trans
              i18nKey="setup.wizard.step2.createFileDesc"
              components={[<code key="file" />, <strong key="empty" />]}
            />
          </p>
        </div>

        {/* Verification */}
        <div className="usb-section">
          <h3 className="usb-section-title">
            <span className="usb-section-number">3</span>
            <span className="usb-section-title-text">{t("setup.wizard.step2.sectionVerify")}</span>
          </h3>
          {/* All three confirmations gate Next, as the hint says (WIZ-13) */}
          <fieldset className="usb-checklist">
            <legend className="usb-checklist-legend">
              {t("setup.wizard.step2.checklistLegend")}
            </legend>
            <label className="usb-checklist-item">
              <input
                type="checkbox"
                className="ui-check"
                checked={checks.fat32}
                onChange={(e) => setCheck("fat32", e.target.checked)}
              />
              <span>{t("setup.wizard.step2.checkFat32")}</span>
            </label>
            <label className="usb-checklist-item">
              <input
                type="checkbox"
                className="ui-check"
                checked={checks.fileEmpty}
                onChange={(e) => setCheck("fileEmpty", e.target.checked)}
              />
              <span>{t("setup.wizard.step2.checkFileEmpty")}</span>
            </label>
            <label className="usb-checklist-item">
              <input
                className="ui-check"
                type="checkbox"
                checked={checks.ready}
                onChange={(e) => setCheck("ready", e.target.checked)}
              />
              <strong>{t("setup.wizard.step2.checkReady")}</strong>
            </label>
          </fieldset>
        </div>
      </div>
    </WizardStep>
  );
}
