# OCT Redesign — progress (branch `oct-redesign`)

Handover log for the greenfield redesign. Keep current after every task. Plan: `REDESIGN_PLAN.md`.
Separate from the DLNA/shuffle-repeat `progress.txt` (different workstream).

## 2026-12-02

- Read-only reconnaissance complete: mission spec, AGENTS/CLAUDE rules, workflow (DoR/DoD),
  architecture, threat model, 35-gap research (A=5), existing plan artifacts (all DLNA, no
  redesign plan existed). Class-A code sites verified present at HEAD 35e97dd0.
- Direction fixed by maintainer: Python/FastAPI + React/TS kept; five-module architecture as a
  parity-driven fresh start; lean and responsibility-structured; SSE kept. Recorded in
  `REDESIGN_PLAN.md` (Milestone 1, tasks 1-5 approved on `oct-redesign`).
- [x] Task 1 done: cccd0e6b (plan, progress, ADR-010, ADR-011). Hooks green.
- [x] Task 2 done: `opencloudtouch.oct_core.identity.DeviceIdentity` (frozen, validated 12-hex
  deviceID; `parse` accepts raw or canonical paired MAC notation only; `from_udn` requires the
  firmware prefix `uuid:BO5EBO5E-F00D-F00D-FEED-`; sources reconcile by value) + AST guard that
  `oct_core` imports no web framework.
  Verification: `pytest tests/unit/oct_core` 19 passed, coverage 100 %; ruff E/F/W clean;
  bandit clean. mypy NOT run: Windows application-control policy blocks mypy's compiled DLL
  (same policy issue as black in the DLNA log); signatures fully typed, CI runs mypy.
  Refinement within scope: old `devices/discovery/ssdp.py` left untouched (frozen reference,
  ADR-010); DeviceIdentity and the bounded HTTP transport are wired into the new discovery path
  in task 3, where they are first used (no stub transport now).
- Order decision (within grant): class-A safety (task 4) before the vertical slice (task 3), per
  mission "do not postpone class-A safety corrections". Task 4 runs as one commit per gap.
- [x] Task 4 / GAP-01 (override config boot loop), software side:
  `setup/config_service.py` `validate_override_config` (defusedxml; root tag; four URLs
  non-empty http(s) with host; three stock keys present) runs before every write and on
  read-back; `_write_config` writes `<override>.oct-new` on /mnt/nv, `sync`, same-filesystem
  `mv`, `sync` (old tmpfs -> UBIFS `mv` was copy + unlink). A missing URL tag no longer leads to a
  write. `restore_config` reads + validates the backup and goes through the same writer (old
  `cp` truncated the override in place). `CONFIG_CANDIDATES` = override only; the never-read
  `/mnt/nv/SoundTouchSdkPrivateCfg.xml` sync was removed. Step 8 `config_files_identical` kept
  as a constant pass for the frontend contract (dead md5 branch removed).
  Verification: `pytest tests/unit/setup` 672 passed; `config_service` coverage 99 %; ruff E/F/W
  clean; bandit clean; mypy not runnable (policy, see task 2).
  Open: hardware verification (GAP-01 hardware test in OCT_GAPS) is a separate named gate. A
  failed write can leave `<override>.oct-new` behind: harmless, not in the firmware chain, next
  write replaces it. `restore_service` backup restore extracts the config tar in place: evaluate
  with GAP-04. Follow-up for the Diagnostics redesign: drop the meaningless identical-config check
  together with its frontend/i18n keys.
- [x] Task 4 / GAP-02 (Sources.xml secrets), software side:
  `persistence_service.force_write_sources_xml` replaced by `ensure_sources_xml`: an existing
  `Sources.xml` is never touched (no cp/mv/write); only a factory-new speaker (file missing) gets
  the default file. Backup logic dropped: nothing is replaced, so nothing can be lost.
  `_write_file_atomic` now writes `<path>.oct-new` + sync + same-filesystem mv (same root cause as
  GAP-01; also makes `account_pairing_service`'s SystemConfigurationDB write atomic). Wizard label
  `finalizeSources` changed from "written" to "present" in all 10 locales (the old text would be
  false for a kept file). API contract unchanged (`sources_written` = file in place,
  `sources_backup_path` now always empty).
  Verification: `pytest tests/unit/setup` 672 passed; vitest Step8Verification + i18n 84 passed;
  ruff E/F/W clean; bandit clean.
  Open: hardware verification (Sources.xml md5/tag compare before/after finalize) is a separate
  named gate. `ensure_persistence_files` has no callers (dead) and embeds GAP-03 values: handle in
  GAP-03. Later greenfield onboarding slice can drop `sources_backup_path`.
- BLOCKED: Task 4 / GAP-03 (account written over SSH + raw `reboot`). Not changed, on purpose.
  Reason: the supported path `POST :8090/setMargeAccount` (p2-05b, verified live; OCT already
  serves AddDevice 201 + `Credentials`) only works once the running BoseApp uses OCT's
  `margeServerUrl`, which it loads at startup. The wizard's finalize runs BEFORE the reboot that
  activates the override, so AddDevice would go to the old Marge URL (via /etc/hosts to OCT's
  IP on 443/80, GAP-06) and fail. The correct fix reorders the wizard (finalize -> firmware
  reboot -> setMargeAccount -> verify), touches the frontend flow and replaces the SSH path that
  is hardware-proven (T45/T48/T50). Even "only `sys reboot` instead of `reboot`" may let BoseApp
  flush its in-memory state over the SSH-written file. Needs: (a) maintainer agreement on the
  reordered onboarding flow, (b) a named hardware gate on the Testgerät. Proposed home: the
  greenfield onboarding slice. Meanwhile the SystemConfigurationDB write is at least atomic
  (GAP-02 commit).
- [x] Task 4 / GAP-04 (non-atomic rootfs/persistence writes), software side: every live-target
  write now goes through one writer: `persistence_service._write_file_atomic` (temp next to the
  target, sync, same-filesystem mv, sync) or `_atomic_copy_cmd` (cp to temp, sync, mv, sync).
  Covered: `hosts_service._write_hosts` (+ new guard `require_localhost_entry`, evidence: stock
  line `127.0.0.1<TAB>localhost.localdomain<TAB><TAB>localhost` in device captures),
  `hosts_service.restore_hosts` (was cp in place; now read + guard + atomic),
  `ntp_service._write_ntp_servers`, `restore_service` hosts/NTP/Presets template (were `>`/cp in
  place), and a missed GAP-01 instance: `config_service._ensure_override_config` created the
  override with a plain cp (half file -> boot loop); `config_service._write_config` now uses the
  shared writer too.
  Verification: `pytest tests/unit/setup` 679 passed; full `pytest tests/unit` 3176 passed;
  ruff E/F/W clean; bandit clean.
  Deliberately deferred: "fail loudly when remount,ro fails". The central
  `ssh_client.write_access` already restores the mount state; raising in its `finally` would turn
  every successful write step into a failure wherever `remount,ro` fails on hardware (e.g. EBUSY),
  which is unobserved. Needs one hardware observation (`mount | grep ' / '` after a wizard step)
  before tightening. Hardware tests from OCT_GAPS GAP-04 remain a separate gate. The config tar
  extract in `restore_service._extract_config_from_backup` still extracts in place (tar), noted
  for the greenfield Recovery area.
- [x] Task 4 / GAP-07 (firmware update index), software side: `swupdate/routes.firmware_index`
  rewrites every `HTTPHOST` (27 `https://downloads.bose.com`, 6 bare `downloads.bose.com`) to the
  address the speaker used to reach OCT (`http://<netloc>` resp. bare `<netloc>`, escaped), so any
  image download lands on OCT's blocking routes (404): independent of the firmware's version
  comparison, no firmware byte can reach a speaker. All 33 releases kept (nothing invented or
  dropped). Defense in depth: `/ced/` and `/updates/` added to `static_files._API_PREFIXES` and
  leading slashes collapsed, so `//ced/...` (possible host+path join) never gets the SPA's 200
  HTML (GAP-13 sub-item). Remaining bose.com links in the index are the controller app's store
  pages and release notes (no firmware); left as in the original document.
  Verification: swupdate + static_files tests green; full `pytest tests/unit` 3184 passed;
  `test_api_contract` 27 passed (OCT_PORT unset); ruff E/F/W clean; bandit clean.
  Open: hardware gate from OCT_GAPS (read-only `GET :8090/swUpdateCheck` with logread + OCT log:
  one index request, "no update" or a refused download, no connection to a Bose host). Not done:
  explicit Marge update-location answer (`/streaming/software/update/account/<id>`): firmware
  falls back to the default `swUpdateUrl` (= OCT) either way, so it is no safety item; belongs to
  GAP-10 (missing Marge endpoints, class B).
- Task 4 status: GAP-01, 02, 04, 07 done (software); GAP-03 BLOCKED (decision + hardware gate).
  Task 4 checkbox stays open until GAP-03 is resolved.
- [x] Task 5 / GAP-16 + GAP-17 (recents), software side: `recents/repository.py`
  `MAX_RECENTS_PER_DEVICE` 20 -> 50 (firmware CRecentsTO limit); upsert key now firmware equality
  source + item_type + location + source_account; a legacy row without type (pre-migration 701)
  still matches and gets the type (no duplicate), exact type match preferred.
  Verification: recents + marge 191 passed, repository coverage 100 %; full `pytest tests/unit`
  green.
  Open: hardware gate (fill > 20 recents, reboot, compare `GET :8090/recents` count).
- FINDING (pre-existing, not in scope, not fixed): `tests/regression/test_bugfixes.py::
  TestNoDeviceCountLimit` (3 tests) time out on this LAN: the sync reaches the non-mock branch of
  `sync_service._fetch_device_capabilities` -> `capabilities.get_capabilities_for_ip` and sends
  real HTTP to 192.168.1.10x. None of the involved files changed on this branch (verified with
  `git diff 35e97dd0..HEAD`). Non-deterministic test (violates "no real network in tests");
  needs a mock of the capabilities fetch. Reported for maintainer decision.
- [x] Task 5 / GAP-19 (presets replaced from a stale /full), software side:
  Evidence check first: the "PUT rejected with 400 on empty location" path is unreachable for
  real speakers, since `ContentItem_IsPresetable` requires a non-empty location (AUX refused
  with 1048, verified in pkg-06), so that route was left as is (`<preset/>` stays 400). The
  503-safe path for unresolved callers already exists (verified live 2026-12-01), unchanged.
  The real loss mechanism: OCT already imports `presetsUpdated` events while connected, but
  after being disconnected it never re-read the speaker, so a change made meanwhile was lost
  at the next boot. New `PresetService.on_connection_state`: on every transition to CONNECTED,
  `sync_presets_from_device` (speaker wins, OCT metadata kept for same items, unreadable
  speaker keeps OCT rows, list published to browsers). `main._ws_state_hook` composes it with
  the speaker migrations (presets reconcile also when a migration fails).
  Verification: presets + main + migrations 294 passed; full `pytest tests/unit` 3195 passed;
  `test_api_contract` 27 passed; ruff E/F/W clean; bandit clean.
  Residual risk (documented, hardware-gated): if the speaker boots and requests /full before
  OCT has (re)connected and reconciled (e.g. both power up together), the old list is still
  served. Closing that needs a freshness decision at /full time (read the speaker's presets or
  answer 503), which depends on unverified boot timing (is :8090 answering during the boot
  sync?). Hardware test from OCT_GAPS GAP-19 (PUT answered 503 for 60 s, then reboot) remains
  a separate gate. The reconcile runs inline in the connection-state callback like the
  migrations (delays the WS listen loop by one /presets read).
- Task 5 done (software). Next: task 3 (first vertical slice: discover -> identify -> honest
  capabilities -> reactive SSE).
- Task 3 approach (implementation detail within the grant, ADR-010 points 4/5): no parallel
  discovery/SSE stack (that would be two sources of truth); the existing modules adopt the new
  OCT Core primitives slice by slice (strangler migration) until the old parts are empty.
- [x] Task 3a (identity in discovery, GAP-24): `devices/discovery/ssdp.py` derives the identity
  with `oct_core.DeviceIdentity.parse(serialNumber)`; result key/field renamed `mac` ->
  `device_id`; a serial that is no deviceID means "not a SoundTouch" (skipped). Evidence check:
  the harmful GAP-24 case (deviceID fed to ARP/WoL) does not exist in the code (no ARP/WoL; DB
  `mac_address` comes from /info), so this closes naming + validation only. `DiscoveredDevice`
  does not carry the id (YAGNI: sync reconciles identity via /info deviceID).
  Verification: devices + oct_core + dlna 1223 passed; ruff E/F/W clean.
- [x] Task 3b (honest capabilities, full stack): evidence first. The capability model was
  already evidence-based (/capabilities flags, supportedURLs) and the UI renders no
  bass/tone/HDMI controls, so nothing there looked functional without being so. The real defect:
  `SourceSwitch` showed fixed Presets/Bluetooth/AUX keys on every device, while the live fleet
  captures (`device-capture/fleet-capability-2026-12-01/*/sources.xml`) show the ST300 lists no
  AUX and the Portable no BLUETOOTH. Rule from pkg-05: presence = listed in /sources whatever the
  status (AUX always READY; BLUETOOTH UNAVAILABLE while unpaired but selectable).
  Backend: `DeviceCapabilities.listed_sources` (None = not detected) -> flags `listed_sources`;
  READY-only `sources` unchanged. Frontend: `sourcesFromCapabilities()` + `SourceSwitch`
  `available` prop (unknown shows every key; the playing source always stays; keyboard nav over
  visible keys only), wired in `Devices` via the existing `useDeviceCapabilities` hook.
  Backward compatible: capabilities stored before this change have no `listed_sources` ->
  unknown -> all keys, until the next discovery sync stores them. Mock mode -> unknown (unchanged).
  Verification: backend `pytest tests/unit` 3203 passed; `test_api_contract` 27 passed
  (openapi.yaml unchanged: the endpoint's response schema is untyped `{}`); vitest full suite
  1569 passed; tsc --noEmit clean; eslint clean on touched files; ruff E/F/W clean.
  Follow-up (not in scope): type the capabilities response in OpenAPI (today `schema: {}`), so
  the frontend gets generated types instead of `Record<string, unknown>`.
  Open: hardware check on an ST300 and a Portable (read-only: card shows no AUX resp. no
  Bluetooth key) is a separate gate.
- [x] Task 3c (reactive browser state, SSE): reviewed against the mission's reactive-state
  list. Already correct: subscribe BEFORE the snapshot (no snapshot/event gap; duplicates are
  harmless because events replace state), a full snapshot on every (re)connect = resync,
  15 s keepalive, bounded per-client queue (200), bounded subscriber count, raw device frames
  never proxied (typed SSE events). Defect fixed: on a full client queue `publish()` dropped the
  event silently, so a slow page kept a stale view without knowing. Now the overflowed client
  is unsubscribed and gets a None end-of-stream marker; `_stream_events` ends the response, and
  the frontend (`useDeviceEvents`: native EventSource retry, explicit reconnect when CLOSED)
  reconnects and receives a fresh snapshot. Discovery uses a separate bus (unaffected).
  Verification: event routes + memory-leak tests 46 passed (three tests that pinned the silent
  drop now pin the resync); full `pytest tests/unit` 3204 passed; ruff E/F/W clean; bandit
  clean (one pre-existing nosec note in devices/repository.py).
  Low-risk read-back control: satisfied by the existing volume path (state keeps `target` and
  the speaker-reported `actual` separately and the SSE `volume` event carries both), so no new
  control was added.
  Not done in Milestone 1 (bounded, follow-ups for Milestone 2): SSE event ids / schema version
  field and event timestamps; connection (offline/stale) state in the snapshot (today only live
  `connection` events); OpenAPI description of the SSE payloads for generated frontend types.
- Task 3 status: 3a, 3b, 3c done. Milestone 1 software scope complete except GAP-03 (blocked).

## Milestone 1 boundary (2026-12-02)

- Fresh consolidated verification after the last commit: backend `pytest tests/unit` 3204
  passed; `test_api_contract` 27 passed (OCT_PORT unset); vitest 1569/1569 passed;
  `tsc --noEmit` clean; ruff E/F/W over all of apps/backend clean. bandit over all of
  apps/backend/src: one MEDIUM B608 in `dlna/repository.py:123`, a file not changed on this
  branch (pre-existing). mypy NOT run (Windows application-control policy blocks its DLL).
- Plan status: tasks 1, 2, 3, 5 done; task 4 done for GAP-01/02/04/07, open for GAP-03.
- Needs the maintainer (not covered by the grant):
  1. GAP-03 decision: reorder onboarding (finalize -> firmware reboot -> setMargeAccount ->
     verify) in the greenfield onboarding slice, plus a hardware gate.
  2. Named hardware gates (Testgerät, read-only where possible): GAP-01 override write + reboot,
     GAP-02 Sources.xml before/after finalize, GAP-04 atomic hosts/ntp + `mount` ro check (also
     decides "fail loudly on remount,ro"), GAP-07 swUpdateCheck with logread, GAP-16/17 recents
     count after reboot, GAP-19 PUT outage + reboot and the /full-before-reconnect race,
     ST300/Portable source keys.
  3. Pre-existing findings outside scope: `tests/regression/test_bugfixes.py::
     TestNoDeviceCountLimit` sends real HTTP (times out on this LAN); bandit B608 in
     `dlna/repository.py:123`.
  4. Publication: push/PR are excluded from the grant.
- Proposed Milestone 2 (needs its own approval): versioned SSE envelope (event id, schema
  version, timestamp), connection/offline state in the snapshot, SSE payload schemas and the
  capabilities response typed in OpenAPI, greenfield onboarding with GAP-03, then Diagnostics.
- Nothing written to real devices, no branch switch, no push. Hardware verification of every
  class-A fix remains a separate named gate.

## Tasks 6 and 7 (2026-12-02)

- [x] Task 6 (GAP-03 in the onboarding flow): commit `fix(setup): pair the speaker via
  setMargeAccount and reboot via sys reboot (GAP-03)`. Finalize writes only OCT's DB and
  ensures `Sources.xml`; the SSH writers of `SystemConfigurationDB.xml` are removed. Reboot is
  `sync` + firmware CLI `sys reboot` (wizard, restore and the device reboot route). New step
  `POST /api/setup/wizard/pair-account` calls `setMargeAccount` after the reboot and waits for
  `/info`. Frontend Step 8 pairs before verifying. Backend 3237 passed, vitest 1573 passed,
  tsc/eslint clean. Cypress e2e specs got the pair-account intercept but were not run.
- [x] Task 7 (hardware verification, Testgerät SoundTouch 10, firmware 27.0.6, locally started
  OCT from this branch, own DB). Backup of `/mnt/nv`, `/etc/hosts`, `/etc/ntpservers.txt`
  with checksums taken first. Note: the speaker had been factory reset shortly before the
  first write (uptime 4 min, `acctMode=local`, no account, no presets), so the onboarding
  ran against a fresh speaker. Results:
  - Discovery/identity (GAP-24): probe stores the device under its validated deviceID.
  - Capabilities: `listed_sources` equals the speaker's `/sources` key set.
  - GAP-01: override rewritten atomically, all four URLs point to OCT.
  - GAP-04: hosts block and NTP written atomically; no `.oct-new` left; rootfs back to `ro`;
    verify-redirect resolves the Bose domain to OCT.
  - GAP-02: finalize leaves every persistence file byte-identical (md5 before/after).
  - GAP-03: reboot via `sys reboot` (uptime reset); pair-account -> speaker sends AddDevice
    (201) and `/full`, `/info` reports the account; the firmware itself writes
    `AccountUUID`, `acctMode=global`, `isMultiDeviceAccount=false`. The MAC-derived household
    account equals the speaker's previous account. verify-setup 11/11 passed.
  - GAP-07: firmware index served with `HTTPHOST` pointing to OCT (no update triggered).
  - Control/SSE: volume read-back, preset play, standby; SSE snapshot plus `presets`,
    `now_playing`, `volume`, `metadata_enriched` events; WebSocket reconnects by itself after
    a speaker reboot and reconciles presets.
  - GAP-16/17: the speaker posts its recent to OCT (201).
  - GAP-19: with OCT stopped a preset was stored on the speaker; the speaker replayed its
    preset DELETE/PUT after OCT restarted and OCT's presets matched the speaker.
  - Restore: OCT files restored byte-exact from the backup (md5 match), new
    `ntpservers_backup` removed, rootfs `ro`, reboot; the speaker is back on its previous OCT
    host with its previous account, which served its old presets again; volume 1, standby.
- Findings (not fixed, need a decision):
  1. modify-config diff shows the Bose originals from `.oct-backup` as "old", not the value
     that was actually replaced (a previous OCT host). Display only, no data loss.
  2. verify-setup check `system_config_uuid_match`: `details.passed` is false while the check
     passes.
  3. Preset sync takes the name from the station data, not the speaker's `itemName`; a preset
     renamed on the speaker shows its station name in OCT.
  4. The firmware raises the volume (1 -> 10) on power-on from standby and on boot; the
     "volume 1" test convention needs a volume set after playback starts.
  5. Local Windows runs need `PYTHONIOENCODING=utf-8`, otherwise log lines with non-cp1252
     characters raise logging errors (cosmetic).
- Follow-up runs on the same day:
  - Restore path: `RestoreService._reboot_device` (sync + `sys reboot`) run directly against
    the Testgerät from this branch: step COMPLETED, uptime reset to 0, speaker back on its
    previous OCT host afterwards. (The device reboot route is a different code path,
    `client_adapter.reboot`, and was verified separately above.)
  - Wizard UI: production build of this branch served by `vite preview`, the setup wizard
    clicked through in a browser against the Testgerät. Network order observed: finalize ->
    reboot-device -> pair-account -> verify-setup -> verify-redirect; the UI showed "all
    checks passed". "Do not keep SSH permanent" left no `remote_services` in `/mnt/nv`. The
    USB backup step was skipped (no stick in the speaker; the PC backup above covers it).
    Afterwards the files were restored byte-exact again and the speaker rebooted through the
    restore path; it is back on its previous OCT host, previous account, volume 1, standby.
- Not verified on hardware: SSE resync after a client queue overflow (unit-tested only); the
  USB backup step and the file-restoring part of the restore wizard (not changed in this
  branch apart from the reboot verified above).

## Milestone 2 (2026-12-03)

- Approval recorded in `REDESIGN_PLAN.md` (tasks 8-12). Temporary firewall rule for the
  hardware run: removed by the maintainer, absence verified with `Get-NetFirewallRule`.
- [x] Task 8 (task-7 findings):
  - 8a: the diff of the hardware run was correct after all. The factory reset had removed
    the override, so the step copied the Bose base config and replaced the Bose URLs (log:
    "Override missing"). The real defect was the hard-coded `old_url` placeholder; the step
    now reports the marge URL it actually replaced (commit `fix(setup): report the marge URL
    actually replaced as old_url`).
  - 8b: `_verify_sys_config` expected `isMultiDeviceAccount=true` (the value of the removed
    SSH writer); the firmware writes `false` after `setMargeAccount`. Field renamed to
    `single_device_account`, fixture updated to the firmware-written values.
  - 8c: the speaker's `itemName` wins over the name frozen into the Orion payload; payload
    name stays the fallback for an empty `itemName`.
  - 8d: `docs/TROUBLESHOOTING.md` notes the firmware volume raise and `PYTHONIOENCODING`.
  - Verification: `pytest tests/unit` 3184 passed (scope: tests/unit only; the 3237 noted
    for task 6 used a scope that is not recorded); ruff E/F/W clean on touched files.
- [x] Task 9 (versioned event envelope): every SSE bus event has an `id:` (increasing per
  server process, assigned in `DeviceStateManager.publish` even without subscribers), and
  `schema_version` 1 plus `timestamp` in its data. The snapshot sends a `connection` event
  per device and ends with `event: snapshot` carrying `last_event_id` (read together with
  the subscription) and `device_ids`. Two defects found and fixed on the way:
  - the speaker WebSocket's state changes never reached the state manager, so browsers
    only ever saw an offline mark from a failed REST call; `_ws_state_hook` now publishes
    each change (`set_connection_state`, deduplicated);
  - the frontend compared `connection_state` with `"FAILED"` while the backend sends
    `"failed"`, so a speaker was never shown offline by an event. Now `failed`,
    `reconnecting` and `disconnected` mean offline, and `connected` clears the session
    offline marker (`markDeviceOnline`) and refetches now playing.
  Not done: event coalescing (the existing throttle stays); "stale" is represented by the
  connection states, not by a separate age check in the UI.
- [x] Task 10 (typed contract): SSE payload models (`devices/api/event_models.py`) are
  published as OpenAPI components via the existing `install_error_schemas`;
  `test_event_contract` validates real `_event_to_sse` and snapshot output against them
  (`extra="forbid"`). The capabilities route has a backward-compatible
  `DeviceCapabilitiesResponse` (unknown stored keys kept, missing `listed_sources` is
  null = unknown). OpenAPI regenerated from this clone (import path asserted), types
  regenerated; `subscribe` is typed per event, consumer casts removed; `NowPlayingState`
  now admits the null values the API sends.
- Verification after tasks 8-10: `pytest tests/unit` 3201 passed; `test_api_contract`
  27 passed (it caught a task-8a mock gap, fixed in its own commit); vitest 1575 passed;
  `tsc --noEmit` and eslint (touched files) clean; ruff E/F/W clean.
- [x] Task 11 (diagnostics, read-only): new `diagnostics/` area.
  `GET /api/diagnostics/devices/{id}` builds findings from reads only (speaker `/info`,
  OCT's DB, live WebSocket state): reachability, identity at the stored address,
  firmware, service target (this OCT / another OCT host / Bose cloud), account pairing,
  live connection, recorded sources. Each finding has a stable `code`, status
  (ok/warning/problem/unknown), confidence, evidence, impact and next step; a failed read
  gives `unknown`, never `problem`. `.../export` is redacted (IPs masked, accounts,
  deviceID, query strings and secret-like keys removed) and bounded to 64 KB. The
  diagnostics page has an on-demand "Check device" per card with findings by severity
  (icon + text), effect, next step and the export download; strings in all ten locales.
  Tests: 11 backend (service + routes), 3 frontend component tests; i18n parity and
  orphan-key tests green.
- [x] Task 12 (read-only on the Testgerät, local OCT from this branch; no writes, no
  reboots, volume untouched):
  - Diagnosis: reachable, identity, firmware 27.0.6, account and live connection ok,
    sources recorded; service target = warning "other OCT address" because the speaker
    points at its previous OCT host, not at the local test instance. Correct result.
  - Export: no IP, account or full deviceID in the file (the deviceID was in clear text in
    the first run; fixed in `fix(diagnostics): mask the speaker's deviceID in the shared
    export` and verified again live), 2 KB.
  - Slow-browser resync against the real server process: a client with a 1 KB receive
    buffer stopped reading while 400 read-only preset syncs (GET presets on the speaker)
    produced events. It received ids 4..58 without gaps, then the server ended its stream
    ("SSE subscriber fell behind ... resync"); a reconnect got a snapshot with
    `last_event_id` 406.
  - Afterwards the speaker was unchanged (previous OCT host, account, standby, volume 1,
    5 presets); local OCT stopped.
- Milestone 2 verification: `pytest tests/unit` 3212 passed; `test_api_contract` 27
  passed; vitest 1578 passed (122 files); `tsc --noEmit` clean; eslint on touched files
  clean; ruff E/F/W over `src` clean; bandit over `src`: only the pre-existing B608 in
  `dlna/repository.py:123`. mypy not run (blocked by the Windows application-control
  policy, as before). Cypress not run.
- Milestone 2 boundary reached. Not granted / next: push/PR; Recovery and Firmware areas
  (need their own plans; recovery execution needs named hardware approval); finding 4
  (firmware volume raise) is documented, not changeable by OCT.

## Milestone 3 (2026-12-04/05)

- Approval: tasks 13-15, guide in German, hardware specs may write on the Testgerät only.
- [x] Task 13: `docs/testing/REDESIGN_RETEST_GUIDE.md` (20 test cases T01-T20 with old and new
  behaviour, UI/terminal/E2E steps, expected result, feedback and bug template). `docs/testing/`
  added to the `.gitignore` allowlist (docs/* is ignored by default).
- [ ] Task 14 (specs written, run on the Testgerät; one red):
  - New: Cypress `diagnosis`, `source-keys`, `firmware-index`, `preset-rename`, `recents`;
    Playwright `connection-state`, `preset-reconcile`, `wizard-pairing`; `wizard-household`
    adapted to pairing after the reboot; `apps/backend/scripts/hw_speaker.py` (backup/restore/
    run/restore-reboot, refuses without `OCT_HW_SPEAKER_IP`) and `hw_sse_slow_consumer.py`.
  - Starting state 2026-12-05: someone had reset the Testgerät the day before at 07:55 (no
    override, no account, Bose address, one TuneIn preset "ON Relax"); maintainer confirmed the
    device was free. Fresh backups taken before the writing runs.
  - Green: diagnosis, source-keys, firmware-index, preset-rename, connection-state,
    preset-reconcile, slow-consumer script, wizard-pairing (second run), wizard-household.
  - Found and fixed on the way: (1) the dev server serves `apps/frontend/dist`, while vite builds
    to `.out/dist`, so UI specs saw a March build (rebuilt into `dist` for the runs; not a code
    change); (2) `hw_speaker.py` failed to back up a reset speaker and its restore would have left
    the wizard's override on it (fixed, unit-tested); (3) **verify ran within a second of the
    speaker's `/full`, before BoseApp wrote Sources.xml and SystemConfigurationDB.xml**, so the
    wizard reported a correct setup as failed (fixed: bounded re-read of those two checks; the
    second run passed, but the speaker already had its account then, so the wait path itself was
    not exercised live); (4) source-keys compared against stale stored capabilities (spec now
    syncs first).
  - **Red: recents.** Root cause is a data-loss bug, not the spec: this branch's preset importer
    skips an Orion preset with an empty `streamUrl` (a TuneIn preset another OCT created), so OCT
    kept its stale row for that slot ("The Fray", DLNA). Pairing made the speaker fetch `/full`
    and replace its "ON Relax" with that stale row. Pre-existing importer gap (the live tree has
    uncommitted work on TuneIn Orion presets in another workstream); it defeats the GAP-19 "speaker
    wins" rule for unreadable items. Preset restored on the speaker by hand (storePreset with the
    original ContentItem). Needs a maintainer decision before a fix.
  - End state: files restored byte-exact, speaker rebooted through the restore step: Bose
    address, standby, volume 1, preset 1 "ON Relax". Deviation: the speaker keeps account
    7345043 in its firmware-written SystemConfigurationDB.xml (written by the first wizard run's
    pairing; the restore does not touch firmware files). Test OCT stopped.
- [x] Task 15: Definition of Done section 10 and `CLAUDE.md` require a re-test guide entry and a
  green real-hardware spec for every visible change. `AGENTS.md` got the same rule locally; it is
  ignored by git in this repository, so `CLAUDE.md` carries the shared rule.
- Verification: `pytest tests/unit` 3218 passed; setup 659 passed; hw_speaker tests 3 passed;
  ruff clean; new specs type-checked with tsc (outside the project's tsc scope).
- 2026-12-05, maintainer decisions: fix the preset loss now; leave account 7345043 on the
  Testgerät.
- Preset fix: `fix(presets): keep a TuneIn Orion preset instead of skipping it` (Orion payload
  with tuneinId and no streamUrl is imported with its own location; `/full` hands it back
  unchanged; round-trip unit tests). Verified live: after a fresh pairing and the speaker's
  `/full` from the test OCT, "ON Relax" stayed on slot 1. Residual: other unreadable items still
  keep a stale OCT row (rule L3); no observed case left, documented in the guide.
- recents spec fixed (it read OCT's now-playing `location`, which is DLNA-only; now the
  speaker's own /now_playing) and green. Task 14 complete: all 10 hardware specs green.
- End state: files restored byte-exact from the backup taken before the pairing round, rebooted
  through the restore step: Bose address, account 7345043 (kept by decision), standby, volume 1,
  preset 1 "ON Relax", test slot 2 cleared, test OCT stopped. Full `pytest tests/unit` 3220.
- Milestone 3 boundary reached. The temporary firewall rule is to be deleted by the maintainer.

## Milestone 4: Recovery, first slice (2026-12-05)

- Read-only survey first (RECOVERY.md, OCT_GAPS GAP-40, restore code). Confirmed: the restore
  never rebooted (GAP-40), extracted the override with `tar` in place (GAP-01 risk in the restore
  path) and wrote Presets.xml while BoseApp ran (re-persisted from memory on the firmware
  reboot). Old OCT versions did write `/opt/Bose/etc/SoundTouchSdkPrivateCfg.xml` (history), so
  its restore stays, made safe. Approval: tasks 16-19.
- [x] Task 16 `fix(restore): restore safely and reboot through the firmware afterwards`: config
  members extracted to `/tmp/oct-restore`, validated (`validate_override_config`), written with
  the atomic writer, overrides missing from the backup removed; presets through `removePreset`/
  `storePreset` (persisted format = API format, p2-03g); after successful steps `sync` + `sys
  reboot`, `device_rebooted`; a failed restore is not rebooted. Preset message now counts
  (10 locales), `presets_clean` and the unused template removed.
- [x] Task 17 `feat(restore): confirm a restore by the observed reboot and record each state`:
  every step and the outcome go to the wizard audit log (`restore_operation`); new
  `GET /api/wizard/audit-log` (newest entries of a category, its own query so a long log cannot
  hide the newest run); the restore choice shows the last run. `RestoreVerification` follows the
  live connection state (offline, then connected), then the diagnosis; clean = Bose address
  again (reported only after a reboot, so "Jetzt prüfen" cannot confirm early); backup without an
  observed reboot = outcome unknown; 240 s bound. Mocked Cypress restore flow updated and run
  green (2/2) against a vite preview.
- [x] Task 18 `feat(recovery): explain the USB emergency update ...`: page `/recovery/emergency`
  (links from Diagnostics and the restore choice), all claims from RECOVERY.md; no buttons, no
  requests; 10 locales.
- [x] Task 19: guide entries T21-T23; `tests/hardware-pw/restore-clean.spec.ts` run on the
  Testgerät: green (2.1 min). The spec's own cleanup had a race (it waited for "old margeURL",
  which the speaker still reports for a few seconds after `sys reboot`, so presets and volume were
  set before the reboot and the boot raised the volume to 10); fixed to wait for the speaker to go
  away first, second run green with a clean end state.
- End state: previous OCT-less state (Bose address), account 7345043 kept, standby, volume 1,
  preset 1 "ON Relax", files byte-identical to the backup, test OCT stopped. No firewall rule used.
- Verification: `pytest tests/unit` 3224; `test_api_contract` 27; vitest 1585 (123 files); tsc and
  eslint clean; Cypress restore-wizard 2/2.
- Not done / boundary: the USB emergency update itself is never executed (excluded); the `backup`
  restore path is unit-tested only (it needs a USB backup on the speaker); a speaker set up by an
  old OCT that modified the stock config keeps that change after a *clean* restore (only a backup
  restore brings the stock file back) - documented, unchanged. Milestone 4 boundary reached.

## Milestone 5 (Device Control) - 2026-12-05

- [x] Task 20 `fix(presets): hand non-radio items back to the speaker unchanged (GAP-36)`: the
  importer keeps the speaker's own ContentItem for sources OCT does not model (`native_item`,
  migration v5); the Marge `/full` builder emits it verbatim; recents keep their `type` (not for
  STORED_MUSIC). Unit-tested (`test_native_items.py`); no hardware spec yet (needs the speaker to
  reach the test OCT and a SPOTIFY preset), guide entry T27 describes the manual check.
- [x] Task 21 `fix(devices): keep the user's volume when OCT starts playback from standby (GAP-32)`:
  `wake_volume.standby_volume`/`restore_volume` around preset keys and `PlayService._select`
  (bounded: 12 polls of 0.25 s).
- [x] Task 22 `fix(devices): report a key as accepted, not as pressed successfully (GAP-42)`;
  contract regenerated.
- [x] Task 23 `fix(multiroom): reconcile zones and stereo pairs on the speakers' events (GAP-33/34/35)`.
  Hardware finding (fixed in Task 24): a master that answers but reports an empty `<zone />` was
  treated as "unreachable" and dissolved only after three checks (up to 45 min); the zone sync now
  confirms reachability via `/info` and dissolves at once.
- [x] Task 24: guide entries T24-T27; `tests/hardware/wake-volume.cy.ts` on the Testgerät green
  (first run red: the spec waited for PLAY_STATE, which this account's preset does not reach in
  10 s; it now waits for the wake); `tests/hardware-pw/zone-event.spec.ts` on the Testgerät and
  the Zweitgerät (SoundTouch 10, found by read-only SSDP, name checked via `/info`) green: OCT
  dropped the member 1.2 s after the speaker.
- End state: both speakers standby, volume 1, no zone, no group; Testgerät unchanged otherwise
  (Bose address, preset 1 "ON Relax"); the Zweitgerät's volume was 50 before and is 1 now.
- Not verified on hardware: GAP-34 (stereo pair removed outside OCT; needs two speakers paired
  through OCT/Marge), GAP-35 (speaker moved between zones; needs three speakers), GAP-36 round
  trip with a real SPOTIFY preset. All unit-tested. Milestone 5 boundary reached.

## Milestone 6 (Firmware feasibility, research only) - 2026-12-05

- [x] Tasks 25-27: `FEASIBILITY.md` (since 2026-12-16 in the private research notes, not part of this repository). Evidence inventory
  from the local research corpus (packages 9, 10, 12, 15, RECOVERY, UNVERIFIED_FACTS, OCT_GAPS
  security notes) classified as verified / static / hypothesis / unknown; barriers; a bounded
  future research plan (R1-R4, sacrificial device only, stop conditions); licence limits.
- Correction recorded: the research calls "a modified Update.stu is accepted" definitive; it is
  static only (never flashed) and is classified as a hypothesis here.
- Conclusion: feasibility not established; no production firmware function authorised. No device
  access, no firmware files added.
- Task 28 (GAP-34/GAP-36 hardware follow-ups) open: GAP-34 needs a Marge account on the second
  speaker (OCT's stereo preflight requires one; it has none), GAP-36 needs a SPOTIFY preset placed
  by the maintainer. Both are maintainer decisions.
- Task 28, GAP-36 (2026-12-05): `wizard-pairing.spec.ts` gained an optional
  `CYPRESS_HW_NATIVE_SLOT` check. On the Testgerät a SPOTIFY-shaped preset was stored in the empty
  slot 2 through `storePreset` (the firmware accepted it; no real Spotify account item), then the
  spec ran: the speaker fetched `/streaming/account/<id>/full` from the test OCT (200) and slot 2
  was byte-identical afterwards; green in 3.8 min (a first run failed on the spec's own margeURL
  check because it was called with `localhost` instead of the LAN address). Clean-up: restore to
  the Bose address with reboot, slot 2 removed, volume 1, standby, test OCT stopped. Playability
  of a real Spotify preset is not covered.
- Task 28, GAP-34 still open: the Windows firewall blocks inbound by default and the temporary rule
  only admits the Testgerät; the second speaker needs it for the wizard and for the Marge group
  request a stereo pair makes (research package 8). The maintainer is away; changing the rule needs
  local admin rights. Waits for the maintainer.
- Task 28, GAP-34 prepared (not run): `tests/hardware-pw/stereo-pair-event.spec.ts` (pair through
  OCT, `/removeGroup` on the master, expect OCT to drop the pair within 30 s, then restore both
  speakers from their backups with reboot) and `CYPRESS_HW_STAY_PAIRED=1` in
  `wizard-pairing.spec.ts` (a green run leaves the speaker set up; a failed run is still restored).
  Read-only check: the second speaker offers SSH (22) and the CLI (17000), so only the firewall
  rule is missing. Lint, tsc and a skip run are clean; the hardware run waits for the maintainer.
- Task 28, GAP-34 done (2026-12-06): the maintainer widened the firewall rule to both speakers.
  `wizard-pairing.spec.ts` with `CYPRESS_HW_STAY_PAIRED=1` first failed on the Testgerät: its
  Sources.xml hash changed after pairing. The speaker had been set up with another OCT account
  before, and the firmware rewrote Sources.xml for the new account; OCT's finalize logged "left to
  the speaker". The spec now compares the hash right after finalize (the GAP-02 point), before
  reboot and pairing. Both pairing runs then green; `stereo-pair-event.spec.ts` green (1.6 min):
  OCT dropped the pair 0.095 s after `/removeGroup` on the master. Both speakers restored from
  their backups (previous margeURL, volume 1, standby, no group); test OCT stopped. The temporary
  firewall rule can be removed. GAP-35 stays not testable (three speakers).

## Milestone 7 (Marge compatibility), 2026-12-06

Approval: tasks 29-33 with one real-hardware baseline before each change (Testgerät used; the
Zweitgerät was not needed). Test OCT on this branch, Testgerät paired through the wizard
(`CYPRESS_HW_STAY_PAIRED=1`, backup `.out/hw-m7-79`), restored byte-exact at the end.

- Baselines (before any code change, Testgerät, firmware 27.0.6):
  - GAP-13: OCT started without the frontend `dist`: `GET /` answered 404, and the speaker went
    on at once with `/streaming/sourceproviders` and `/full` (200). The static claim "a 404 ping
    blocks the sync for ever" is **contradicted** on this firmware; no dedicated `/` route was
    added (it would fix nothing). Remaining part: firmware OAuth/proxy paths fell through to the
    SPA's 200 HTML.
  - GAP-10: `GET :8090/pushCustomerSupportInfoToMarge` made the speaker POST
    `/streaming/support/customersupport`; OCT answered 404 and the speaker logged
    "SendCustomerSupportMessageCB Failed with status = 404". No boot request to
    `.../devices` or `.../device/<id>/presets` (also none after the change, see below).
  - GAP-09: with the account of the speaker's row changed in the test DB, `/full` got 503 after
    15 s and then every 60 s; OCT logged it, the diagnosis showed nothing.
- Task 29 (GAP-13): `/oauth/` and `/margeproxyefe/` are API prefixes (JSON 404, never HTML).
- Task 30 (GAP-10 reads): **narrowed** after the baseline. The read paths `.../devices` and
  `.../device/<id>/presets` have no known trigger and were never seen; inventing their XML shape
  would hide a missing implementation behind a 200. They now get the explicit 404 with a WARNING
  of task 31, so a real call becomes visible.
- Task 31 (GAP-10 writes): `POST /streaming/support/customersupport` answers 200 and discards the
  body (size logged only: it holds MAC addresses and network details); `DELETE
  .../device/<id>/recent/<id>` removes the recent in OCT too (else `/full` brings it back; path
  static, trigger unverified); RemoveDevice (`DELETE .../device/<id>`, path a hypothesis) is
  acknowledged and logged, OCT data kept; every other `/streaming/...` call answers 404 with a
  WARNING (method, path, body size).
- Task 32 (GAP-09): `MargeService` keeps a bounded in-memory record (256 addresses) of `/full`
  callers it could not match, cleared when the address is matched again; the diagnosis adds the
  finding `marge_sync.unmatched` (problem, verified) with account, request count and time;
  strings in 10 locales.
- Verification: new tests failed first (16), then green; `pytest tests/unit` 3266 passed;
  `test_api_contract` 27 passed; ruff on the changed files shows only findings that exist on HEAD
  as well; bandit: no issue in the changed modules; vitest i18n + diagnosis 77 passed.
- Hardware after the change (Testgerät): support upload "SendCustomerSupportMessageCB Success
  with status = 200", OCT logged "828 bytes discarded"; unmatched speaker: three 503 answers and
  the diagnosis showed `marge_sync` problem with `requests: 3`; after restoring the row and a
  speaker reboot `/full` 200 and no finding (the clear-on-match path itself is covered by the
  unit test only: the OCT restart in between also emptied the in-memory record); boot produced no
  "Unserved firmware call" warning. `tests/hardware-pw/marge-compat.spec.ts` green (8.9 s).
- Test incident (procedure, not product): the test DB was copied back without its `-wal`/`-shm`
  files, a stale WAL file then corrupted it ("database disk image is malformed", `/full` 500 for
  a few minutes). Recovered from the consistent backup (`integrity_check ok`) with WAL files
  removed; the speaker's own data was never at risk (restored byte-exact from `/mnt/nv`). The
  re-test guide T29 now says to save and restore the database with its WAL files.
- End state: Testgerät restored from `.out/hw-m7-79` (Presets.xml and Sources.xml md5 equal to
  before pairing), previous OCT host, volume 1, standby; test OCT stopped.
- Open: GAP-10 music-account settings and the auth-server call stay unserved (404 + WARNING,
  shapes unknown); GAP-11 (unused `/v1/systems` routes) and GAP-12 (`streaming_token`) unchanged.

## Milestone 8 (cloud answers from firmware evidence), 2026-12-07

Method per task: firmware evidence (BoseApp 27.0.6 decompiled with Ghidra through REA, rootfs
strings, earlier boot logs), hardware baseline on the Testgerät before the change, change with
failing tests first, hardware re-check. Testgerät paired through the wizard (backup
`.out/hw-m8-79`), restored at the end.

Firmware evidence and outcome per gap:
- **GAP-12 + GAP-10 auth-server (task 38):** `GET /streaming/device/<id>/streaming_token` is
  `MargeClient::AuthServerInfoRequest` (string xref 0x531b75 -> 0x2c17a4), sent by STSCertified
  for SPOTIFY. Its callback `MargeClient::AuthServerInfoRequestCB` (0x2c561c) reads only the
  status 200 and an optional `Authorization` response header (stored as the OAuth server token);
  the body is never read. The OAuth URL is derived locally (an IP host gives the unusable
  `http://192oauth.168...`). Baseline: token "" and "Spotify refresh token was an empty string";
  OCT's invented JSON had no effect. Now: 200 with an empty body; re-check:
  `HandleAuthServerInfoRequestSuccessCB` with token "" as before. This also resolves GAP-10's
  "auth-server info call (path unresolved)".
- **GAP-11 + GAP-05 (tasks 39, 40):** no rootfs binary contains `v1/systems` or
  `stats/usage` (the blacklist path exists, see the correction of 2026-12-14 below); 15 OCT access logs with all reboots of 2026-12-06/07 show
  no speaker request to `/v1/systems/*`, `/v1/blacklist`, `/streaming/stats/usage` or
  `POST /setMargeAccount` (the only `/v1/systems` hit came from OCT's own recents spec). The
  firmware's blacklist fetch fails before any connection (`GET Blacklist Failed, rsp=0` at every
  boot) and keeps its NVRAM filter. Removed: those routes, the dead builders
  `build_devices_xml`/`build_full_account_xml` and their tests; `recents.cy.ts` and the e2e
  emulator spec use the real Marge paths; OpenAPI regenerated. Re-check: all 9 distinct boot
  requests answered 200, no "Unserved firmware call".
- **GAP-08 (task 41):** `MargeAccount_ApplyFullAccount` takes the speaker **name** from its own
  `/full` entry (p2-05b). Adding OCT's stored name would let a stale OCT name rename the speaker
  at boot, so the entry stayed without `<name>` (changed on 2026-12-14, see below);
  `macaddress` is not in the `/full` device schema. A test pins the decision. The extra account
  elements stay (tolerated live; removing them gains nothing).
- **GAP-15 (task 42):** contradicted on hardware. With the rewrite disabled, HTTPS streams played
  over TLS (radioparadise and the DLF CDN: `ESTABLISHED :443`, about 230-330 KB per 10 s,
  PLAY_STATE, volume 1). `convert_https_to_http` removed from the Orion, RadioBrowser and TuneIn
  paths (module deleted). **GAP-14** stays open: the firmware log reads `askAgainAfter` as
  seconds ("setting polling time to askAgainAfter seconds: 60000"); without a reference Bose
  value and with STSCertified only available as strings, a new value would be a guess.
- **GAP-37 (task 43):** the firmware schemas define `errorNotification`
  (`deviceID` + `<error value name severity>`), `<updates><err>` and `criticalErrorUpdate`
  (`<criticalError type desc>`); the parser now maps the first two to SOURCE_ERROR and logs a
  critical error with its type. Baseline and re-check: an unreachable stream gives
  `INVALID_SOURCE` and no error element (as on 2026-12-05); the real elements could not be
  provoked.
- **GAP-38 (task 43):** **contradicted.** `POST :8090/notification` with
  `<updates deviceID=..><sourcesUpdated/></updates>` made the paired Testgerät fetch `/full`
  within 6 s (also seen in the DLNA experiments T21/D-2, 2026-11-26). The 2026-12-05 "no-op" was
  measured on an unbound unit. `notify_sources_updated` stays.
- Incident: one direct `/select` from standby raised the volume to 10 (GAP-32 firmware wake);
  the stream was unreachable, so nothing played; reset to 1 at once. Later runs wake the speaker
  on an unreachable stream first, then set volume 1.
- Verification: new tests failed first; `pytest tests/unit` 3249 passed; `test_api_contract` 27
  passed; ruff F/E9 clean on the changed modules; `marge-compat.spec.ts` (3 tests) green.
- End state: Testgerät restored from `.out/hw-m8-79`, previous OCT host, volume 1, standby.

## Milestone 9 (discovery reliability), 2026-12-07

Evidence: pkg-02 (speakers answer an M-SEARCH from any port; one reply per speaker for
`MediaRenderer:1`; NOTIFY ssdp:alive x7 every 30 s, max-age 1800, no byebye; unicast probes work).
Host: Windows dev PC with three IPv4 interfaces (LAN 192.168.178.x, WSL, Hyper-V).

- Baselines (before the change): the existing M-SEARCH found **0** speakers; a passive listener
  received **0** NOTIFY packets in 70 s (firewall, as in pkg-02 O1); a unicast M-SEARCH to each
  speaker was answered (reply to an outbound request passes the firewall). With the second
  speaker removed from the manual IP list, `POST /api/devices/sync` found 1 device and left the
  known second speaker unrefreshed.
- Task 45 (GAP-27): the sync re-probes every speaker in the database at its stored address.
  Re-check: sync found 2 with SSDP finding 0; the second speaker's `last_seen` was refreshed.
- Task 46 (GAP-23/26/39): M-SEARCH from an ephemeral port, no group membership, `ST:
  MediaRenderer:1`, sent at 0/0.5/1 s, `IP_MULTICAST_IF` from `OCT_DISCOVERY_INTERFACE` or, when
  unset, the default-route address. Hardware: with the maintainer's temporary inbound UDP rule
  the unpinned search still found 0; pinned to the LAN address it found both test speakers (and
  the other 14 household speakers answered the multicast search; no description or other request
  was sent to them). The gap note "default-route detection is not the cure" is contradicted on
  this host: Windows' multicast default was a virtual NIC, the default route was right.
- Task 47 (GAP-25): `SsdpNotifyListener` (UDP 1900, `SO_REUSEADDR`, group joined on the LAN
  interface) probes a speaker through the normal `/info` sync only when it is unknown or its
  address changed; failures are retried on the next announcement; at most 256 tracked; a taken
  port logs a warning and discovery goes on (`OCT_DISCOVERY_LISTEN`, default on; off in mock
  mode). Hardware: after the second speaker had been removed from the test DB, the listener
  brought it back 21 s after OCT start without any search.
- **Scope incident, stopped at once:** the listener would probe every announcing speaker (16 in
  this household). The test OCT was stopped about 26 s after start; its DB and log show contact
  with the two approved speakers only. The LAN-wide spec tests are therefore opt-in
  (`CYPRESS_HW_MULTICAST=1`, only on a network with approved speakers alone).
- Verification: tests failed first; `pytest tests/unit` 3261 passed; integration 118 passed;
  ruff F/E9 clean; `discovery.spec.ts` test 1 green.
- Open: the temporary inbound UDP rule "OCT-redesign-hwtest-ssdp (temporary)" can be removed;
  mDNS (GAP-22) not done (new dependency).

## Milestone 10 (Diagnostics from pkg-16), 2026-12-07

Cut shown to the maintainer before work (plan, Milestone 10). All device access read-only.

- Baseline (Testgerät, before the change): the diagnosis had 7 findings, nothing about the network
  link, service availability or device-reported errors; code inspection: an empty `margeURL`
  fell through to `marge.other_host` (warning) instead of the GAP-01 reboot-loop signature.
- Task 49: `marge.missing` (problem) for an empty or host-less `margeURL`. Not reproduced on a
  speaker on purpose: an empty override address is the reboot-loop trigger; unit-tested only.
- Task 50: `network` finding from `/networkInfo`: the connected interface's state and `signal`
  (firmware enum `INVALID/POOR/MARGINAL/GOOD/EXCELLENT`, `SoundTouchInterface__NetworkService`);
  POOR/MARGINAL is a warning; SSID, MAC and IP are not taken over.
- Task 51: `services` finding from `/serviceAvailability`; a warning only when
  `LOCAL_INTERNET_RADIO` (OCT's radio path) is unavailable; the full unavailable list is evidence.
- Task 52: `device_error` finding from the last firmware-reported SOURCE_ERROR
  (`errorNotification`/`<updates><err>`, parsed since task 43), kept per device in memory.
  `criticalErrorUpdate` stays a logged warning (no finding): neither kind could be provoked on
  the speaker, so this is unit-tested only. The benign log spams 30034/40087 are log codes, not
  WebSocket events, so they never reach this finding.
- Hardware re-check: both speakers report `network.ok` (EXCELLENT_SIGNAL) and `services.ok`;
  the export holds no SSID, MAC or address; `tests/hardware/diagnosis.cy.ts` green (9 s).
  Side observation: the Zweitgerät runs firmware 27.0.1, the Testgerät 27.0.6.
- Verification: tests failed first; `pytest tests/unit` 3272 passed; `test_api_contract` 27
  passed; ruff F/E9 and bandit clean on the changed modules; vitest i18n + diagnosis 77 passed;
  tsc clean.

## Milestone 11 (Device Control: sleep timer), 2026-12-07

Approved after a revision by the maintainer (free minutes with preset choices, fade-out, zones).

- Evidence and baseline: the ST10 has no sleep timer (pkg-11 section 9). POWER is a toggle
  (standby <-> wake, pkg-11 live 2026-12-01); a volume set in standby is kept (seen repeatedly).
  New baseline on the Testgerät + Zweitgerät (volume 1): POWER on a playing zone master put
  master **and** member into standby and dissolved the zone on both speakers; OCT's zone list
  followed (GAP-33 reconcile).
- Tasks 54-56: `SleepTimerService` (in memory, one timer per speaker, a new one replaces the
  old). At expiry minus 60 s it reads the zone live from the speaker; master + members fade in 12
  absolute volume steps over 60 s (a hand-made volume change stops the fade for that speaker),
  POWER goes only to a speaker not in STANDBY (master first, the firmware takes the zone along),
  then every speaker gets its start volume back; a cancel during the fade also restores. A timer
  on a zone member is refused. Shutdown cancels running timers.
- Task 57: `PUT/GET/DELETE /api/devices/{id}/sleep-timer` (`minutes` 1-240, `StrictInt`),
  answer `ends_at`, `fading`, `devices`; OpenAPI and frontend types regenerated.
- Task 58: `SleepTimer` component in the device card: input with a datalist 15/30/60/90 that
  also takes any whole number 1-240 (invalid input marked and the start button locked),
  remaining time, cancel; disabled offline/in standby and on zone members; 10 locales.
- Verification: tests failed first; `pytest tests/unit` 3289 passed; integration 118 passed;
  vitest 1590 passed; tsc and eslint clean.
- Hardware (`sleep-timer.spec.ts`, Testgerät + Zweitgerät, volume 1): timer 2 min -> still
  playing at 50 s, standby before 2.5 min, volume back to 1; a 1-min timer on a speaker in
  standby left it in standby; a 1-min timer on the zone master put both speakers into standby,
  restored their volume, the zone was gone; a timer on the member was refused. One first run
  failed on a single `ECONNRESET` of the test host's HTTP client (not the product); the poll now
  retries. Limitation: at the test volume 1 the fade can only step 1 -> 0; the step logic itself
  is unit-tested with higher volumes.
- End state: both speakers in standby, volume 1, no zone; test OCT stopped.

## Milestone 12 (Recovery: speaker backup on the OCT server), 2026-12-07

- Baseline: the product's restore only knew the USB stick (`POST /api/setup/wizard/scan-backups`
  found the wizard's 2026-12-05 stick backup on the Testgerät); OCT kept nothing itself. A tar
  of `/mnt/nv`, `/etc/hosts`, `/etc/ntpservers.txt` is 46 KB (Testgerät, 33 entries) and 29 KB
  (Zweitgerät), about 3.7 s including the SSH connection.
- Task 60: `ServerBackupService` stores the tar in the data directory next to the database
  (`backups/<deviceID>/<UTC id>.tar` + `.json` with size, SHA-256 and per-file md5), 2 MB
  limit, the newest 5 kept, ids validated (no path escape). `chmod 600` on the tar takes effect
  on Linux/Docker only (no effect on the Windows test host).
- Task 61: `POST/GET /api/devices/{id}/backups`, `DELETE .../{backup_id}`; the answer lists the
  file count, not names or checksums; there is no download route.
- Task 62: `POST .../{backup_id}/restore` checks the stored SHA-256, validates the override with
  the GAP-01 validator before anything is written, writes override(s), hosts and NTP through the
  atomic writer, removes setup-created files the backup did not hold, then reboots through the
  firmware (`sys reboot`); firmware persistence (presets, sources, account) is not written back
  (GAP-40). Answer: the existing `RestoreWizardResponse`.
- Task 63: page `/recovery/backups` (linked from Diagnostics and the emergency page): per
  speaker back up now, list, restore after a destructive-style confirmation, delete; 10 locales.
- Verification: tests failed first; `pytest tests/unit` 3304 passed; integration 118 passed;
  vitest 1593 passed; tsc and eslint clean; OpenAPI regenerated.
- Hardware (Testgerät): backup 46 592 bytes, 27 files; pairing through the wizard
  (`CYPRESS_HW_STAY_PAIRED=1`); restore from the server backup succeeded with reboot in 1.5 min;
  the speaker reported its previous service address again; the setup files matched the noted
  checksums and `Presets.xml`/`Sources.xml` matched the pre-pairing md5. The backup content never
  reached the log (the tar output is logged by size only; the atomic writer logs its commands
  with the override/hosts/NTP content as before, which holds addresses, not credentials).
- End state: Testgerät on its previous OCT host, standby, volume 1; test OCT stopped.

## Migration onto main after the DLNA stack, 2026-12-09

Approved by the maintainer ("Freigeben (Rebase)"). `main` (`22b447ae`, squashes #698, #704,
#716) has exactly the tree of the final stack tip `e666fe55`; the stack had been rewritten, so
our fork point `35e97dd0` was no longer in it.

- Backup branch `backup/oct-redesign-pre-main` (the old `oct-redesign`), then
  `git rebase --onto origin/main 35e97dd0 oct-redesign`: the 66 redesign commits one by one,
  `rerere` on, the maintainer's `.vscode/settings.json` change carried over by `--autostash`
  (its diff hash unchanged afterwards).
- Conflicts resolved keeping both sides' behaviour, among them: GAP-01/04 atomic writes over
  main's reformatting; GAP-19 reconnect reconcile now passes main's preset import gate (only a
  speaker using this OCT is imported; test added); GAP-03 pairing over main's removed SSH UUID
  write and dropped `uuid_was_collision`; GAP-36 `native_item` added to main's `Preset`
  dataclass; GAP-32 standby volume inside main's `_select` instance method with the
  "speaker not set up" hint; GAP-33 multiroom callback next to main's not-set-up callback;
  GAP-11 route removals over main's log changes; SSDP `DEFAULT_SEARCH_TARGET` (main's name, our
  `MediaRenderer:1` value and interface pin).
- Follow-up commit: the typed SSE `source_error` payload names main's `not_set_up` flag; the
  finalize tests drop `uuid_was_collision`; resolved e2e specs keep main's formatting. An
  untracked local file had been committed by mistake and was taken out of that commit again.
- Verification: `pytest tests/unit` 3357 passed; integration 121 passed; vitest 1599 passed;
  tsc, eslint and ruff F/E9 clean; OpenAPI regenerated.
- Hardware on the rebased code: server-backup (before), wizard-pairing (stay paired),
  marge-compat (3 tests), server-backup (after: setup files byte-exact, previous service
  address), discovery test 1 and sleep-timer (3 tests) all green. The zone sleep test first
  read the volume in the second between standby and its restore; the spec now polls for it.
- Observation, not caused by OCT: after the restore the Testgerät re-synced with the
  production OCT at its previous address; `Presets.xml` was byte-equal, `Sources.xml` differed
  only in the `secretType` of the "Gerbera" media-server entry (set before, empty now; `secret`
  empty in both). OCT never writes `Sources.xml`; the value comes from that server's `/full`
  (it matched on 2026-12-07, so that server most likely changed since).

## Hardware checks of the DLNA stack specs on the rebased branch, 2026-12-09

Maintainer approval: "DLNA/Preset-Specs auf HW" and the correction steps 1-3 (no push).

- **Data-loss finding and fix.** Pairing the Testgerät (on the production OCT before) through
  the wizard left it with presets 2 and 6 only: main's preset import gate does not import a
  speaker that names another Marge server, and right after the setup reboot (before
  `pair-account`) the speaker fetched OCT's `/full` and replaced its presets. A first fix
  (`PresetService.adopt_speaker_presets`, called by `POST /wizard/finalize` before the reboot,
  gate bypassed only there) imported all 5, but `/full` then carried "0 stored sources" and the
  firmware dropped the three STORED_MUSIC presets of the unknown media server. Second part:
  finalize also reads the speaker's media servers (`/sources`, STORED_MUSIC `<udn>/0`) and
  stores them for the household account (`MargeService.adopt_media_servers`, no push). Finalize
  stops with a message if either read fails. Hardware: after pairing all 5 presets were on the
  speaker, the STORED_MUSIC items identical; `/full` "5 presets ... 2 stored sources".
- `play-not-set-up.spec.ts`: red here for an environment reason, not the product: the speaker
  reached the test OCT and played the Orion station although not set up. Its precondition is now
  documented. Side effect: one recent "SWR3" was posted to the production OCT.
- `preset-kinds.cy.ts`: radio (5.8 s) and a DLNA folder (7.3 s) green; its `after()` uses
  `cy.get(...)` on an element that may be absent and fails there (spec issue, open). Presets 1
  and 4 point at albums Gerbera no longer lists (server side, also on production).
- **Open:** after the pairing, `POWER` from standby woke the speaker into source `SETUP`, so
  `state-sync.spec.ts` fails at "resumes the last source". The speaker reports
  `SOUNDTOUCH_NOT_CONFIGURED`, also when back on the production OCT and on the Zweitgerät (Bose
  cloud), so the status is not caused by this branch; whether the SETUP wake is, is not proven.
- Not run: `marge-token`, `preset-import-gate` (need a Docker-hosted test OCT), `sse-reconnect`
  (restart command), `household-media-server*` (two speakers in one household account),
  `dlna-preset-save`, `play-now` (to do before the PR).
- Verification: `pytest tests/unit` 3364 passed; integration 121 passed.

### Follow-up the same day: SETUP wake, DLNA specs, preset-kinds teardown

Maintainer approval: "SETUP-Aufwachen klären, dlna-preset-save + play-now, preset-kinds-Nachlauf
fixen" (local only, no push). Testgerät paired with the test OCT (server backup, wizard
`STAY_PAIRED`), restored afterwards by `server-backup.spec.ts` phase 3 (back on the production
OCT, standby, volume 1, 5 presets).

- **SETUP wake explained (not this branch).** Both speakers answer `GET /setup` with
  `systemstate="SETUP_LANG_NOT_SET"` and `GET /language` with `<sysLanguage>0</sysLanguage>`.
  Firmware `NeedsToBeSetup` is true while the language is unset (pkg-03 §7), so every wake goes
  to source `SETUP` and `soundTouchConfigurationStatus` is `NOT_CONFIGURED`. Reproduced: `POWER`
  from standby woke the paired Testgerät and the Zweitgerät (Bose cloud, never paired in this
  run) into `SETUP`. Timeline from the speaker backups: `CurrentDisplayLanguage.xml` (value 2)
  is in the Testgerät backup of 2026-12-02 09:44 and missing from every backup since
  2026-12-05 11:42; pkg-03 saw `SETUP_LANG_NOT_SET` live on 2026-12-03. Cause: the factory
  resets with headless BLE re-provisioning of the BLE onboarding research (pkg-18, 2026-12-02/03),
  which skip the app's `set_device_language` step. OCT never writes the language. Follow-ups
  (need a decision): set the language on both speakers (`POST /language`), and let OCT's setup
  set it when it is 0 (pkg-03 line 235).
- `dlna-preset-save.cy.ts` (slot 5, Gerbera folder and track): green, 2/2.
- `preset-kinds.cy.ts` (`mp3:2,dlna-folder:3`): green, and the teardown passes now: Cypress
  blanks the page before each test, also the skipped kinds at the end, so `after()` opens the
  card again before it looks for the power button.
- `play-now.cy.ts`: TuneIn, RadioBrowser and the DLNA folder green; red twice in "starts the
  station that already plays again" (speaker `BUFFERING_STATE` after the dock showed "Spielt
  auf"), once also in "plays a DLNA track" (speaker `STOP_STATE`). The access log shows exactly
  one `/play` per step, so nothing started twice. API replay with 250 ms polling and the SSE
  stream recorded: for the DLNA track OCT's SSE sent `PLAY_STATE` for `121104 TRACK` at
  +2.13 s while the speaker still answered `STOP`/`BUFFERING` over HTTP; real `PLAY_STATE`
  followed at +3.15 s. The radio restarts did not show the early PLAY in the replay. Open:
  decide whether the dock waits for a stable PLAY or the spec polls the speaker for a few
  seconds.

### Follow-up: live play state without stale PLAY (2026-12-09)

Maintainer approval: remove the HTTP read on `nowSelectionUpdated` and ignore the event, so the
UI always shows the correct state; re-measure with the PC microphone; run `play-now` again;
local commit, no push.

- **Bose app (Android v27.0.2, `assets/html.zip`, `socket_comm.js`):** no case for
  `nowSelectionUpdated` (falls into `default:`); state comes only from `nowPlayingUpdated`, and an
  empty one is re-requested over the same WebSocket. A preset/station tap sends `select` straight
  from standby; the firmware wakes the speaker (no separate power-on).
- **Measured on the Testgerät (12 runs, standby and on; `.out/hw-verify/wake-measure-1209`):**
  `nowPlayingUpdated` arrives 0.28-0.56 s after `/select`, also on a wake from standby; the
  "~14 s without nowPlayingUpdated" comment had no evidence. The HTTP `/now_playing` was never
  faster and once reported `PLAY_STATE` at 0.45 s while the speaker was buffering (real PLAY at
  1.9 s), once the old source `AUX`.
- **Microphone ground truth (volume 12, `.out/hw-verify/mic-measure-1209`):** radio audible
  0.4-0.5 s after the WebSocket `PLAY_STATE`; DLNA preset 3 audible 2.5-2.7 s after `/select`.
  A DLNA start sends `PLAY_STATE` early (about 1.3 s), then `BUFFERING_STATE`, then the real
  `PLAY_STATE` (2.2-2.5 s), audible 0.3-0.4 s later. No sound before a WebSocket PLAY in any run.
  In all 27 runs with PLAY a `BUFFERING_STATE` preceded the final PLAY.
- **Changes:** backend ignores `nowSelectionUpdated` (parser maps it to UNKNOWN; the state
  manager's HTTP fetch is gone); the SSE throttle no longer coalesces `now_playing` (last-event-
  wins dropped the BUFFERING of a DLNA folder start); `useNowPlaying` drops a REST answer that an
  SSE event overtook (the refresh after a play start restored the old PLAY after the new
  BUFFERING); the play dock counts a matching `PLAY_STATE` only after a `BUFFERING_STATE` since
  the click (replaces the `stale` flag).
- **Hardware:** `play-now.cy.ts` green twice (5/5) after the changes; one run in between red from
  a 500 of the external RadioBrowser search. `state-sync.spec.ts` green up to the last step, which
  fails on the known SETUP wake (language unset, milestone 14 tasks 70-72).
- **Side findings:** DLNA presets 1 ("The Fray") and 4 ("25") on the Testgerät fail with an
  `errorUpdate` then `INVALID_SOURCE` (Gerbera ids probably changed after a rescan); preset 3
  works. Not changed. The preset rows (`useSettledPresetState`) may show the same early DLNA PLAY;
  not checked.
- Verification: backend unit+regression 3413 passed; frontend 1600 passed; `tsc`, `eslint` clean.
  Testgerät left in standby, volume 1, presets unchanged (1, 2, 3, 4, 6).

### Follow-up: throttle scope, DLNA presets, preset rows (2026-12-10)

- **Throttle:** the backend SSE throttle (`THROTTLE_INTERVALS`) holds only `EventType.VOLUME`; no
  other backend coalescing of device events exists (the ICY worker debounces only its own probes).
- **DLNA presets on the Testgerät:** preset 4 ("25") now points to the current Gerbera album
  (location 151533, was 151679; backup `.out/hw-verify/presets-1210/presets-before.xml`). It still
  fails: the album is FLAC 24 bit / 96 kHz, which the speaker does not play (`errorUpdate`, then
  `INVALID_SOURCE`); "The Doors" (MP3) plays. Preset 1 ("The Fray") is not on the Gerbera server
  any more (no match among 11444 entries), so it was left unchanged.
- **Preset rows:** measured twice with the old code, DLNA preset 3 started from a radio station:
  the speaker's early PLAY reports carry no preset match (`preset_number` null), so the row stays
  "starting" and turns "playing" only with the PLAY after BUFFERING (about 3.4-3.8 s). No code
  change needed. `preset-start-steady.cy.ts` now asserts this (row "playing" not before the
  speaker's BUFFERING since the click) and ran green.
- Testgerät left in standby, volume 1; test OCT stopped.

### Merge of main's cleanup (2026-12-10)

- Merged `test/household-preset-rows` from the original clone: "refactor: clear the open sonar
  findings on main and bump black to 26.10.1" (the squashed `chore/later-plan-cleanup`) plus the
  household-move test. Conflicts: `devices/state.py` (main's helpers plus the redesign's
  zone/group reconcile and source errors, `nowSelectionUpdated` stays ignored),
  `setup/account_pairing_service.py` (setMargeAccount kept; main's SSH helpers and two SSH tests
  dropped; the household test stubs `pair_with_account`), `RadioSearch.tsx`, `Devices.tsx`,
  `DevicesParts.tsx` (redesign versions; main only split them into helpers, so re-splitting them
  for Sonar is open). Backend 3425 and frontend 1600 tests green after the merge; the contract
  drift of the wizard setup description (from c8f7b0cf) regenerated separately.

### Milestone 14 (2026-12-10): setup complete, playback confirmed

- **Evidence:** both speakers reported `<sysLanguage>0</sysLanguage>` and
  `systemstate="SETUP_LANG_NOT_SET"`; a power-key wake brought the Testgerät into `SETUP`
  (baseline asserted by the new spec). Write format `<sysLanguage>N</sysLanguage>` and codes
  confirmed against the ueberboese app and streborn (de 2, en 3, es 4, fr 5, it 6, nl 7, sv 8,
  ja 9, pl 19, pt 20).
- **T70:** diagnostics finding `language` (`language.not_set` problem, `language.ok`,
  `language.unknown`) from `/language` and `/setup`.
- **T71:** `setup/speaker_language.py` (read, write only at 0, read back); the wizard finalize step
  sends the UI language and reports `language_changed`/`language_error` (a hint, never a stop).
- **T72:** `POST /api/diagnostics/devices/{id}/language` and "Sprache einstellen" with a
  confirmation on the finding; 10 locales.
- **T73:** done earlier by 26d467e8 (PLAY after BUFFERING instead of a fixed 1 s hold).
- **T74:** `language-wake.cy.ts` (new) green on the Testgerät and the Zweitgerät (both now
  language 2, `SETUP_LANG_SET`, wake to the last source); `diagnosis.cy.ts` green; `play-now`
  green 5/5; `state-sync` green including the last step; `radio-now-playing` green after making
  its cleanup robust (standby check without retrying in five specs, close a left-over dialog,
  nothing to do without a card). Re-test guide T40.
- **Not verified on hardware:** the wizard path of T71 (unit tests only): no speaker is at
  language 0 any more and a factory reset is excluded.
- Verification: backend 3458 passed; frontend 1607 passed; `tsc`, `eslint` clean; ruff/mypy
  findings only pre-existing ones. Both speakers in standby at volume 1; Testgerät presets 1, 2,
  3, 6 unchanged, 4 re-pointed (above), slot 5 written by the spec and emptied again.

### Milestone 15 (2026-12-10): frontend split, DLNA preset row, new DLNA presets

- **DLNA presets 1 and 4 (Testgerät):** the Gerbera server has no FLAC album at 16 bit or less
  (only "25" at 24 bit / 96 kHz and the OCT test tones), so both are MP3: preset 1 "Black Holes &
  Revelations" (location 22053), preset 4 "Day & Age" (14567). Saved through the test OCT's DLNA
  preset route (OCT and speaker agree); backup `.out/hw-verify/presets-1210b/presets-before.xml`.
  Both play.
- **Split (tasks 75, 76):** RadioSearch is main's split version plus the redesign's `buffered`
  rule; Devices uses main's helpers and card parts, the sleep timer passes into `CardNotices`.
  eslint-plugin-sonarjs (scratch install, not a project dependency) reports no cognitive
  complexity above 15 in the three files.
- **Correction to the follow-up above:** the earlier measurement started DLNA preset 3 from a
  playing radio station. Started from standby, the speaker sends PLAY_STATE with `preset_number` 3
  about 0.45 s before its BUFFERING (recorded twice, `.out/hw-verify/m15-sse*.txt`), and the row
  showed "playing" 0.2-0.5 s early. Task 77: `useSettledPresetState` ends "starting" only on a
  PLAY_STATE after BUFFERING since the start; without a BUFFERING the 20 s start timeout applies.
- **Test setup trap:** `vite build` writes to `.out/dist`, while the test OCT serves
  `apps/frontend/dist`. Earlier hardware runs today used the build from 04:57; the runs below
  used a fresh build copied there.
- Hardware (Testgerät, from standby, volume 1): `preset-start-steady` green for presets 1, 2, 3
  and 4 (DLNA 1, 3, 4; radio 2); `play-now` 5/5 green (one earlier run: the DLNA track ended
  "failed" once, not reproduced; the recording of the repeat shows BUFFERING before PLAY);
  `play-key` green.
- Verification: frontend 1608 passed; `tsc`, `eslint` clean. Speaker in standby at volume 1.

### Language re-test after a factory reset (2026-12-10)

Closes the open hardware item of task 71 (wizard path).

- Before: server backup (Milestone 12) and an SSH copy of `/mnt/nv`, `/etc/hosts`, the NTP list
  (`.out/hw-verify/factory-1210/`); Testgerät at language 2, presets 1-4 and 6.
- Factory reset without buttons: BLE peripheral on the Raspberry Pi `oct32`
  (`~/.oct-ble-test/ble_setup.py`, Wi-Fi data from its `wifi.conf`, never printed), then
  `sys factorydefault` on CLI port 17000. The speaker joined the Wi-Fi over BLE about 1.5 min later
  (`result: OK`), same address, name `Bose SoundTouch 4F7D2F`, `margeURL` Bose, no presets,
  volume 50 (set to 1 at once), **language 0, `SETUP_LANG_NOT_SET`**. SSH came back because the
  USB stick with `remote_services` stays plugged in.
- `wizard-pairing.spec.ts` (German UI, `CYPRESS_HW_STAY_PAIRED=1`) green in 2.6 min: afterwards
  **language 2, `SETUP_LANG_SET`**. `language-wake.cy.ts` green: no SETUP wake.
- `server-backup.spec.ts` phase "after" green: service address, account and OCT files as before.
  The server restore covers OCT's files only, so the five presets were stored back from the
  capture (identical content). Not restored: the name ("Testgerät"; a `/name` write is excluded),
  the speaker's play history, clock, balance and time zone files, Bluetooth pairings.
- Speaker in standby at volume 1; the BLE peripheral ended by itself after the run.

### Milestone 13 (2026-12-10): alarm, sleep timer across restarts, mDNS discovery

- **Task 80:** running sleep timers are stored (`sleep_timers` table) and re-armed on start; a
  timer that ended while OCT was down is dropped without a late standby; a shutdown keeps them.
  Hardware: `sleep-timer-restart.spec.ts` green (restored with 114 s left, standby, volume 1).
- **Task 81 (GAP-22, GAP-29):** stdlib mDNS query for `_soundtouch._tcp.local` from an ephemeral
  port on the pinned interface (no bind of 5353, no new dependency), PTR/SRV/TXT/A from any
  section with name compression, `TXT MAC` as deviceID, joined with SSDP by deviceID (SSDP's
  entry first). Hardware: 16 speakers answered; both test speakers with their `/info` deviceID
  and address (`scripts/hw_mdns.py`, reads answers only).
- **Task 78:** `alarms/` module (DB table, scheduler that re-plans at least every minute,
  `/api/alarms`). Ringing: volume 1 before the preset key on a speaker in standby and again after
  the wake (GAP-32), then a fade to the target; a hand-changed volume stops it; results `played`,
  `no_playback`, `failed`; a one-time alarm switches itself off; an alarm saved after its time
  waits for the next one; missed alarms while OCT was down are not caught up. Zone members are
  not faded (the zone master's preset plays on the zone).
- **Task 79:** page "Wecker" with a nav entry, 10 locales. Hardware: `alarm.spec.ts` green
  (one-time alarm, radio preset 2, end volume 1, result "played", switched off afterwards).
- Verification: backend 3619 passed (unit, integration, contract); frontend 1615 passed; `tsc`,
  ESLint clean; Ruff E/F/W clean on the new code; Bandit clean; cognitive complexity of the new
  page below 15. Testgerät in standby at volume 1; no alarm left.

### Milestone 16 (2026-12-14): preset picture, NTP list

- **Task 83 (GAP-18):** `PUT .../preset/<slot>` now passes `containerArt` to `store_preset`. Order:
  picture in OCT's own station data, picture the speaker sends, stored picture of the same station.
  Before, a slot kept the picture of the previous station when the new one had none.
- **Task 84 (GAP-20), static analysis of `APServer` (27.0.6.46330):** the routine at `0x176e52`
  opens `./ntpservers.txt` (default list name, static initialiser at `0xa9888`); when that fails it
  opens `/etc/` + the same name (`0x176e80`..`0x176ea0`, prefix string at `0x26597e`). The
  `SoundTouch` init script starts the daemons in `/opt/Bose`, where the file does not exist, so
  `/etc/ntpservers.txt` is read. Each line that is not empty and does not start with `#` becomes
  `dgram://<line>:123`; only an empty list falls back to `ntp.bose.com`, which no longer resolves.
  `APServer` is the program that calls `settimeofday`.
- **Task 85:** no change. The wizard step writes the file the firmware reads, in its format.
- **Open (task 87):** the Testgerät is set up with the maintainer's live OCT, not with a test OCT.
  `preset-art.spec.ts` needs it paired with the test OCT first, which the approval does not name.
- Verification: backend 3684 passed, Ruff and Bandit clean; `tsc` and ESLint clean for the new spec.

### Closing the open points (2026-12-14)

- **Task 87:** `wizard-pairing.spec.ts` (stay paired, all presets kept) and `preset-art.spec.ts`
  green on the Testgerät with a local test OCT; volume 1, slot 5 empty again.
- **T48, T49, T54, T55:** hardware specs green and the manual steps checked in a browser; the runs
  are in the table of the re-test guide. Found and fixed: the welcome screen had no connection
  notice.
- **GAP-21:** the wizard and `docs/ARCHITECTURE.md` say what OCT does not replace.
- **GAP-44, part 1:** transport keys of a stereo pair go to its current master.
- **GAP-44, part 2:** with the right speaker as master (AUX selected on it), the old code started
  the wrong station 3 of 3 times for a preset and 4 of 4 times for "play now". Presets, "play now",
  "play recent" and alarms now start on the current master, and the volume is restored on both
  speakers. `stereo-pair-preset.spec.ts` green on Testgerät and Zweitgerät (re-test guide T58);
  "play recent" is covered by unit tests only.
- **GAP-14:** the registry lists TUNEIN and LOCAL_INTERNET_RADIO with the links `bmx_token` and
  `self`. The first version left `bmx_token` out; the speaker then logged "Service Info: TUNEIN
  Incomplete" and dropped both sources, although it read the registry without an error. Each field
  was then checked alone on the Testgerät. A TuneIn and a radio station play with the result.
- **Test speakers:** both restored from their backups and compared with the state before (presets,
  volume, language, server address, checksums of the changed files), no pair, standby.
- **GAP-35:** confirmed with three speakers (Testgerät, Zweitgerät, Werkstatt): a speaker moved to
  another zone leaves the first one on the speakers and in OCT; `zone-event.spec.ts`, re-test guide
  T26. Found and fixed: forming a zone from standby wakes the speakers with volume 10; OCT now sets
  each speaker's earlier volume back, as it does for a playback start (GAP-32).
- **GAP-05, correction:** BoseApp does request the statistics blacklist (0x19198c), after a boot and
  after an account change. At boot the request fails because the network is not up yet, so OCT never
  saw it. Request, format and status handling are in `docs/MARGE-SPEAKER-CALLS.md`. 404 and 405 run
  through the same branch and keep the stored filter, so OCT's 404 stays.
- **GAP-08, decision changed by the maintainer:** `/full` carries the name OCT knows. Static evidence
  (0x2dd968, 0x3044cc): the name is optional, an empty one is ignored, a different one replaces the
  speaker's own. A connected speaker stores a rename only after OCT answered 200 (0x2bfd7c,
  0x2d3c36), so OCT cannot miss it. Remaining case: a rename while the speaker is not connected to
  an account. Checked on the Testgeraet (2026-12-14, test OCT, restart): the answer carries the name
  and the speaker keeps it, umlaut included. Checked again on the Testgeraet (2026-12-15): the name
  was changed only in the test OCT, the speaker was restarted, fetched `/full` and then reported
  "OCT Namenstest" in `/info`; it sent no rename back. A different name is taken over (device).
  Side finding: the name lives in `SystemConfigurationDB.xml`, which a restore of the OCT files does
  not write back; it was set back with `POST /name`.
- **GAP-37, catalogue:** all error messages the speaker can send, how to trigger them and where OCT
  shows them today are in `speaker-error-messages.md` (since 2026-12-16 in the private research notes).
- **GAP-12, header found and left out by decision:** the speaker reads exactly `Authorization`, copies
  the value unchecked (`STSOAuth2::UseBoseAuthServer`, libSTSClient 0x10effc) into the token refresh of
  Spotify and Amazon and logs it. A made-up value has no use while OCT has no sign-in server, so a first
  implementation was removed the same day; `streaming_token` stays an empty 200 without a token.
- **GAP-06, checked on the Testgeraet (SoundTouch 10):** all redirected Bose names pointed at a PC
  that recorded ports 80 and 443 for 12 minutes after a reboot (and in standby, without playback): no
  connection. The speaker could reach both ports (self-test before). So OCT needs no listener on 80/443
  for a boot of this model; the host entries stay, they do no harm. Not covered: playback, updates and
  other models. The hosts file was restored byte-exact afterwards.
- **GAP-28:** the Bose app (27.0.2) searches all models the same way, Lifestyle, Cinemate and SA-5
  included, and recognises them only by two id prefixes (`BO5EBO5E-F00D-F00D-FEED-`,
  `FEEDBO5E-5AFE-F00D-FEED-`). OCT accepts both now and no longer requires port 8091. No speaker
  with the second prefix was available for a test.
- **GAP-37, checked on the Testgeraet with a small test media server (volume 1):** the speaker does send
  errors, as root `errorUpdate` (the schemas' `errorNotification` was not seen), and OCT reads them.
  Correction: the earlier note that no such root element exists is wrong.

  | File on the server | Speaker |
  |---|---|
  | missing (404) | 3101 `AUDIO_ERROR_BAD_URL`, 1651 `STORED_MUSIC_AP_BAD_URL`, then `INVALID_SOURCE` |
  | broken MP3 | 1649 `STORED_MUSIC_RECOVERABLE_PLAYBACK_FAILURE`, 3102 `AUDIO_ERROR_DECODER`, then `INVALID_SOURCE` |
  | unsupported format | 3102 `AUDIO_ERROR_DECODER`, 1652 `STORED_MUSIC_AP_DECODER`, then `INVALID_SOURCE` |
  | no data | after 20 s 1654 `STORED_MUSIC_AP_TIMEOUT`, 3103 `AUDIO_ERROR_TIMEOUT`, then `INVALID_SOURCE` |
  | connection lost while playing | four new tries, 5 s apart, then `STOP_STATE` and `INVALID_SOURCE` without an error |

  The last case looks like the end of a queue, so OCT shows nothing. 3101, 1651, 1654 and 3103 show the
  general text. The firmware did not load a device description whose address had no port.
- **Wizard restart time:** SSH, 8090 and 8080 gone for 58 s; `/info` answered 62 s after the outage began
  (`wizard-pairing.spec.ts`, 2026-12-14). `marge-compat.spec.ts`: 4 of 4 green on the same setup.
