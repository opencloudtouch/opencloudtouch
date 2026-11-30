/**
 * Cypress config for the local real-hardware UI test (never in CI, never in test:all or test:e2e).
 *
 * Runs against a running OCT with a real speaker. Everything comes from the environment:
 *   CYPRESS_OCT_URL        base URL of the running OCT (it serves the UI and the API)
 *   CYPRESS_HW_DEVICE_ID   device id of the test speaker
 *   CYPRESS_HW_PRESET      preset number (1-6) to start (radio), or to overwrite
 *   CYPRESS_HW_DLNA_PRESET empty preset slot (1-6) the DLNA save spec writes and empties again
 *   CYPRESS_HW_DLNA_SERVER media server name as listed in the DLNA tab (set up on the speaker)
 *   CYPRESS_HW_DLNA_FOLDER folder to save, as a path from the server root: "A > B > Folder"
 *   CYPRESS_HW_DLNA_TRACK  track to save, as a path from the server root: "A > B > Track"
 *   CYPRESS_HW_TUNEIN_STATION TuneIn station that sends ICY titles (search term and result)
 *   CYPRESS_HW_RADIOBROWSER_STATION RadioBrowser station (search term and result)
 *   CYPRESS_HW_PRESET_KINDS comma list kind:slot, kinds hls, mp3, dlna-folder, dlna-track,
 *                          unsupported, e.g. "hls:6,mp3:2,dlna-folder:1,unsupported:4"
 * Without them the specs skip. See tests/hardware/README.md.
 *
 * Run: npm run test:hw
 */
import { defineConfig } from "cypress";
import base from "./cypress.config";

const env = process.env;

export default defineConfig({
  ...base,
  expose: {
    octUrl: env.CYPRESS_OCT_URL ?? "",
    deviceId: env.CYPRESS_HW_DEVICE_ID ?? "",
    preset: env.CYPRESS_HW_PRESET ?? "",
    dlnaPreset: env.CYPRESS_HW_DLNA_PRESET ?? "",
    presetKinds: env.CYPRESS_HW_PRESET_KINDS ?? "",
    dlnaServer: env.CYPRESS_HW_DLNA_SERVER ?? "",
    dlnaFolder: env.CYPRESS_HW_DLNA_FOLDER ?? "",
    dlnaTrack: env.CYPRESS_HW_DLNA_TRACK ?? "",
    tuneinStation: env.CYPRESS_HW_TUNEIN_STATION ?? "",
    radiobrowserStation: env.CYPRESS_HW_RADIOBROWSER_STATION ?? "",
  },
  e2e: {
    ...base.e2e,
    baseUrl: env.CYPRESS_OCT_URL || null,
    specPattern: "tests/hardware/**/*.cy.ts",
    excludeSpecPattern: [],
    // A retry would start the speaker again: a hardware run happens once.
    retries: 0,
    // The full media server search of the DLNA tab answers in 5-10 s.
    responseTimeout: 30000,
  },
});
