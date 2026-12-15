import { i18next as i18n } from "../../../src/i18n";

/**
 * English strings of the zone and stereo pair keys added or reworded with remediation batch 3
 * (ZONE-03/05/11/24). Reworded keys already exist with their old text, so these overwrite the
 * loaded English resources; once the locale files carry the same text this is a no-op.
 */
export const ZONES_BATCH3_EN: Record<string, string> = {
  "a11y.volumeOf": "{{name}} volume",
  "player.muteOf": "Mute {{name}}",
  "multiroom.pageTitle": "Multi-room zones",
  "multiroom.createZone": "Create zone",
  "multiroom.updateZone": "Update zone",
  "multiroom.creating": "Creating …",
  "multiroom.loadingZones": "Loading zones …",
  "multiroom.activeZones": "Active zones",
  "multiroom.selectedDevices_one": "{{count}} device selected",
  "multiroom.selectedDevices_other": "{{count}} devices selected",
  "multiroom.selectedDevicesMin_one": "{{count}} device selected. Select at least 2.",
  "multiroom.selectedDevicesMin_other": "{{count}} devices selected. Select at least 2.",
  "multiroom.infoTitle": "Multi-room notes",
  "multiroom.infoItem1": "The first selected device automatically becomes the main speaker",
  "multiroom.infoItem2": "Use the star button to make another device the main speaker",
  "multiroom.infoItem3": "The main speaker and the grouped speakers play the same music in sync",
  "multiroom.editMasterFixed":
    "{{name}} stays the main speaker while you edit. To change it, dissolve the zone and create it again.",
  "multiroom.setMaster": "Make main speaker",
  "multiroom.setMasterFor": "Make {{name}} the main speaker",
  "multiroom.masterNow": "{{name}} is now the main speaker",
  "multiroom.masterPromoted": "{{removed}} deselected. {{name}} is now the main speaker",
  "multiroom.masterBadge": "Main speaker",
  "multiroom.slaveBadge": "Grouped speaker",
  "multiroom.inZone": "In zone",
  "stereo.degradedNow": "{{name}}: only one speaker is paired",
};

export function registerZonesBatch3I18n(): void {
  for (const [key, value] of Object.entries(ZONES_BATCH3_EN)) {
    i18n.addResource("en", "translation", key, value);
  }
}
