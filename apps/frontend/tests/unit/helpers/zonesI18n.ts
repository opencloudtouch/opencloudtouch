import { i18next as i18n } from "../../../src/i18n";

/**
 * English strings of the Multi-Room / stereo pair keys added with the design audit fixes.
 * Registered without overwriting, so the real locale strings win once they exist.
 */
const ZONES_EN: Record<string, string> = {
  "multiroom.setMasterFor": "Set {{name}} as master",
  "multiroom.masterNow": "{{name}} is now the master",
  "multiroom.masterPromoted": "{{removed}} deselected. {{name}} is now the master",
  "stereo.err.stereo_pair_timeout": "The server did not finish creating the pair in time.",
  "stereo.dlg.unknownTitle": "Outcome unknown",
  "stereo.dlg.unknownText":
    "The stereo pair may have been created anyway. Reload the list of stereo pairs and check whether the pair appears there before you try again.",
  "stereo.dlg.reloadList": "Reload list",
  "stereo.toast.createUnknown": "Unclear whether the stereo pair was created. Reload the list.",
  "stereo.confirmRepairTitle": "Repair stereo pair?",
  "stereo.confirmRepairMessage":
    "{{left}} and {{right}} are reset to a clean state and “{{name}}” is dissolved. Both then play on their own again. You can create the stereo pair again afterwards.",
};

export function registerZonesI18n(): void {
  for (const [key, value] of Object.entries(ZONES_EN)) {
    if (!i18n.exists(key, { lng: "en" })) i18n.addResource("en", "translation", key, value);
  }
}
