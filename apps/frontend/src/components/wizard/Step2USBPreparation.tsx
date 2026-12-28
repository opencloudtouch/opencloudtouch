/**
 * Step 2: USB Preparation (tracker step 1)
 * The checkboxes and the chosen platform live in the wizard memory, so going back shows them as they were left.
 */
import { useState, useEffect } from "react";
import { Trans, useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import CopyableCommand from "./CopyableCommand";
import { Icon } from "./Icon";
import { getModelInstructions, type ModelInstructions } from "../../api/setup";
import { useWizardState } from "../../hooks/useWizardState";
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
  // A phone does not format the stick, and its name contains "linux" or "mac": ask instead of guessing.
  // iPadOS calls itself a Mac, but a Mac has no touch screen.
  const iPad = userAgent.includes("macintosh") && navigator.maxTouchPoints > 1;
  if (iPad || /android|iphone|ipad|ipod|mobile/.test(userAgent)) return "unknown";
  if (plat?.includes("win") || userAgent.includes("windows")) return "windows";
  if (plat?.includes("mac") || userAgent.includes("mac")) return "macos";
  if (plat?.includes("linux") || userAgent.includes("linux")) return "linux";
  return "unknown";
}

/** Where the USB port is, by the model name of the instructions (the server's own text is German only). */
const PORT_LOCATIONS: Record<string, string> = {
  "SoundTouch 10": "besideAux",
  "SoundTouch 20": "setupLabel",
  "SoundTouch 30": "besideEthernet",
  "SoundTouch 300": "serviceLabel",
  "SoundTouch SA-4": "serviceLabel",
  "SoundTouch SA-5": "serviceLabel",
  "SoundTouch Portable": "bottomFlap",
  "Wave SoundTouch": "pedestal",
  "SoundTouch Cinemate": "console",
  Lifestyle: "console",
  "SoundTouch Wireless Link": "rear",
};

/** Commands that create the empty file on the stick formatted above. */
const CREATE_FILE: Partial<Record<Platform, string>> = {
  macos: "touch /Volumes/SOUNDTOUCH/remote_services",
  linux: 'touch "$(findmnt -n -o TARGET -S LABEL=SOUNDTOUCH)/remote_services"',
};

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
  const [platform, setPlatform] = useWizardState<Platform>("usb:platform", detectPlatform());
  const [fat32Checked, setFat32Checked] = useWizardState("usb:fat32", false);
  const [fileChecked, setFileChecked] = useWizardState("usb:fileEmpty", false);
  const [usbReady, setUsbReady] = useWizardState("usb:ready", false);
  const [instructions, setInstructions] = useState<ModelInstructions | null>(null);

  useEffect(() => {
    getModelInstructions(deviceModel)
      .then(setInstructions)
      .catch(() => {}); // fallback to deviceModel string
  }, [deviceModel]);

  const usbTypes = instructions?.usb_port_types ?? [instructions?.usb_port_type ?? "micro-usb"];
  const hasBothTypes = usbTypes.length > 1;
  const portLocation = PORT_LOCATIONS[instructions?.model_name ?? deviceModel] ?? "anyLabel";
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
      title={t("setup.wizard.step2.title")}
      description={t("setup.wizard.step2.description")}
      warning={t("setup.wizard.step2.warning")}
      onNext={onNext}
      onPrevious={onPrevious}
      isNextDisabled={!(fat32Checked && fileChecked && usbReady)}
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
                ? usbTypes.map((u) => u.toUpperCase()).join(` ${t("common.or")} `)
                : usbTypes[0]?.toUpperCase()}
            </div>
            <small className="usb-device-line">
              {Icon.MapPin()} <span>{t(`setup.wizard.step2.port.${portLocation}`)}</span>
            </small>
            <small className="usb-device-line">
              <span>
                {t("setup.wizard.step2.model")} {deviceModel}
              </span>
            </small>
          </div>
          {hasBothTypes && (
            <div className="usb-dual-hint">
              {Icon.Info(18)}
              <span>{t("setup.wizard.step2.dualUsbHint")}</span>
            </div>
          )}
          {needsMicroUsbAdapter && (
            <div className="usb-adapter-hint">
              <p className="usb-adapter-text">
                {Icon.Plug(18)}
                <span>{t("setup.wizard.step2.adapterNeeded")}</span>
              </p>
              <ul className="usb-adapter-links">
                <li>
                  <a
                    href={getAmazonSearchUrl(t("setup.wizard.step2.adapterSearchUsba"), lang)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t("setup.wizard.step2.adapterUsba")}
                    {Icon.ExternalLink()}
                  </a>
                  <span className="usb-adapter-price">
                    (~{t("setup.wizard.step2.adapterUsbaPriceHint")})
                  </span>
                </li>
                <li>
                  <a
                    href={getAmazonSearchUrl(t("setup.wizard.step2.adapterSearchUsbc"), lang)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t("setup.wizard.step2.adapterUsbc")}
                    {Icon.ExternalLink()}
                  </a>
                  <span className="usb-adapter-price">
                    (~{t("setup.wizard.step2.adapterUsbcPriceHint")})
                  </span>
                </li>
              </ul>
            </div>
          )}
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
            >
              <option value="windows">Windows</option>
              <option value="macos">macOS</option>
              <option value="linux">Linux</option>
              <option value="unknown">{t("setup.wizard.step2.platformOther")}</option>
            </select>
          </div>
          <ol className="wz-steps">
            {formatInstructions.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {platform === "windows" && (
            <p className="usb-section-description">{t("setup.wizard.step2.windowsLargeStick")}</p>
          )}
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
          {platform === "windows" && (
            <p className="usb-section-description">{t("setup.wizard.step2.windowsExtensions")}</p>
          )}
          {CREATE_FILE[platform] && (
            <>
              <p className="usb-section-description">{t("setup.wizard.step2.createFileCommand")}</p>
              <CopyableCommand command={CREATE_FILE[platform]} />
            </>
          )}
        </div>

        {/* Verification */}
        <div className="usb-section">
          <h3 className="usb-section-title">
            <span className="usb-section-number">3</span>
            <span className="usb-section-title-text">{t("setup.wizard.step2.sectionVerify")}</span>
          </h3>
          <div className="usb-checklist">
            <label className="usb-checklist-item">
              <input
                type="checkbox"
                className="ui-check"
                checked={fat32Checked}
                onChange={(e) => setFat32Checked(e.target.checked)}
              />
              <span>{t("setup.wizard.step2.checkFat32")}</span>
            </label>
            <label className="usb-checklist-item">
              <input
                type="checkbox"
                className="ui-check"
                checked={fileChecked}
                onChange={(e) => setFileChecked(e.target.checked)}
              />
              <span>{t("setup.wizard.step2.checkFileEmpty")}</span>
            </label>
            <label className="usb-checklist-item">
              <input
                className="ui-check"
                type="checkbox"
                checked={usbReady}
                onChange={(e) => setUsbReady(e.target.checked)}
              />
              <strong>{t("setup.wizard.step2.checkReady")}</strong>
            </label>
          </div>
        </div>
      </div>
    </WizardStep>
  );
}
