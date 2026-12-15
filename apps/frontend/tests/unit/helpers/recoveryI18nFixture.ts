import { i18next } from "../../../src/i18n";

/**
 * English strings of the recovery screens added in the design-audit remediation. They are added
 * WITHOUT overwriting: once the locale files carry the keys, the real strings win and this only
 * guards against a missing key turning into a raw key in the tests.
 */
const EN: Record<string, string> = {
  "backups.restoreTitleDated": "Restore the backup from {{date}}?",
  "backups.restoreMessageNamed":
    "{{speaker}} gets the service addresses and network files from this backup back. Presets and the account on the speaker stay as they are.",
  "backups.restoreNotice": "{{speaker}} then restarts and plays nothing for about 2 minutes.",
  "backups.deleteTitleDated": "Delete the backup from {{date}}?",
  "backups.deleteMessageNamed":
    "The backup of {{speaker}} from {{date}} is permanently deleted from the OCT server.",
  "backups.deleteNotice": "This cannot be undone.",
  "backups.creating": "Creating backup …",
  "backups.restoring": "Restoring …",
  "backups.deleting": "Deleting …",
  "backups.errors.load":
    "The backups of {{speaker}} could not be loaded. Check that the OCT server is running and try again.",
  "backups.errors.create":
    "The backup of {{speaker}} could not be created. Check that the speaker is switched on and reachable on the network, then try again.",
  "backups.errors.delete":
    "The backup from {{date}} could not be deleted. Check that the OCT server is running and try again.",
  "backups.errors.restore":
    "The backup from {{date}} could not be restored to {{speaker}}. Check that the speaker is switched on and reachable on the network, then try again.",
  "backups.errors.restoreNotRestarted":
    "The backup from {{date}} could not be restored to {{speaker}}; the speaker was not restarted. Check that it is switched on and reachable on the network, then try again.",
  "emergency.keepHeading": "Keep data: <key>Volume minus</key> + <key>Preset 4</key>",
  "emergency.eraseHeading": "Erase everything: <key>Volume minus</key> + <key>Preset 1</key>",
  "emergency.step3Keys":
    "Hold the keys of your variant (<key>Volume minus</key> + <key>Preset 4</key> or <key>Volume minus</key> + <key>Preset 1</key>) and plug the power supply back in while holding them.",
};

export function addRecoveryStrings(): void {
  const nested: Record<string, unknown> = {};
  for (const [dotted, text] of Object.entries(EN)) {
    const parts = dotted.split(".");
    let node = nested;
    for (const part of parts.slice(0, -1)) {
      node = (node[part] ??= {}) as Record<string, unknown>;
    }
    node[parts.at(-1) as string] = text;
  }
  // deep merge, never overwrite existing strings
  i18next.addResourceBundle("en", "translation", nested, true, false);
}
