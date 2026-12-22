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
| `diagnosis.cy.ts`           | OCT URL, device                                             | none (read-only); checks the redacted export                                     |
| `language-wake.cy.ts`       | OCT URL, device                                             | language 0 only: wakes it once (SETUP), sets language 2, wakes again; standby    |
| `source-keys.cy.ts`         | OCT URL, device                                             | none (read-only)                                                                 |
| `firmware-index.cy.ts`      | OCT URL                                                     | none (the speaker is not contacted)                                              |
| `preset-rename.cy.ts`       | OCT URL, device, preset (a radio slot)                      | renames that slot on the speaker (same station), restores the old name           |
| `recents.cy.ts`             | OCT URL, device, two filled presets, speaker paired here    | volume 1, plays two presets, standby                                             |

`play-now.cy.ts` also starts the playing station again (other provider, then the same row) when
both station variables name the same station; the dock must reach "Spielt auf", not the failure.

`tests/hardware-pw/alarm.spec.ts` (`CYPRESS_HW_ALARM=1`, `CYPRESS_HW_PRESET` a radio slot) sets a
one-time alarm on the "Wecker" page two minutes ahead at end volume 1 and waits for it;
`tests/hardware-pw/sleep-timer-restart.spec.ts` (`CYPRESS_HW_SLEEP=1`, `CYPRESS_HW_RESTART_CMD`)
restarts the TEST OCT during a 2-minute sleep timer. `apps/backend/scripts/hw_mdns.py`
(`OCT_HW_SPEAKER_IP`, optional `OCT_DISCOVERY_INTERFACE`) checks that OCT's mDNS query finds the
test speaker; it only reads the answers.

Multi-user latency (second browser follows a change): `node scripts/state-sync-latency.mjs`, usage at the top of the script; writes volume, playback, power and a preset name.

Listening: `tests/hardware-pw/listen.ts` lets `preset-buffering.spec.ts`, `sleep-timer.spec.ts` and
`alarm.spec.ts` check that the speaker really is audible or silent, through the test PC's
microphone. Opt-in with `HW_LISTEN=1` and `HW_MIC` (the DirectShow name of the input, for example
`Mikrofon (Realtek(R) Audio)`); needs ffmpeg on the PATH and runs on Windows only. The room noise is
measured right before the speaker plays, then the volume is raised in steps (20, 30, 40, 50; the
highest with `HW_LISTEN_MAX`) until the speaker is 10 dB over it. This raises the volume above 1
for that check only; the specs put it back to 1 at the end. It only tells sound from silence, not
which station plays.

Choosing the slots: the speaker keeps each content on one slot only; storing it on a second slot
silently removes it from the first. `CYPRESS_HW_DLNA_PRESET` must therefore be an empty slot that
no other spec uses (not `CYPRESS_HW_PRESET`, not a slot in `CYPRESS_HW_PRESET_KINDS`), and
`CYPRESS_HW_DLNA_FOLDER`/`CYPRESS_HW_DLNA_TRACK` must name content that is on no other slot (for
example another album, or a single track instead of the `dlna-folder` album). The spec refuses a
non-empty slot, fails when another slot changed, and empties its slot at the end.

Paths are titles as the DLNA tab lists them, from the server root, separated by `>`. The DLNA view
lists 50 entries per page: a folder in the path must be among the first 50 of its parent.
Retries are off: a hardware run happens once.

The test OCT serves the frontend from `apps/frontend/dist`, but `npm run build` writes to
`.out/dist`: copy the fresh build to `apps/frontend/dist` before a run, or the specs test an old UI.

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
`preset-art.spec.ts` (needs `CYPRESS_HW_REBOOT=1`, `OCT_HW_SPEAKER_IP`, an empty slot in
`CYPRESS_HW_PRESET` and the speaker set up with the test OCT) stores a preset with a picture through
the speaker's own API, expects the picture in OCT and, after one reboot, on the speaker; plays
nothing and empties the slot again.
`connection-state.spec.ts` (needs `CYPRESS_HW_REBOOT=1`) keeps a device page open, reboots the
speaker through OCT's device reboot route and expects the offline banner, then the banner gone
again without a reload; ends with volume 1.
`preset-reconcile.spec.ts` needs `CYPRESS_HW_PRESET` (a radio slot) and `CYPRESS_HW_STOP_CMD` /
`CYPRESS_HW_START_CMD` (shell commands that stop and start the TEST OCT): it renames that slot on
the speaker while OCT is stopped and expects the new name in OCT after the start, without "Vom
Gerät laden"; restores the old name.
`wizard-pairing.spec.ts` is opt-in (`CYPRESS_HW_WIZARD=1`, `CYPRESS_HW_REBOOT=1`,
`OCT_HW_SPEAKER_IP`): it backs the speaker up with `apps/backend/scripts/hw_speaker.py`, clicks
the whole setup wizard, expects "Alle Checks bestanden!", the order finalize, reboot,
pair-account, verify, an unchanged `Sources.xml`, no temp files, a read-only rootfs and the
firmware-written `global`/`false` account, and in every case restores the files byte-exact,
reboots and waits for the speaker's previous margeURL. The speaker must reach the test OCT.
`restore-clean.spec.ts` is opt-in (`CYPRESS_HW_RESTORE=1`, `CYPRESS_HW_REBOOT=1`,
`OCT_HW_SPEAKER_IP`): it backs the speaker up, points its override and hosts at the test OCT through
the wizard API, runs the restore wizard's clean restore in the browser and expects "Wiederherstellung
bestätigt" from the observed reboot, the Bose address, no override, no OCT hosts block, a read-only
rootfs, empty presets and `succeeded` in the restore audit log; afterwards it restores the files
byte-exact, waits for the real reboot and stores the presets back. No firewall rule needed.
`wizard-household.spec.ts` follows the GAP-03 flow: finalize writes nothing account-related; with
`CYPRESS_HW_REBOOT=1` it reboots and clicks "Vollständige Überprüfung starten", which pairs the
speaker through `setMargeAccount`, then polls the speaker's `/info`.

Outside the browser: `apps/backend/scripts/hw_sse_slow_consumer.py` (`OCT_URL`,
`OCT_HW_DEVICE_ID`) checks that a client that falls behind has its event stream ended and gets a
new snapshot; it only reads from the speaker. `apps/backend/scripts/hw_speaker.py` backs up,
restores and inspects the speaker named by `OCT_HW_SPEAKER_IP` (no default). The step-by-step
manual counterpart of every spec is `docs/testing/REDESIGN_RETEST_GUIDE.md`.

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
the retry button. Writes no speaker configuration; ends in standby with volume 1. The speaker must
not reach this OCT's station URL: one that does plays the station anyway (it fetches the Orion
URL directly), so the check only holds against an OCT the speaker cannot reach.
`recents-dlna-save.spec.ts` needs `CYPRESS_HW_DLNA_PRESET` (an empty slot) and a media library
entry in the speaker's recents (play a title from the media library first); it skips when the speaker
plays. It saves that entry into the slot through its save button in "Zuletzt gespielt", presses the
preset key, expects the speaker to play it and empties the slot again. Ends in standby with volume 1.
