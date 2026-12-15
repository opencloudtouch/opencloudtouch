import { i18next as i18n } from "../../../src/i18n";

/**
 * English strings of the zone and stereo pair keys added with remediation batch 2 (ZONE-02/08/12/13/14).
 * Registered without overwriting, so the real locale strings win once they exist.
 */
const ZONES_BATCH2_EN: Record<string, string> = {
  "rename.button": "Rename {{name}}",
  "rename.hint": "Enter saves, Esc cancels.",
  "multiroom.saving": "Saving …",
  "multiroom.editMasterFixed":
    "{{name}} stays the master while you edit. To change the master, dissolve the zone and create it again.",
  "multiroom.editingBadge": "Editing",
  "multiroom.zoneUnchanged": "No changes. The zone stays as it is.",
  "multiroom.zonesLoadFailed": "Zones could not be loaded",
  "multiroom.zonesLoadFailedHint": "The zones on the speakers stay unchanged. Load the list again.",
  "multiroom.refreshFailed": "Zones could not be refreshed. Showing the last loaded state.",
  "multiroom.notEnoughDevicesTitle": "Not enough devices for a zone",
  "multiroom.notEnoughDevicesText": "A zone needs at least two devices. Found: {{count}}.",
  "multiroom.searchDevices": "Search for devices",
  "stereo.dlg.partOf": "Part {{n}} of {{total}}: {{label}}",
};

export function registerZonesBatch2I18n(): void {
  for (const [key, value] of Object.entries(ZONES_BATCH2_EN)) {
    if (!i18n.exists(key, { lng: "en" })) i18n.addResource("en", "translation", key, value);
  }
}
