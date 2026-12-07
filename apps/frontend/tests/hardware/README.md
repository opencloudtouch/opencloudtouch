# Hardware tests

Real end-to-end checks against a running OCT and a real SoundTouch speaker: every step is a
click in the OCT UI, and the result is checked in the UI and on the speaker (through the OCT UI,
for example "Load from device"). They never run in CI, `test:all` or `test:e2e`, and skip
when their environment is missing. Run them on a test OCT and a test speaker only.

```sh
cd apps/frontend
CYPRESS_OCT_URL=http://<test-oct>:<port> \
CYPRESS_HW_DEVICE_ID=<device id> \
CYPRESS_HW_PRESET=<1-6> CYPRESS_HW_DLNA_PRESET=<empty slot 1-6> \
CYPRESS_HW_DLNA_SERVER="<media server name>" \
CYPRESS_HW_DLNA_FOLDER="Audio > Albums > <album>" \
CYPRESS_HW_DLNA_TRACK="Audio > Albums > <album> > <track>" \
CYPRESS_HW_TUNEIN_STATION="<TuneIn station that sends ICY titles>" CYPRESS_HW_RADIOBROWSER_STATION="<RadioBrowser station>" \
npm run test:hw
```

| Spec                        | Needs                                                       | Changes on the speaker                                                           |
| --------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `preset-start-steady.cy.ts` | OCT URL, device, preset                                     | volume 1, plays the preset, pauses                                               |
| `preset-kinds.cy.ts`        | OCT URL, device, `CYPRESS_HW_PRESET_KINDS` (kind:slot list) | volume 1, plays each kind, pause/resume, standby; JSON latency report in `.out/` |
| `dlna-preset-save.cy.ts`    | OCT URL, device, DLNA preset, DLNA server and folder/track  | writes the empty DLNA preset slot, empties it again at the end                   |
| `radio-now-playing.cy.ts`   | OCT URL, device, preset, TuneIn (and RadioBrowser) station  | overwrites the preset slot, volume 1, plays the station, standby                 |
| `preset-load.cy.ts`         | OCT URL, device (with at least one preset)                  | none (read-only)                                                                 |
| `play-key.cy.ts`            | OCT URL, device with at least one recent item               | volume 1, wakes the speaker, plays the most recent item, standby                 |
| `edit-prefill.cy.ts`        | OCT URL, device, preset, RadioBrowser and TuneIn station    | overwrites the preset slot                                                       |
| `play-now.cy.ts`            | OCT URL, device; stations and/or DLNA server + paths        | volume 1, plays each item from "Durchsuchen", standby; presets must not change   |

`play-now.cy.ts` also starts the playing station again (other provider, then the same row) when
both station variables name the same station; the dock must reach "Spielt auf", not the failure.

Multi-user latency (second browser follows a change): `node scripts/state-sync-latency.mjs`, usage at the top of the script; writes volume, playback, power and a preset name.

Choosing the slots: the speaker keeps each content on one slot only; storing it on a second slot
silently removes it from the first. `CYPRESS_HW_DLNA_PRESET` must therefore be an empty slot that
no other spec uses (not `CYPRESS_HW_PRESET`, not a slot in `CYPRESS_HW_PRESET_KINDS`), and
`CYPRESS_HW_DLNA_FOLDER`/`CYPRESS_HW_DLNA_TRACK` must name content that is on no other slot (for
example another album, or a single track instead of the `dlna-folder` album). The spec refuses a
non-empty slot, fails when another slot changed, and empties its slot at the end.

Paths are titles as the DLNA tab lists them, from the server root, separated by `>`.
Retries are off: a hardware run happens once.

`tests/hardware-pw/` holds the checks Cypress cannot do, run with Playwright
(`npm run test:hw:pw`, config `playwright.hardware.config.ts`, same environment):
`sse-reconnect.spec.ts` restarts the TEST OCT with `CYPRESS_HW_RESTART_CMD` while the page is open
and checks that a preset rename made afterwards appears without a reload (needs a radio preset in
`CYPRESS_HW_PRESET`; renames it and restores the name, no playback). Cypress proxies the page's
traffic and keeps the dropped event stream hanging, so the same check is red there for a tool reason.
`state-sync.spec.ts` opens two pages and checks within 3 s: a preset selected and a volume (1/2)
set on the speaker's own API (port 8090, address from OCT's device list) show in both pages; the
speaker's own power key puts both pages in standby; OCT's power button in page A wakes the speaker
into its last source (checked on the speaker's now playing) and puts it back in standby, page B
follows. Needs a radio preset in `CYPRESS_HW_PRESET` and the speaker in standby and idle; sets the
volume to 1 before playback and after every wake, ends in standby with volume 1.
`wizard-household.spec.ts` opens the setup wizard at step 8 for the device, clicks "Geräte-Setup
abschließen" and expects the line with OCT's shared household account (`CYPRESS_HW_HOUSEHOLD`, the
expected account id). Writes the speaker's account file only when it differs. With
`CYPRESS_HW_REBOOT=1` it also clicks "Gerät jetzt neu starten" and waits until the speaker's own
`/info` reports the household account with the same number of presets as before (reboots the speaker).
`household-media-server.spec.ts` needs two speakers of the same household account
(`CYPRESS_HW_DEVICE_ID`, `CYPRESS_HW_OTHER_DEVICE_ID`) and `CYPRESS_HW_DLNA_SERVER`, a media server
set up on neither speaker and used by no preset. It clicks "Einrichten" for the server on the first
speaker and expects the second one to list it READY in its own `/sources` (live, logs the time) or
to show the "Für alle Lautsprecher eingerichtet" text in its list. It then removes the server on
the first speaker (OCT API) and expects both speakers to drop it with unchanged presets.
`household-media-server-remove.spec.ts` needs the same variables (the server used by no preset). It
sets the server up on the first speaker through the UI if it is not READY there, clicks
"<server> entfernen" in that speaker's list and confirms, then expects both speakers to drop it from
their own `/sources`, both lists to show "Nicht eingerichtet" and both preset lists to be unchanged.
`marge-token.spec.ts` checks that the speaker's Marge token identifies it on `/full` (needs
`CYPRESS_HW_REBOOT=1` and `CYPRESS_HW_DOCKER`, a command prefix that runs docker on the TEST OCT's
host, e.g. `ssh <user>@<host> docker`; `CYPRESS_HW_CONTAINER` defaults to `opencloudtouch-test`).
Skips when the speaker plays. It reboots the speaker with the wizard header's "Gerät neu starten"
and expects the same account, presets and sources and, in the container log since the reboot,
"resolved by token" for the device, no "Handing token" and no clear-text token (read from the test
DB). It then sends `setMargeAccount` with the same account to the speaker (AddDevice 201 with
`Credentials`, still resolved by token), sets the device's IP in the test DB to `192.0.2.1` (one
UPDATE), reboots through OCT's wizard reboot endpoint and expects resolution by token with the
same presets; OCT must store the speaker's real IP again (asserted, plus an "IP updated" log line);
the IP is restored only as a safety net. Ends in standby with volume 1. Reboots the speaker
twice; writes the test DB row's IP.
`preset-import-gate.spec.ts` checks that OCT keeps its stored presets while the speaker uses another
Marge server (same variables as `marge-token.spec.ts`; needs stored presets in OCT and the speaker's
margeURL pointing at this OCT). Skips when the speaker plays and sets volume 1 first. It points the
speaker's URLs at `http://192.0.2.1:7777` with the wizard's modify-config (as step 5 does), reboots,
opens the device page and clicks "Vom Gerät laden": OCT's presets must stay unchanged and the
container log must show the gate line for the device without the foreign address. A finally block
points the speaker back at its original margeURL and reboots; the presets must still be intact
after a sync. Ends in standby with volume 1. Reboots the speaker twice; writes its SDK config.
`play-not-set-up.spec.ts` needs `CYPRESS_HW_DEVICE_ID` set to a speaker whose margeURL does not
point at this OCT (for example the second speaker before the wizard ran) and `CYPRESS_HW_TUNEIN_STATION`;
it skips when the margeURL points at this OCT or the speaker plays. It sets volume 1, opens
"Durchsuchen", starts the TuneIn station and expects the failure alert with "Der Lautsprecher konnte das
nicht abspielen." plus the sentence that the speaker must be set up with the setup wizard first, and
the retry button. Writes no speaker configuration; ends in standby with volume 1.
