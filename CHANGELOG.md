# Changelog

All notable changes to OpenCloudTouch are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

The web interface was checked completely (207 findings, see [UI audit](docs/testing/UI_AUDIT_2026-12.md)); the steps to test the changes are T139 to T210 in the [re-test guide](docs/testing/REDESIGN_RETEST_GUIDE.md).

### Added
- Every page has its own title in the browser tab, and a new page starts at the top with the focus on its title
- The emergency guide, server backups, diagnostics, settings, About and licences open without a known speaker; the welcome page links to help and accepts an IP address
- The setup wizard offers "Other or not sure" for the computer, explains both SSH choices, and says when the network could not be detected
- Media library: "Search the whole library" when the filter finds nothing, "One level up" in an empty folder

### Changed
- OCT asks before it changes something you may lose: a restore names the presets it deletes, "Load" names the speaker whose presets are replaced, repairing a stereo pair names both speakers, and deleting a preset names its station
- Results are stated, not assumed: a restore or a new stereo pair whose answer was lost says "result unknown" instead of "failed" or "successful"
- Errors name what failed, what stays unchanged and the next step, in the chosen language, and offer "Retry"; server texts are no longer shown
- Settings share one row with switch, consequence, "Saved" and error; the result stays next to its control
- The volume slider lets the page scroll, sets the volume on release and moves by 1 with the arrow keys (was 5)
- Another speaker can become the master of an existing zone; new alarms start on the first preset with a station and warn about an empty one
- Texts: calm wording without exclamation marks, complete translations, correct Polish plurals, dates and numbers in the format of the language
- Text follows the font size set in the browser, larger and smaller; at the default size nothing changes, and text fields never go below 16 px
- One set of colours, sizes, spacing and motion for all pages; long names scroll once instead of forever
- Long names and titles scroll at a comfortable reading speed (about 60 px/s, faster on the way back) instead of about 13 px/s
- A message with a button such as "Retry" stays until you use it, close it or leave the speaker, instead of 5 seconds; it covers nothing for good, the page can be scrolled clear of it

### Fixed
- The arrows beside the device card stay in the middle of the page for every speaker instead of moving with the height of its card
- While a restore works on a speaker, OCT refuses every other change and restart of it, saving and deleting presets, and a second restore (409 `restore_already_running`), also after the browser was closed. A restore is refused while another change runs and for three minutes after a restart (409 `speaker_change_running`). The page says that nothing was changed and how long to wait
- One failed refresh of the speaker list no longer replaces the page you are working on
- Long labels, large text and narrow, low or zoomed screens: buttons, badges and dialogs wrap instead of overlapping or leaving the screen, in all ten languages
- Keyboard focus stays on the page when Retry closes its error box in setup steps 3, 5 and 9, when a preset fails to start, and when a step locks the restart key
- Keyboard and screen readers: the focus stays on a running control and moves on when a control goes away, repeated buttons name their speaker, results and errors are read out, also while a dialog is open
- Pinch zoom works on every page; choices and progress are visible in high contrast modes
- A double click on "Next" no longer skips a wizard step, a restart is locked while a backup or a write runs, and a failed permanent SSH is no longer reported as done
- A station with an invalid homepage no longer crashes the app; a failed save keeps the dialog open with the reason
- The address dialog of the welcome page no longer erases the stored list when it could not be loaded
- "Start setup" for stereo speakers opens the wizard instead of "Page not found"
- A failed update check is no longer shown as "up to date"

---

## [3.0.0] - 2026-12-24

### Added
- A media library entry in "Recently played" can be saved as a native DLNA preset like a radio entry (`POST /api/presets/dlna/from-recent`); the object is read live from the media server, a folder without a title first asks for confirmation, an entry that cannot be saved answers 404 `recent_not_saveable`
- DLNA media servers can be browsed page by page from OCT, with a folder filter, an album view, a "whole folder" entry and automatic loading while scrolling; folder lists are read live, discovered servers are cached and rediscovered in the background (see [ADR 009](docs/adr/009-dlna-native-presets-speaker-as-truth.md))
- Native DLNA presets: a folder or track is stored on the speaker exactly as the speaker's `/navigate` returns it (`POST /api/presets/dlna`); a folder whose first entry is not audio needs a confirmation (409 `dlna_folder_no_audio_first`). The preset list is answered from OCT's rows at once and synced from the speaker in the background; every preset change (from OCT, another app or the speaker) is pushed to all open pages as a `presets` event. A hi-res FLAC track (above 48 kHz) shows a warning before saving, and DLNA preset rows show title and artist
- Media server setup per speaker (`/api/dlna/native`): list the servers with their live state (`ready`, `not_enabled`, `unavailable`), enable one through the speaker's own registration, remove one; if presets use it, OCT lists the affected slots and "remove anyway" keeps them
- The Marge emulation answers the speaker's media-server source calls (`POST`/`DELETE /streaming/account/{account}/source`, `GET .../sources`), lists the stored servers in `/full` and `.../sources` with the speaker's `STORED_MUSIC` provider id (50 on migration version 0, 7 from version 1) and sends `sourcesUpdated` to the speaker after each change
- A speaker migration service records a migration version per speaker at startup and when a speaker comes back online; no migration step is registered yet, so the existing provider ids stay unchanged
- Playback errors reported by the speaker (`errorUpdate`) are forwarded as a `source_error` event on the device event stream
- Now-playing shows the preset number of a playing DLNA preset (matched by location and account), and shuffle/repeat are read from the speaker and set with its keys; previous/next follow the speaker's skip markers (`skip_enabled`, `skip_previous_enabled`), the preset row state no longer jumps while the speaker restarts a track, and the preset of any source is matched by its ContentItem
- Household account: setup wizard step 8 puts every speaker into one shared Marge account (OCT's DB is written before the speaker); `/full` answers only the calling speaker, identified by a per-device Marge token (`Refresh`/`Credentials` headers), else by its IP, else HTTP 503; a speaker identified by its token from a new IP gets its IP updated
- Household media servers: a server set up on one speaker is stored for the account and pushed to every speaker; a new `pending` state shows a speaker that has not picked it up yet, and removing a ready server removes it on all speakers without touching presets
- Alarms ("Wecker" page, `/api/alarms`): OCT keeps alarms per speaker or zone master, since the speakers have none: a time, weekdays or once, a preset, an optional duration (15, 30, 60 or 90 minutes) and an optional slow volume raise. An alarm rings in the time zone of the browser it was saved in, whatever time zone the server runs in, and the page shows every alarm in the browser's time. At the time OCT presses the preset key; the speaker keeps the volume it had in standby, and a volume changed by hand stops the slow raise. The last result (played, no playback, failed) is shown, a one-time alarm switches itself off and an alarm saved after its time waits for the next one
- Sleep timer with fade-out per speaker or zone master (1-240 minutes, `/api/devices/{id}/sleep-timer`): over the last minute the volume fades out, the speaker goes to standby and gets its volume back. A running timer survives an OCT restart; one that ended while OCT was down does not switch the speaker off late
- Speaker backups on the OCT server (`/api/devices/{id}/backups`, recovery page): a read-only copy of the speaker's settings with checksums (newest 5 kept, never logged or downloadable, as it holds music-service logins); a restore writes back only the files OCT's setup changes and reboots through the firmware. A guide explains the USB emergency update of a speaker that no longer starts
- Device diagnosis (`GET /api/diagnostics/devices/{id}`, a check per speaker on the diagnostics page): read-only findings on reachability, identity, firmware, service address, account pairing, network, services, the last device error and a missing language, each with effect and next step, and a redacted export (addresses, accounts and the deviceID masked, at most 64 KB)
- A speaker without a language (it wakes into its setup source after every standby) gets one: diagnostics offers "Set language", and the setup wizard sets the page language on such a speaker; a set language is never changed
- Discovery also asks mDNS (`_soundtouch._tcp`) and joins the answers with SSDP by deviceID; sync re-probes every known speaker at its stored address, the SSDP search leaves through the LAN interface (`OCT_DISCOVERY_INTERFACE`) and a listener for SSDP announcements picks up new or moved speakers (`OCT_DISCOVERY_LISTEN` switches it off)
- The browser event stream carries an event id, schema version and timestamp and publishes each speaker's connection state; the event payloads and the device capabilities are published in OpenAPI
- The Marge emulation answers the firmware's support upload and recent deletion, and logs every other unknown `/streaming` call with a 404; speakers calling `/full` that OCT cannot match are reported
- Startup log: one line says whether a household account exists (`present` or `none`); the account id is never logged
- Recently played list on each device card (`GET /api/devices/{id}/recents`, `POST .../recents/{recent_id}/play`): up to 50 items of the speaker, newest first; a row plays the item again, and a radio entry can be saved as a preset
- Restore wizard: every backup of the speaker can be chosen by date and time, not only the newest one; a corrupt backup cannot be chosen and says why
- DLNA: a folder among the library search results opens like in the folder list, and "Search results" leads back to the same hits
- Playback errors of media servers name the cause: the file is gone, the server sends no data, the file is broken, the speaker is busy, or the server was lost during playback
- The preset row and the play dialog show "Buffering…" between starting a station and playing
- The device search names the speakers it could not read and offers to check each of them again
- The wait after restoring a server backup shows its steps and reports the speaker as back only after the observed restart

### Changed
- Setup no longer edits the speaker's hosts file: OCT hands the speaker links with its own address (from `OCT_BACKEND_URL`, the address the speaker used, or the speaker's margeURL) instead of `content.api.bose.io`; the hosts step remains only when an HTTPS proxy on port 443 is detected, an existing OCT hosts block gets the new OCT address when the configuration is applied, and the verification checks hosts and DNS redirects only where a hosts block is expected or present (`hosts_expected` in `POST /api/setup/wizard/verify-setup`)
- The service list for the speakers (`/bmx/registry/v1/services`) names only the services the firmware knows (TuneIn and internet radio) and no longer links to documents OCT does not serve; RadioBrowser stations play as internet radio as before
- API documentation: the routes document the HTTP error statuses they raise (`responses` in `openapi.yaml`); `station_homepage`, `station_favicon` and `source` of the preset response are optional (they were nullable before, the response itself is unchanged)
- Setup wizard: going back keeps the result of every step, and a finished step can be repeated; the wizard ends on one screen with a summary of what the setup really did and what OCT does not replace
- Setup and restore wait for the speaker's observed restart instead of counting down 100 seconds; after 4 minutes without an answer they offer "Check again"
- Alarm editor: choose "once" or weekdays, and delete the alarm from the editor
- The sleep timer shows on its pill that the volume goes down in the last minute
- Pages that cannot load their data show one translated sentence with "Retry" instead of the raw error text
- The result of "Load presets from speaker" stays under the button instead of disappearing as a short message
- On AUX and Bluetooth the previous, play and next keys stay in place, disabled, with the reason under them
- Device check, server backups, media servers, the emergency guide and the multi-room checkboxes follow the new design

### Removed
- The meaningless `uuid_was_collision` field of the setup wizard finalize response (`POST /api/setup/wizard/finalize`); no client reads it

### Fixed
- Welcome screen (no device yet): it shows the notice that OCT cannot be reached like every other page
- Device search: one speaker that accepts no connection no longer fails the whole search ("Fehler bei der Gerätesuche"). The speakers are read at the same time with a limit of 8 seconds each, and the search reports the unreachable one as failed. Opening a connection to a speaker no longer stops OCT for up to 12 seconds; this also affected alarms, timers, presets, zones, media servers and the setup wizard
- Presets: OCT no longer overwrites or clears its stored presets from a speaker whose margeURL points at another Marge server or whose `/info` cannot be read; the import logs one line and keeps the stored presets (GET presets, POST sync and the presetsUpdated event); "Vom Gerät laden" then shows a hint that the stored presets stay unchanged instead of the success message (`kept_stored_presets` in the POST sync response).
- Play now: when a speaker refuses a station or reports a source error, OCT reads its margeURL once; if it does not point at this OCT, the play dialog adds that the speaker must be set up with the setup wizard first (502 `speaker_not_set_up`, `not_set_up` on the `source_error` event). Normal playback adds no request.
- A started station or preset shows as playing only once the speaker really plays (after its buffering), not while it still buffers; stale now-playing reads are no longer taken over
- Starting playback from standby keeps the volume the speaker had instead of the firmware's turn-on volume (GAP-32)
- The account answer for a speaker carries the name OCT knows, as the firmware expects (GAP-08)
- Discovery recognises speakers by both ids the Bose app knows and on any port (GAP-28)
- Grouping speakers from standby keeps the volume each of them had; the firmware wakes them with volume 10
- Presets of sources OCT does not model itself (Spotify and others) and TuneIn presets of another OCT are handed back to the speaker unchanged instead of being replaced (GAP-36); a preset renamed on the speaker keeps its new name
- The setup wizard keeps the presets and media servers of a speaker moved from another OCT, and verify waits for the firmware to write its files after pairing instead of reporting a correct setup as failed
- A restore validates the files before writing them atomically, restores presets through the speaker and confirms success only after the observed reboot; each step is recorded in the audit log (`GET /api/wizard/audit-log`)
- Zones and stereo pairs follow the speakers' own events at once; a zone whose master reports none is dissolved immediately instead of after up to 45 minutes (GAP-33/34/35)
- An offline speaker is shown as offline again (the frontend compared the connection state in the wrong case)
- A key sent to a speaker is reported as accepted, not as pressed successfully, since transport keys do nothing on AUX, Bluetooth and in standby (GAP-42)
- The Marge and BMX answers follow what the firmware reads: routes no firmware calls are removed and the streaming token call gets an empty answer (GAP-11/12/15/37)
- Stereo pairs: play/pause, stop, next/previous, shuffle and repeat now reach the speaker that is the pair's master at that moment; the speakers move this role by themselves (for example with Bluetooth) and the other speaker ignores these keys. Presets, volume and power still go to the left speaker.
- Setup wizard and docs: say which speaker functions OCT does not replace (the voice assistant Alexa and the firmware's usage statistics still contact outside servers; block them in the router) (GAP-21)
- Stereo pairs: a preset started from standby now plays the station stored on the left speaker, also when the right speaker is the master; before, the speakers played the preset the right speaker has in the same slot. "Play now", "play recent" and alarms also start what was chosen instead of the pair's last item or the other speaker's preset.
- Stereo pairs: the pair card and the create dialog no longer call the left speaker the main speaker, because the speakers change that role by themselves; the dialog now only says that the pair uses the presets of the left speaker.
- Stereo pairs: creating a pair directly through the API now refuses a speaker whose margeURL points at another Marge server (409 `stereo_pair_device_not_provisioned`), not only one without an account; an unreadable `/info` does not refuse.
- Zones: dissolving a zone no longer logs two error tracebacks when the speaker already ended the zone with its last slave; real failures are still logged as errors and the stored zone is always removed.
- A second backup on the same day no longer replaces the first one: backup names carry the time, and an existing backup is never overwritten
- Going back from the check of the restore wizard no longer starts the whole restore a second time
- Setup wizard: a step opened by link no longer starts without the speaker's address
- The setup summary shows the real backup folder, and SSH and the backup only as they were really set up
- Media servers are searched on the configured LAN interface (`OCT_DISCOVERY_INTERFACE`), so a host with several network adapters finds them
- Setting up a media server no longer reports "not available" while the speaker is still contacting it: OCT waits up to 15 seconds until it is ready
- TuneIn presets keep playing after a speaker restart: the preset sync now carries the station id, and a TuneIn preset another app stored on the speaker keeps its own id
- Wave SoundTouch: while the console plays its own source (CD, radio or AUX), OCT says so instead of "No station", and refuses a zone with it as master, because the members would stay silent (409 `zone_master_plays_local`)

### Security
- Development tooling: black 26.10.1 (GHSA-cg8m-r9f2-5wm2) in the dev requirements and the CI formatter job
- The container image is based on the current `python:3.11-slim` (3.11.18, Debian 13) and no longer ships curl and its 21 dependent libraries (Kerberos, LDAP, SASL, GnuTLS, ...) or pip/setuptools/wheel; the health check uses bash instead of curl. Release builds no longer reuse a cached `apt-get upgrade` layer, so every release ships the Debian security fixes available at build time

---

## [2.1.0] - 2026-11-16

### Added
- Stereo pairs for SoundTouch 10 (LEFT/RIGHT) can be created, listed, repaired and dissolved from the multi-room page, without SSH access to the speakers
- The speaker-facing Marge emulation answers the group calls (create, read, rename, delete, teardown), `provider_settings` and the recents the speaker reports (`POST .../device/{id}/recent`)
- A stereo pair shows as one device in the device list: the pair name, "2× model", the main speaker's IP, an "L/R Stereo" badge and both speakers in the footer; the second speaker is no longer listed there, and the pair is dissolved from its card (presets stay on the main speaker)
- Group changes on a speaker (`groupUpdated`) are parsed and forwarded as a `group` event on the device event stream; the pair list refreshes on it

### Fixed
- Setup no longer writes the speaker's account file (`SystemConfigurationDB.xml`) over SSH or reboots with a raw `reboot` (GAP-03): after the setup reboot the wizard pairs the speaker through its own `setMargeAccount`, so it registers at OCT and keeps its account state itself; the wizard and the restore reboot through the firmware's `sys reboot` after a `sync`
- A browser page that falls behind the live device updates (200 queued events) no longer silently keeps an outdated view: OCT ends that page's event stream, the page reconnects at once and receives the current state of every speaker
- The source keys on a device card show only the sources the speaker has: a SoundTouch 300 gets no AUX key and a SoundTouch Portable no Bluetooth key (live captures of both models list no such source), so no key looks usable and then fails. A source counts when the speaker lists it at all: an unpaired Bluetooth is "unavailable" but still selectable to pair. Until a speaker's sources are detected every key stays. The device capabilities carry the new `listed_sources` (`null` = not detected)
- SSDP discovery identifies a speaker by its validated deviceID (the UPnP `serialNumber`), which is not the speaker's network MAC; a description whose serial is not a deviceID is no longer taken for a SoundTouch
- A preset stored on the speaker while OCT was offline (press-and-hold, another app) is no longer overwritten by OCT's older list at the speaker's next restart: whenever OCT connects or reconnects to a speaker it reads the speaker's presets and takes them over (the speaker wins), then pushes the list to open pages
- Recently played items are no longer lost at a speaker restart: OCT keeps up to 50 per speaker like the firmware (was 20, and the speaker replaces its own list with OCT's at every sync), and treats two items as the same only when source, type, location and account all match, as the speaker does
- OCT's firmware index no longer offers speakers a download from `downloads.bose.com`: every release now points back at OCT, which refuses every image, so a speaker on older firmware can no longer pull and flash a Bose update through OCT (the update check only compares a CRC, there is no signature). Firmware and update paths (`/ced/`, `/updates/`, also with a doubled leading slash) are never answered with the web app's page
- Every file the setup wizard and the restore write on a speaker (`/etc/hosts`, `/etc/ntpservers.txt`, the config override and its first copy from the stock config, `Presets.xml`, `Sources.xml`, `SystemConfigurationDB.xml`) is now written next to the target and renamed on the same filesystem, so a power loss can no longer leave a truncated or empty file; `/etc/hosts` is never written without its `127.0.0.1 localhost` entry
- The setup wizard no longer overwrites an existing `Sources.xml` on the speaker, which erased the music-service credentials (and replaced the only backup on a second run); the file is only created on a factory-new speaker, and the speaker rebuilds its source list from OCT's account document. The wizard now reports "Sources.xml present"
- The setup wizard can no longer leave a speaker in a reboot loop through its config override: `/mnt/nv/OverrideSdkPrivateCfg.xml` is validated before every write (parsable XML, non-empty http(s) `margeServerUrl`/`statsServerUrl`/`swUpdateUrl`/`bmxRegistryUrl`, stock keys kept) and replaced atomically on the same filesystem; restoring the backup uses the same safe path, and the unused `/mnt/nv/SoundTouchSdkPrivateCfg.xml` copy is no longer written
- Renaming a stereo pair works: the speaker answers `PUT /updateGroup` with 405, so the rename is sent as `POST /updateGroup` with the whole group
- Every action sent to a speaker (rename, volume, mute, source, key, bass, reboot, preset save/delete, preset load) answers HTTP 503 with code `device_unreachable` and a fixed, readable text (no IP address, no client library text; the details go to the log) when the speaker is offline and changes nothing in OCT; saving a preset no longer succeeds in OCT alone
- Deleting a preset in OCT now also clears the slot on the speaker (HTTP 503 and nothing deleted when the speaker is unreachable), and "Load from device" mirrors the speaker: slots the speaker does not have are removed from OCT.
- Renaming a speaker (from the app or `/name`) works again with the OCT Marge emulation: the speaker's rename call `PUT .../device/{id}` is answered and the new name is stored
- Presets written on the speaker (`PUT/DELETE .../device/{id}/preset/{n}`) are taken over, and `GET .../device/{id}/recents` is answered; the speaker no longer logs 404 for them
- Presets with an unknown source (for example `INTERNET_RADIO`) were missing on the speaker after the account sync change; they are announced as `LOCAL_INTERNET_RADIO` now
- The speaker's account sync (`/streaming/account/{id}/full`) is answered with an `<account>` document; the old `<boseAccount>` root made the speaker fail its sync every minute and broke group creation
- Metadata (title/artist) for TuneIn presets learned from a speaker: the relative station location is resolved to a stream URL before the stream is probed

---

## [2.0.1] - 2026-11-13

### Added
- The `linux/arm/v7` image now starts on ARM NAS devices with a 32 KB memory page size (for example WD My Cloud EX2 Ultra): Debian runtime libraries are rebuilt with 64 KB segment alignment and the entrypoint runs a library self-test instead of rejecting 32 KB kernels. Docker 20.10.9 or newer needs no setting; Docker 19.03.x needs the seccomp profile `seccomp-legacy-docker.json` (attached to every release)
- CI scans the final arm/v7 image for ELF segments that are unsafe on 32 KB pages and runs a QEMU smoke test

---

## [2.0.0] - 2026-11-08

### Added
- Redesigned setup and restore wizards with a shared design, progress tracker, focus management and full keyboard and screen-reader support
- Redesigned app shell, presets page, local control, zones, firmware, settings, diagnostics, about and licenses pages with swipe navigation between devices, a sticky device switch bar and a native `<dialog>` based modal
- Remove button with a confirmation dialog for online and offline devices in presets and local control; saved presets are kept (#520)
- `/health` reports the server `uptime`; the About page shows "running since" (#521)
- Link to the licenses page on the About page, keeping the selected device (#528)
- Toast after every network scan that names the newly discovered devices
- `PUT /api/devices/{id}/source` switches a device to Bluetooth, AUX or AirPlay
- Translated restore step and validation messages via stable `message_code` / `message_params` (all 10 locales, English fallback)
- Cypress suites for responsive layout (overlap, overflow and clipping audit) and for axe accessibility of every wizard state
- Machine-readable `code`, `params` and `extra` in API error responses (`ErrorDetail`), `errors[].path`/`code` for field errors, `raise_coded()` and an error-code registry (`core/error_codes.py`); all existing keys are unchanged.
- Frontend: typed `ApiError` thrown by `throwIfNotOk` and translated messages via `getApiErrorMessage`/`getFieldErrors` (`errors.api.*` in all locales).

### Changed
- Renaming a device uses only the device REST API (`POST /name`, like the Bose app). The SSH fallback that edited `SystemConfigurationDB.xml` was removed, a failed rename now answers 502 and leaves the stored name unchanged; control characters in the name are rejected (422)
- The navigation entry "Presets" is now "Devices" (all 10 locales). The device card is the single place for a device: now playing with a source switch (Presets, Bluetooth, AUX), previous/next/play keys for sources with tracks, volume, presets and remove
- Preset rows are toggles: a tap starts, pauses or resumes the preset; a small button next to it changes the station (behaviour change: the tap on the name used to open the station search). "Presets" in the source switch plays the preset the device played last
- The "Local control" page (`/local`) was removed; it was not linked anywhere and its source chips did not switch anything. Its functions live on the device card
- Restore: backup timeout raised to 10 minutes; archive validation searches the whole archive
- Device cards load from a small in-memory cache that is warmed for the neighbouring devices only
- Settings: a failed log download shows a translated reason instead of failing silently (#527)
- Frontend: the wire-shape interface `ApiError` is now `ApiErrorBody`.
- `ErrorDetail` and `ErrorItem` are part of the generated OpenAPI schema.
- `/health` has a typed response model (`HealthResponse`) in the OpenAPI schema; the frontend type is generated from it.
- The SoundTouch WebSocket client uses the `websockets.asyncio` API and ignores `HTTP(S)_PROXY`/`ALL_PROXY` for LAN devices; minimum `websockets` is now 15.0.

### Fixed
- Devices without the OCT redirect block in `/etc/hosts` were reported as `configured` by the health check and the setup verification (the grep fallback printed a second `0`)
- A second device scan now gets an explicit "already in progress" event instead of a bare HTTP 409, so real failures are no longer labelled "already running"
- Layout overflow and overlap on the presets, local control, multi-room and settings pages, the swiper, the navigation and the empty state
- False "unexpected content" warnings when validating a restore archive
- Accessibility: skip link and `main` landmark, heading order, contrast tokens, translated `aria-label`s, `html lang` sync, toast roles and reduced-motion support
- ci(pr-review): welcome comment no longer repeats for returning contributors; merged PRs are now counted per author, returning contributors get a shorter message and the label `contributor:trusted`

---

## [1.4.2] - 2026-05-29

### Added
- ci): show computed version in release workflow run title
- kb-growth): add Pattern & Quality Scan script and update workflow
- pr-review): upgrade to gpt-4o with enhanced review prompt
-  improve PR review quality based on production data
-  add AI-powered PR review automation via oct-support (#278
### Fixed
- ci): update trivy-action from deleted 0.28.0 to v0.36.0
-  propagate OCT_PORT to all device-facing URLs (#268) (#277
-  detect device config status via /info margeURL at startup (#267) (#281
- pr-review): filter legacy 'AI Review' job name from CI status checks
-  prevent issue-handler from hijacking PR comments and fix comment-trigger auth
-  PR review waits for CI completion before reviewing/approving
-  resolve actual LAN IP for wizard server-info (#200) (#276
-  validate diff line numbers for inline review comments
-  use base.ref instead of base.sha for PR review checkout
- i18n): translate missing wizard and restore keys for all locales (#265
- issue-handler): handle 410 Gone for deleted issues (#264
- issue-handler): handle 410 Gone for deleted issues
- i18n): shorten USB volume label to SOUNDTOUCH for FAT32 compatibility (#253
### Changed
-  rename AI Review job to PR Review
## [1.2.8] - 2026-05-16

### Added
- restore-wizard): implement full restore wizard (005
-  add post-release workflow for updating CHANGELOG and creating announcement discussions
### Fixed
- setup): prevent false-positive proxy detection in wizard (#184
-  optimize Dockerfile with caching for apt and pip installations
## [1.1.1] - 2026-04-12

### Fixed
- **Config file path detection (Issue #78)** — Auto-detect config at `/opt/Bose/etc/SoundTouchSdkPrivateCfg.xml` or `/mnt/nv/OverrideSdkPrivateCfg.xml`; redirect writes to writable `/mnt/nv/` when original is on read-only filesystem
- **Vite 8 rolldown compatibility** — Fix `manualChunks` config (function instead of object)

---

## [1.1.0] - 2026-03-21

### Added
- **Multi-Room Zone Management** — Create, manage and dissolve speaker zones directly from the UI
- **Setup Status Badge** — Gear icon on device cards shows live setup state (unknown/configured/outdated/failed/offline), persisted in DB
- **Health-Check Background Task** — Periodic SSH verification to detect outdated or offline devices
- **Dual-Strategy Setup Wizard** — Wizard auto-detects whether an HTTPS reverse proxy is available on port 443 and adapts the configuration strategy (hosts-only vs. BMX + hosts)
- **Wizard Completion Endpoint** — `POST /api/setup/wizard/complete` persists `setup_status = configured` in DB when wizard finishes

### Changed
- **Volume Slider** — Replaced with DOM-direct RAF slider (A3) to eliminate drag lag; `onVolumeChange` fires only on pointer-up
- **Preset UX** — Overhauled with play button, overwrite confirmation dialog, and station logos
- **Setup Wizard** — Removed guided/manual mode selector; wizard starts directly in guided mode renamed to "Geführte Installation"
- **UX Polish** — Improved volume slider, delete button, cloud badge, info box
- Multi-room zone card layout improved; master device correctly shown in zone member list

### Fixed
- BUG-03: `/etc/hosts` entries now always use numeric IP (resolved via `socket.gethostbyname`); hostname like `hera` is no longer written to hosts file
- Zone master injection re-applied; master device perspective preferred in `get_all_zones`
- Device card drag disabled to prevent accidental swipe-navigation
- Zone card blue border removed
- Slider drag lag eliminated by removing inline styles during drag

---

## [1.0.0] - 2026-03-09

### Added
- **Setup Wizard** — Manual device configuration via SSH and USB stick
- **Raspberry Pi SD card images** — Pre-built images for Pi 3/4/5 (arm64 + armhf)
- **Multi-arch Docker images** — amd64, arm64, arm/v7
- **Upgrade guide** (UPGRADING.md) — Version-to-version migration documentation
- **Documentation** — Bilingual Wiki pages (DE/EN), API docs, Troubleshooting guide
- Docker Compose deployment template
- This changelog

### Changed
- Docker image now supports `stable` tag for production use
- Pinned all dependencies to exact versions

### Fixed
- CORS configuration now uses explicit default origins instead of wildcard
- SQLite index name collision between devices and presets tables
- XML namespace handling in SSDP discovery
- Database filename typo in config (ct.db → oct.db)
- Pi-gen build compatibility for both arm64 and armhf architectures

### Security
- Container vulnerability scanning enabled
- Automated dependency security updates

---

## [0.2.0] - 2026-02-01

### Added
- SSDP device discovery for automatic SoundTouch detection
- Preset management supporting slots 1-6
- RadioBrowser.info integration for internet radio search
- Manual device IP configuration for networks without multicast
- Device swiper navigation for browsing multiple devices
- Mock mode for local development without physical devices
- Health check endpoint for container monitoring
- Comprehensive test suite (348 backend + 260 frontend + 36 E2E tests)

### Changed
- Migrated from monolith to Clean Architecture
- React UI rewritten with modern hooks and TypeScript
- Switched from Flask to FastAPI for backend
- Replaced synchronous HTTP with async httpx
- Containerized deployment with Docker/Podman support

### Fixed
- Device synchronization race conditions
- Preset loading reliability
- WebSocket connection handling

---

## [0.1.0] - 2026-01-15

### Added
- Initial release
- Basic device listing via manual configuration
- Basic web interface for device control
- Docker deployment support

### Known Issues
- No automatic device discovery (manual IP configuration required)
- Limited error handling in device communication
- No preset management

---

## Version History Summary

| Version | Date | Description |
|---------|------|-------------|
| 1.0.0 | 2026-03-09 | Setup Wizard (manual), Multi-arch Docker, RasPi images |
| 0.2.0 | 2026-02-01 | Major release: SSDP discovery, presets, radio search |
| 0.1.0 | 2026-01-15 | Initial release: basic device control |

---

## Upgrade Notes

### Upgrading from 0.1.x to 0.2.x

**Database Migration:**
- Database schema changed (added presets table)
- Backup existing database: `cp /data/oct.db /data/oct.db.backup`
- Restart container - schema migrations run automatically

**Configuration Changes:**
- `config.yaml` format updated (see config.example.yaml)
- `CT_*` environment variables renamed to `OCT_*`
- CORS defaults changed from `["*"]` to explicit localhost origins

**API Breaking Changes:**
- `/api/devices/list` renamed to `/api/devices`
- Device ID field changed from `id` to `device_id`

---

## Release Process

Releases are fully automated via GitHub Actions:

1. Go to **Actions → Release → Run workflow**
2. Enter version number (e.g., `1.1.0`)
3. The workflow automatically:
   - Bumps version in all package files
   - Updates this CHANGELOG
   - Creates Git tag and GitHub Release
   - Builds and pushes Docker images (amd64, arm64, arm/v7)
   - Builds Raspberry Pi SD card images
   - Attaches all artifacts to the release

See [UPGRADING.md](UPGRADING.md) for version-specific migration guides.

---

**Maintained by:** OpenCloudTouch Contributors  
**License:** Apache License 2.0  
**Repository:** https://github.com/opencloudtouch/opencloudtouch
