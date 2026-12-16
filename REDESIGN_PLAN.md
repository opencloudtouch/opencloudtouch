# OCT Redesign — Milestone 1 (greenfield, Python, parity-driven)

- **Mission spec:** `E:\DEV\Projekte\opencloudtouch\.out\OCT_REDESIGN.md` (read in full; authoritative).
- **Research corpus:** `E:\DEV\Projekte\opencloudtouch\.out\soundtouch-usb-diag\rea-boseapp` (evidence, read-only; never rewritten).
- **Clone purpose:** `opencloudtouch-redesign` is an isolated clone of `opencloudtouch` so the redesign does not collide with the live `opencloudtouch` working tree.
- **Branch:** `oct-redesign` (already checked out; no branch switch). Untracked working-tree files (`ALT_PLAN_ALT.md`, `ALT_progress_ALT.txt`, `SPOTIFY_PLAN.md`, `rewrite-plan.md`, `apps/*/CLAUDE.md`, `.zip`, `.vscode/settings.json`) are left untouched.
- **Durable artifacts (dedicated, do not reuse the DLNA `PLAN.md`/`progress.txt`):** this file and `REDESIGN_PROGRESS.md`. The DLNA/shuffle-repeat plan stays on its own branches.
- **Language:** chat German; code, docs, identifiers, commits English.

## Direction (maintainer, 2026-12-02)

- Technology stays **Python/FastAPI + React/TypeScript** (maintainer is satisfied with Python).
- The architecture is realized as a **complete fresh start** of the five-area structure, because the current code grew too fast in all directions and is architecturally questionable.
- **Greenfield = clean new structure built fresh**, with the existing implementation + tests + 35-gap research as the **parity/specification source**. Old code is frozen as reference and retired per area only after the new area proves parity and removal is separately authorized (mission: do not delete the previous implementation until parity is proven).
- Reactive browser state stays **SSE** (not WebSocket); the mission's WebSocket wording is a documented departure (ADR-010).

## Architecture (five areas, modular monolith, one deployment)

- **OCT Core** — reusable, framework-free library: stable `DeviceIdentity` (deviceID distinct from IP / friendly name / NIC MAC), validated parse/serialize (defusedxml), HTTP + device-WebSocket transport, typed commands/observations/errors/capabilities, bounded timeouts/retries/reconnect/cancel, per-device ordering, state-freshness/reconciliation. No routes/UI/deployment inside.
- **OCT Device Control** — capability-driven product functions: playback/sources/volume/mute, presets/recents, zones vs. Marge-backed group/stereo-pair (kept distinct), ST300 product/soundbar controls, app/device/cloud reconciliation.
- **OCT Diagnostics** — read-only by default: connectivity, firmware/component versions, capability/config consistency, known error codes, redacted export bundles.
- **OCT Recovery** — firmware install / maintenance as explicit testable state machines, disabled by default; hardware execution always separately authorized.
- **OCT Firmware** — gated research only; no production claim, no install engine (that belongs to Recovery).

Explicit owners that must not disappear between modules: **Marge** (`marge/`) and **BMX** (`bmx/`) stay dedicated device-facing contract modules; **persistence** = SQLite/repository with the authority rule "the speaker wins, the DB is metadata + latency cache, every served value flagged cache/confirmed"; **application hosting/lifecycle** in `core`/`main`; **reactive state** = a versioned, OpenAPI-described browser event contract (raw device frames are never proxied to the browser).

## Evidence model and class-A priority (verified against HEAD 2026-12-02)

35 gaps (A=5, B=14, C=10, D=6). Class-A code sites confirmed present:

| Gap | Risk | Code site (current, `apps/backend/src/opencloudtouch/`) |
|---|---|---|
| GAP-01 | Reboot-loop: non-atomic + unvalidated override write | `setup/config_service.py` `_write_config` / `_verify_config` / `CONFIG_CANDIDATES` |
| GAP-02 | Irreversible loss of music-service secrets | `setup/persistence_service.py` `force_write_sources_xml` (via `setup/wizard/step8_finalize_verify.py`) |
| GAP-03 | Corrupt persistence: SSH write + raw `reboot` instead of `setMargeAccount` | `setup/persistence_service.py` `build_system_config_xml`, `setup/account_pairing_service.py` `set_account_uuid_via_ssh` |
| GAP-04 | Non-atomic rootfs writes (`/etc/hosts`, ntp) | `setup/hosts_service.py` `_write_hosts`, `setup/ntp_service.py` `_write_ntp_servers`, `setup/restore_service.py` `_restore_hosts` |
| GAP-07 | Unintended flash: update index host not redirected (CRC-only verify) | `swupdate/routes.py` `firmware_index` |

Confirmed-live data-loss (treated at class-A priority): GAP-16 `recents/repository.py` `MAX_RECENTS_PER_DEVICE = 20` (firmware keeps 50), GAP-17 dedupe key, GAP-19 `/full` stale-200 replacement (503 is the safe path, confirmed live 2026-12-01).

## Numbered tasks

- [x] **1. Durable artifacts + ADRs (docs only).** This file, `REDESIGN_PROGRESS.md`, `docs/adr/010-greenfield-five-module-architecture.md` (five areas, oct_core, authority rule, SSE departure, parity-driven fresh start, fresh package layout, old code frozen-as-reference), `docs/adr/011-threat-model-extension-from-rea.md` (PtsServer :80 unauth, 8090 bearer token, multiroom no-auth, SSRF/DNS-rebinding, override boot-loop, CRC-only firmware). **Verify:** doc review; no tests. **Deps:** none.
- [x] **2. OCT Core seam + typed `DeviceIdentity`.** New `oct_core` package (framework-free) with `DeviceIdentity` (deviceID ≠ IP ≠ name ≠ NIC MAC; never fed to ARP/WoL — GAP-24), identity reconciliation primitives, bounded HTTP/device-WS transport stubs with timeouts/cancel; discovery relaxations GAP-28/29/30 noted. Parity reference: current `devices/`, `discovery/`. **Verify (mock):** pytest unit on `oct_core`, coverage ≥ 80 % changed lines, ruff E/F/W, mypy, bandit. **Deps:** T1.
- [x] **3. First parity-proven vertical slice: discover → identify → honest capabilities → reactive SSE.** In the new structure, mock-tested end to end: one device discovered and identified, capabilities represented honestly (unknown/unsupported explicit — ST300 product endpoints, ST10 404s, Wave no tuner, Portable battery firmware-internal, no clock/alarm), observed state reaches the browser via a versioned SSE snapshot+subscribe contract with reconnect/resync and offline/stale, one low-risk read-back control, disconnect/reconnect reconcile. OpenAPI updated + `npm run generate:api`. **Verify:** pytest unit + `tests/integration/test_api_contract.py`, frontend `tsc --noEmit`/vitest, coverage ≥ 80 % changed. **Deps:** T2.
- [x] **4. Legacy device-safety patch (current code, software-only).** Make the class-A write paths safe by default: atomic write + `defusedxml` validation (GAP-01/04), stop overwriting `Sources.xml` secrets (GAP-02), prefer `setMargeAccount` + `sys reboot` over SSH write + raw `reboot` (GAP-03), point the update-index `HTTPHOST` at OCT or drop releases newer than the speaker (GAP-07). Protects existing deployments during the rebuild; separable. **Verify:** pytest unit incl. interrupted-write cases, ruff/mypy/bandit. **Hardware verification excluded (separate named gate).** **Deps:** T1.
- [x] **5. Confirmed data-loss safeguards (current code, software-only).** Recents limit 50 + firmware dedupe key (GAP-16/17); never replace speaker presets from a stale 200, keep the 503-safe path, accept any well-formed preset PUT (GAP-19). **Verify:** pytest unit + fixtures from the T-series data. **Deps:** T1.

- [x] **6. GAP-03 in the onboarding flow.** Finalize writes only OCT's DB (household account) and ensures `Sources.xml`; no SSH write of `SystemConfigurationDB.xml` anywhere (dead SSH-write helpers removed). Reboot via `sync` + firmware CLI `sys reboot` (TCP 17000) instead of raw `reboot` (wizard and restore). After the reboot, with the override active, a new wizard step pairs the speaker with `POST :8090/setMargeAccount` and waits for `/info` to report the account; the speaker's AddDevice/`/full` round trip then creates its own persistence. OpenAPI + `generate:api`, frontend calls the pairing step before verification. **Verify:** pytest unit, contract test, vitest/tsc. **Deps:** T4 rest done.
- [x] **7. Hardware verification on the Testgerät (SoundTouch 10, the designated test speaker only).** Run the rebuilt functions against the Testgerät with a locally started OCT from this branch: read-only capability/source-key/discovery/SSE checks; GAP-01 override write + validation, GAP-04 hosts/ntp atomic write (no leftover temp file, rootfs back to ro), GAP-02 `Sources.xml` untouched (masked md5 before/after), GAP-03 `setMargeAccount` + `sys reboot` (account kept, `SOUNDTOUCH_CONFIGURED`), GAP-07 firmware index `HTTPHOST` points to OCT, GAP-16/17 recents, GAP-19 preset reconcile after reconnect. Preconditions: full backup of `/mnt/nv` and `/etc/hosts` to the PC first; volume 1; end in standby; the device is restored to point at its previous OCT host afterwards. Results recorded in `REDESIGN_PROGRESS.md`. No other speaker is touched. **Deps:** T6.

### Milestone 2

- [x] **8. Findings from the task-7 hardware run.** (a) modify-config reports the URL it actually replaced as "old", not the `.oct-backup` original; (b) verify-setup `system_config_uuid_match` details agree with the check result; (c) preset sync keeps the speaker's `itemName` as the preset name; (d) docs: firmware raises the volume on power-on/boot (re-assert volume 1), local Windows runs need `PYTHONIOENCODING=utf-8`. Paths: `setup/wizard/step5_config.py`, the verify-setup check in `setup/`, `presets/parser.py`/`presets/service.py`, `REDESIGN_PROGRESS.md`. **Verify:** failing tests first, pytest unit, ruff. **Deps:** none.
- [x] **9. Versioned browser event envelope (SSE, ADR 010).** Every SSE event carries `schema_version`, a monotonically increasing per-process `event_id` and a server `timestamp`; the initial snapshot carries each device's connection state (`connected`/`reconnecting`/`offline`) and the snapshot's `last_event_id`; the frontend tracks connection state per device and shows offline/stale explicitly. Paths: `devices/events.py`, `devices/state.py`, `devices/api/event_routes.py`, `apps/frontend/src/hooks/useDeviceEvents.ts`, `apps/frontend/src/contexts/DeviceEventContext.tsx`. **Verify:** pytest unit (envelope, snapshot, overflow resync), vitest, tsc. **Deps:** T3.
- [x] **10. SSE payloads and capabilities typed in OpenAPI.** Event payload schemas and the capabilities response become named OpenAPI components; `npm run generate:api`; frontend consumers use the generated types instead of `Record<string, unknown>`. **Verify:** `test_api_contract`, `npm run test:all` equivalent (vitest + tsc + eslint). **Deps:** T9.
- [x] **11. Diagnostics, first slice (read-only).** New `diagnostics/` area owning a per-device health report built only from reads: reachability (HTTP 8090, device WebSocket state), identity/firmware versions, override/Marge target consistency (what the speaker reports vs this OCT), cloud-replacement reachability, capability consistency. Each finding has: symptom, evidence, collected-at, model/firmware scope, confidence, severity/impact, safe next step. No automatic repair. Redacted JSON export with a size limit (reuses `api/diagnostics.py`/`api/bug_report.py` collection where it fits; tokens, credentials, Wi-Fi data never exported). API route + OpenAPI + `generate:api`; a frontend view showing the report with empty/loading/error states and i18n (de/en). Spec: see "Local DoR note (Milestone 2)". **Verify:** failing tests first (pytest unit/integration with mock adapter, vitest), mock mode works without speakers, ruff/bandit. **Deps:** T10.
- [x] **12. Read-only verification on the Testgerät.** Run the diagnostics report against the Testgerät with a locally started OCT (reads only: no writes, no reboots, no SSH writes; volume untouched). Additionally run the SSE slow-consumer resync against a real server process (deliberately slow client; device used only as an event source through ordinary reads). Results in `REDESIGN_PROGRESS.md`. **Deps:** T9, T11.

### Milestone 3 (verification kit)

- [x] **13. Manual re-test guide.** `docs/testing/REDESIGN_RETEST_GUIDE.md` (German, maintainer decision 2026-12-04, like `docs/test-plan-pr370-374.md`): one section per change of milestones 1 and 2 with what changed, the old behaviour, preconditions, steps (UI, backend container, E2E command), expected result and a pass/fail field; written for a non-expert tester; feedback and bug-report template at the end. **Deps:** T12.
- [x] **14. Real-hardware E2E specs.** In the existing harness (`apps/frontend/tests/hardware` Cypress, `tests/hardware-pw` Playwright; never in CI): one spec per hardware-visible change of milestones 1 and 2 (diagnosis + export, source keys, offline/online without reload across a speaker reboot, renamed preset keeps its name, preset reconcile after an OCT restart, recents after playback, full wizard with pairing behind an opt-in switch with backup and byte-exact restore) plus the slow-consumer resync script; `tests/hardware/README.md` brought up to date; every spec run on the Testgerät, results in the guide and in `REDESIGN_PROGRESS.md`. **Deps:** T13.
- [x] **15. Rule for future tasks.** `AGENTS.md` and `docs/DEFINITION_OF_DONE.md`: every user-visible change gets a re-test guide entry (old and new behaviour, expected result) and a real-hardware spec that passed on the test speaker before the task is checked; hardware-independent changes say why no spec exists. **Deps:** T14.

### Milestone 4 (Recovery, first slice)

- [x] **16. Safe restore (GAP-40, GAP-01 in restore).** `setup/restore_service.py`: the override comes back through the validated atomic writer (never a `tar` extraction in place); the stock `/opt/Bose/etc/SoundTouchSdkPrivateCfg.xml` is never written; after the file steps `sync` + firmware `sys reboot` as its own step; `device_rebooted` reflects it. **Verify:** failing tests first, pytest. **Deps:** none.
- [x] **17. Restore as an explicit operation.** States precheck, snapshot, write, reboot, wait_online, verify, then succeeded / failed / outcome_unknown, each recorded in the existing wizard audit log so a reloaded page shows the last run; verification after `clean` uses the diagnosis (service target is the Bose cloud again) and the live connection state; the frontend `RestoreVerification` waits for the observed reboot instead of list presence. OpenAPI + `generate:api`, i18n. **Verify:** pytest, vitest, tsc. **Deps:** T16, T9, T11.
- [x] **18. Guided USB emergency recovery (never executed by OCT).** A page in the restore area: when it applies, model applicability (verified on SoundTouch 10 only), FAT32 stick with the official `Update.stu` of the speaker's exact version (OCT ships no images; CRC only, no authenticity), Vol- + Preset 4 (keep data) vs Vol- + Preset 1 (erase), that "keep data" does not fix a bad override, and a post-recovery check with the diagnosis. All strings in 10 locales. **Verify:** vitest, i18n tests. **Deps:** T11.
- [x] **19. Re-test entries and hardware spec.** Guide entries (old/new behaviour) for T16-T18; Playwright spec: speaker pointed at the test OCT through the wizard API, restore wizard `clean` in the browser, reboot observed, Bose target reported; byte-exact restore with `hw_speaker.py` afterwards. No inbound firewall rule needed. **Deps:** T16, T17.

### Milestone 5 (Device Control)

- [x] **20. Faithful preset/recent ContentItems (GAP-36, B).** Carry `type`, `sourceAccount` and `isPresetable` through the importer, the preset model (DB migration in the reserved range, upgrade tested) and the Marge `/full` builder, so a SPOTIFY (or other non-radio) item comes back to the speaker unchanged. **Verify:** failing tests first, pytest, migration test. **Deps:** none.
- [x] **21. Volume after a play from standby (GAP-32).** After a play that woke the speaker, re-assert the user's last volume (the firmware forces its turn-on volume 10). **Verify:** pytest. **Deps:** none.
- [x] **22. Honest key results (GAP-42).** Transport keys report "accepted" unless the speaker's state confirms the action; OpenAPI + types, frontend wording. **Verify:** pytest, vitest. **Deps:** none.
- [x] **23. Multiroom freshness (GAP-33/34/35).** Consume `zoneUpdated`/`groupUpdated` for an immediate reconcile (15-min poll stays as backstop), reconcile stereo pairs from `/getGroup`, and check "already another zone's slave" before creating/extending a zone (reconcile the losing zone). **Verify:** pytest. **Deps:** none.
- [x] **24. Re-test entries and hardware specs for 20-23.** Testgerät for 20-22; multiroom specs on the Testgerät plus the maintainer-approved second speaker "Zweitgerät" (address found by read-only discovery, name checked against its `/info` before every write). **Deps:** T20-T23.

### Milestone 6 (Firmware feasibility, research only)

- [x] **25. Firmware evidence inventory.** Collect the firmware research (pkg-10 update, pkg-12 boot/recovery, pkg-15 hardware, OCT_GAPS security notes) and classify each claim as verified live / static / hypothesis / unknown. **Deps:** none.
- [x] **26. Feasibility barriers.** Boot chain and signing, A/B slots and rollback, the USB route back, licence and redistribution limits. **Deps:** T25.
- [x] **27. Research result.** Conclusion and a bounded future research plan (sacrificial device, stop conditions) in the private research notes (`FEASIBILITY.md`, not part of this repository); progress entry. No firmware payloads, keys or binaries in the repository. **Deps:** T26.
- [x] **28. Milestone 5 hardware follow-ups.** GAP-34 (stereo pair removed outside OCT) on the Testgerät and the Zweitgerät; GAP-36 (SPOTIFY preset through pairing/reconcile) on the Testgerät once the maintainer placed a SPOTIFY preset. GAP-35 stays open (needs three speakers). **Deps:** T24.

### Milestone 7 (Marge compatibility)

Each task starts with a hardware baseline: the current behaviour is observed on the Testgerät or
the Zweitgerät before the code changes, and observed again afterwards.

- [x] **29. Reachability ping and HTML fall-through (GAP-13).** `GET`/`HEAD /` answers 200 with or without the frontend `dist`; `/oauth/` and `/margeproxyefe/` answer JSON 404, never the SPA's 200 HTML. Paths: `core/static_files.py`, `main.py`. **Verify:** baseline (OCT without frontend, speaker reboot, OCT access log), failing tests first, pytest. **Deps:** none.
- [x] **30. Missing Marge reads (GAP-10).** `GET /streaming/account/{id}/devices` and `GET .../device/{id}/presets` in the XML shape of the matching `/full` sections (shape inferred, documented as such). Paths: `marge/`. **Verify:** baseline, pytest. **Deps:** none.
- [x] **31. Missing Marge writes, data-safe (GAP-10).** `DELETE .../device/{id}/recent/{id}` also removes the recent in OCT (else `/full` brings it back); RemoveDevice is acknowledged and logged but deletes no OCT data; `POST /streaming/support/customersupport` answers 200 and discards the body (size logged only); unknown `/streaming/` paths answer 404 with a WARNING (method, path, size). Paths: `marge/`. **Verify:** baseline, pytest. **Deps:** none.
- [x] **32. Unmatched Marge callers in the diagnosis (GAP-09).** Count `/full` callers OCT cannot match and report them as a diagnostics finding with the caller address and a next step. Paths: `marge/`, `diagnostics/`. **Verify:** baseline, pytest. **Deps:** none.
- [x] **33. Re-test entries and hardware specs for 29-32.** Testgerät or Zweitgerät: pairing through the wizard with backup and byte-exact restore, reboots allowed, volume 1, standby at the end. **Deps:** T29-T32.

### Milestone 8 (cloud answers from firmware evidence)

Each task: firmware evidence (decompile/strings of the shipped BoseApp) -> hardware baseline on the
Testgerät or Zweitgerät -> change with failing tests first -> hardware re-check.

- [x] **38. Auth-server call (GAP-12, GAP-10).** `GET /streaming/device/{id}/streaming_token` is `MargeClient::AuthServerInfoRequest`; its callback reads only status 200 and an optional `Authorization` header (stored as `margeAuthServerToken`), never the body. Answer 200 with an empty body and no `Authorization` header. Paths: `marge/routes.py`. **Deps:** none.
- [x] **39. Remove routes no firmware calls (GAP-11).** `/v1/systems/...`, the `POST /setMargeAccount` stub and any other route without a firmware string or a logged speaker call; own tests move to the real paths. Paths: `marge/routes.py`, `apps/frontend/tests/hardware/recents.cy.ts`, `apps/frontend/tests/e2e/bose-cloud-emulator.cy.ts`, OpenAPI + `generate:api`. **Deps:** none.
- [x] **40. Stats blacklist (GAP-05).** Request URL and expected XML from the firmware; serve the documented form or record it as never called. Paths: `marge/routes.py`. **Deps:** none.
- [x] **41. `/full` device entry (GAP-08).** Fields the firmware's account parser reads; add the missing ones (`name`, `macaddress`). Paths: `marge/xml_builder.py`. **Deps:** none.
- [x] **42. BMX answers (GAP-14, GAP-15, GAP-31).** Registry fields and error answers against the firmware's BMX consumer; HTTPS stream downgrade tested with an HTTPS station on the Testgerät (volume 1). Paths: `bmx/`. **Deps:** none.
- [x] **43. Device error events and a no-op call (GAP-37, GAP-38).** Parse `errorNotification`, `criticalErrorUpdate`, `<updates><err>`; drop `notify_sources_updated`. Paths: `devices/websocket/parser.py`, `devices/state.py`, `devices/client*.py`, `dlna/native_service.py`, `marge/service.py`. **Deps:** none.
- [x] **44. Re-test entries and hardware specs for 38-43.** **Deps:** T38-T43.

### Milestone 9 (discovery reliability, OCT Core)

- [x] **45. Unicast re-probe of known speakers (GAP-27).** Stored IPs probed with `:8090/info`; identity by deviceID, an IP change is taken over. Paths: `devices/discovery/`, `devices/services/`. **Deps:** none.
- [x] **46. Robust M-SEARCH (GAP-23, GAP-26, GAP-39).** Ephemeral source port, LAN interface pinned, 2-3 retransmits with de-duplication. Paths: `devices/discovery/ssdp.py`, `core/config.py`. **Deps:** none.
- [x] **47. Passive NOTIFY listener (GAP-25).** Bounded, switchable, degrades when UDP 1900 is taken; `ssdp:alive` updates the IP by deviceID. Paths: `devices/discovery/`, `main.py`, `docs/CONFIGURATION.md`. **Deps:** T45.
- [x] **48. Re-test entries and hardware specs for 45-47** (read-only plus a reboot as announcement trigger). **Deps:** T45-T47.

### Milestone 10 (Device Control and Diagnostics from pkg-11/16/18)

Cut from the research packages after Milestone 9; the cut (numbered tasks, paths, device actions)
is shown to the maintainer before work starts. Tasks follow the same evidence-first procedure.

Cut shown to the maintainer on 2026-12-07 (all device access read-only, Testgerät):

- [x] **49. Empty or malformed `margeURL` is a problem finding** (GAP-01 reboot-loop signature, pkg-16 H.1/G); today it is reported as "other OCT address". Paths: `diagnostics/service.py`, i18n. **Deps:** none.
- [x] **50. Network finding** from `/networkInfo` and `/netStats` (signal, link; SSID masked) (pkg-16 A.1). Paths: `diagnostics/`, i18n. **Deps:** none.
- [x] **51. Service availability finding** from `/serviceAvailability` (pkg-16 A.1). Paths: `diagnostics/`, i18n. **Deps:** none.
- [x] **52. Last device error as a finding** (`errorNotification`/`criticalErrorUpdate`, parsed since T43; benign 30034/40087 not flagged) (pkg-16 D/E). Paths: `devices/state.py`, `diagnostics/`, i18n. **Deps:** none.
- [x] **53. Re-test entries and hardware spec for 49-52.** **Deps:** T49-T52.

Not in the cut: BLE onboarding (pkg-18: a phone/laptop tool, not the server), `logread`/`logread.dat` as a diagnostic source (tokens), `net analysis` (emits traffic), sleep timer/alarm (new product function: maintainer decision).

### Milestone 11 (Device Control: sleep timer)

Firmware evidence: the SoundTouch 10 has no sleep timer (pkg-11 section 9: `/sleepTimer`, `/sleep`
404, no strings); OCT keeps the timer. Each task: hardware baseline before the change, re-check after.

- [x] **54. Sleep timer in the backend.** 1-240 minutes per speaker, a new one replaces the old; at expiry OCT reads the state and sends `POWER` only to a speaker not in STANDBY (POWER is a toggle). In memory only: an OCT restart drops running timers (stated in UI and docs). Paths: `devices/services/sleep_timer.py`, `main.py`. **Deps:** none.
- [x] **55. Fade-out.** Over the last minute absolute `/volume` steps down; after standby the original volume is set back (else the next wake would keep the faded level, GAP-32 wake handling); a user volume change during the fade stops the fade, standby still follows. **Deps:** T54.
- [x] **56. Zones.** A timer on a zone master covers the zone: at expiry the current members are faded, put into standby and get their volume back; a timer on a zone member is refused with a hint to the master. **Deps:** T54, T55.
- [x] **57. API.** `PUT/GET/DELETE /api/devices/{id}/sleep-timer` (`minutes` 1-240), answer with end time, fade state and covered speakers; OpenAPI + `generate:api`. **Deps:** T54.
- [x] **58. UI.** Device card: an input with a list (15/30/60/90) that also takes any whole number of minutes 1-240 (invalid input refused with a hint), remaining time, cancel; disabled offline and on zone members; 10 locales; keyboard accessible. **Deps:** T57.
- [x] **59. Re-test entries and hardware specs for 54-58.** **Deps:** T54-T58.

### Milestone 12 (Recovery: speaker backup on the OCT server)

Evidence: the test helper `hw_speaker.py` backed up `/mnt/nv`, `/etc/hosts`, `/etc/ntpservers.txt`
over SSH (about 45 KB) and restored OCT's setup files byte-exact with a firmware reboot in every
milestone run of 2026-12-05..07. The product so far backs up only to a USB stick on the speaker.

- [x] **60. Server-side backup.** Read-only SSH tar of `/mnt/nv`, `/etc/hosts`, `/etc/ntpservers.txt` into the OCT data directory (`backups/<deviceID>/`), SHA-256 plus a per-file checksum list, size limit, the last 5 per speaker kept. Holds music-service credentials: stays on the server, never exported, logged or downloadable. Paths: `setup/` (new service), config. **Deps:** none.
- [x] **61. API.** Create, list (time, size, checksum), delete; OpenAPI + `generate:api`. **Deps:** T60.
- [x] **62. Restore from a server backup** through the existing restore operation (precheck, snapshot, write, reboot, wait_online, verify): only the files OCT's setup changes (override through the validated atomic writer, hosts, NTP), then the firmware reboot; firmware persistence is not overwritten (GAP-40). **Deps:** T60.
- [x] **63. UI** in the restore area: backups per speaker, back up now, restore with a high-risk confirmation and progress, delete; 10 locales. **Deps:** T61, T62.
- [x] **64. Re-test entry and hardware spec**: backup, pair through the wizard, restore from the server backup, byte-exact checksums, previous margeURL, volume 1, standby. **Deps:** T60-T63.

### Milestone 13 (alarm, persistent sleep timer, mDNS discovery)

Evidence: the SoundTouch 10 has no alarm and no sleep timer (`/alarm`, `/sleepTimer` answer 404,
no strings; pkg-11 section 9), so both stay OCT functions. OCT's sleep timers live in memory and
an OCT restart drops them (Milestone 11). The speakers answer an mDNS query for
`_soundtouch._tcp` from an ephemeral port (legacy unicast), `TXT MAC` = deviceID, 15 of 15
household speakers answered (GAP-22); `MODEL` is always `SoundTouch` (GAP-29).

- [x] **78. Alarm backend:** per speaker or zone master: time (server local time), weekdays or once, preset 1-6, target volume, fade-in 0-600 s, on/off, last result; stored in the DB (survives restart). At the time OCT wakes the speaker on the preset at volume 1, raises it to the target over the fade-in (a hand-changed volume stops the fade) and records the result; a one-time alarm switches itself off. API `GET/POST /api/alarms`, `PUT/DELETE /api/alarms/{id}`, the list carries the server time and time-zone name; OpenAPI + `generate:api`. Paths: new `alarms/` module, `main.py`, tests. **Deps:** none.
- [x] **79. Alarm page "Wecker":** list, create, edit, switch on/off, delete with confirmation, last result, server time; nav entry; 10 locales; keyboard and screen reader. Paths: frontend page, `api/`, i18n, tests. **Deps:** T78.
- [x] **80. Sleep timer survives an OCT restart:** a started timer is stored with its end time; on start OCT re-arms the stored timers, drops those that ended while OCT was down (logged, no late standby) and removes a timer once it ran or was cancelled. Paths: `devices/services/sleep_timer.py`, a small repository, tests. **Deps:** none.
- [x] **81. mDNS discovery (GAP-22, GAP-29):** stdlib query for `_soundtouch._tcp.local` from an ephemeral port on the pinned LAN interface (no new dependency, no bind of 5353); parse PTR/SRV/TXT/A from either section; `TXT MAC` as deviceID; union with SSDP by deviceID; the product model stays from `/info`. Paths: `discovery/`, tests. **Deps:** none.
- [x] **82. Specs and docs:** hardware specs for an alarm on the Testgerät (volume 1 as target), a sleep timer across an OCT restart, and an mDNS listing that only reads answers (probes only the approved speakers); re-test guide entries; progress log. **Deps:** T78-T81.

### Milestone 14 (Setup complete, playback confirmed)

Evidence: a speaker whose language is 0 counts as not set up for the firmware: it always wakes into
`SETUP` and reports `NOT_CONFIGURED` (firmware analysis; seen live on the Testgerät and the
Zweitgerät, 2026-12-08..10). OCT neither reports nor repairs it.

- [x] **70. Diagnostics finding "language not set"** from `GET /language` (and `/setup`): explains the SETUP wake and names the next step; a failed read gives `unknown`. Paths: `diagnostics/`, tests. **Deps:** none.
- [x] **71. Setup sets the language:** the wizard's finalize step reads `/language`; only at 0 it writes `POST /language` with the OCT UI language (de 2, en 3, es 4, fr 5, it 6, ja 9, nl 7, pl 19, pt 20, sv 8; else English 3) and reads it back. A set value is never overwritten; a failure shows a hint and does not abort. Paths: `setup/wizard/`, device client, tests. **Deps:** none.
- [x] **72. "Set language" action** on the diagnostics finding for speakers already set up, same rules as 71, with a confirmation; OpenAPI + `generate:api`, 10 locales. Paths: `diagnostics/`, `api/`, frontend diagnostics view. **Deps:** T70, T71.
- [x] **73. Confirmed playback:** "Spielt auf" only once the speaker plays the requested item. Done by 26d467e8 with the measured rule (a PLAY_STATE after BUFFERING since the click) instead of a fixed 1 s hold. **Deps:** none.
- [x] **74. Specs and docs:** `play-now` re-run, the `after()` fix in `radio-now-playing`, re-test entries, a hardware spec "language 0 -> setup -> no SETUP wake", `state-sync` re-run. Paths: `tests/hardware*`, `docs/testing/`, progress log. **Deps:** T70-T73.

### Milestone 15 (frontend split after the merge, DLNA preset row)

Evidence: the merge of main's cleanup kept the redesign versions of `RadioSearch.tsx`, `Devices.tsx`
and `DevicesParts.tsx`, so main's split (Sonar `typescript:S3776`) was lost: cognitive complexity
RadioSearch 48, Devices 24, `handleSelectSource` 18 (limit 15, measured with eslint-plugin-sonarjs).
A DLNA preset started from standby reports PLAY_STATE with its preset match before its BUFFERING
(recorded on the Testgerät, 2026-12-10): the preset row showed "playing" too early.

- [x] **75. RadioSearch split:** main's views and hooks, with the redesign's play rule (`buffered`). Behaviour unchanged. **Deps:** none.
- [x] **76. Devices split:** pure helpers and main's card parts (`CardHead`, `StandbyCard`, `PresetsSection`, `CardNotices` with the sleep timer, `DevicesInfo`); `handleSelectSource` split. Behaviour unchanged. **Deps:** none.
- [x] **77. Preset row waits for BUFFERING:** a started preset shows "playing" only on a PLAY_STATE after BUFFERING since the start (same rule as "Spielt auf"); unit test from the recording, `preset-start-steady` from standby. **Deps:** none.

### Milestone 16 (remaining gaps)

Evidence: gap list of 2026-12-12. GAP-41 was already fixed by 684190fd. GAP-28 is deferred until a
speaker of another Bose family is reported: mDNS (task 81) finds speakers without the SSDP filter.

- [x] **83. Preset picture (GAP-18):** the Marge preset callback stores the `containerArt` the speaker sends and serves it back; the picture of another station in the slot is no longer kept. Paths: `marge/`, tests. **Deps:** none. Software only; the hardware run is open (task 87).
- [x] **84. NTP list, analysis only (GAP-20):** find the firmware code that reads `/etc/ntpservers.txt`. **Deps:** none.
- [x] **85. NTP wizard step:** keep, relabel or remove it, depending on task 84. Result: kept unchanged, the firmware reads the file the step writes. **Deps:** T84.
- [x] **87. Specs and docs:** gap list, re-test guide entry T56, `tests/hardware-pw/preset-art.spec.ts` (run green on the Testgerät, set up with a test OCT, 2026-12-14). **Deps:** T83-T85.

## Exclusions (require separate, explicitly named authorization)

Any real-device read/write, SSH to real speakers, AP-mode/BLE live, firmware flashing, recovery/factory-reset execution, boot-slot changes, credential changes; **push/PR/merge/deploy**; GitHub issue/PR writes; **deletion of old code** (per-area retirement comes after proven parity and is separately authorized); custom-firmware development (Firmware area stays research-gated). Hardware verification of every class-A correction (GAP-01/02/03/04/07) is a separate named gate, not part of this grant.

## Local DoR note

No GitHub spec issue (local workflow; this approved plan is the spec-equivalent, no `gh` writes). All Milestone-1 tasks are software/mock-complete; no unmerged prerequisite blocks them. Device-facing contracts (Marge/BMX/swupdate) and existing user data are preserved.

## Local DoR note (Milestone 2)

No GitHub issue (maintainer decision 2026-12-03: spec kept locally in this plan). Diagnostics spec for T11:
- User need: understand why a speaker misbehaves without SSH, raw XML or logs.
- Backend: `GET /api/diagnostics/devices/{device_id}` returns `{device_id, collected_at, findings[]}`; each finding `{id, title, status (ok|warning|problem|unknown), evidence, scope, confidence (verified|inferred|unknown), impact, next_step}`. Unknown is explicit; a failed read yields `unknown`, never `problem` by itself (no brick inference from one failed request). `GET .../export` returns the same report redacted, bounded in size.
- Frontend: a diagnostics view per device listing findings by severity, with loading/empty/error states, keyboard accessible, de/en strings. Visual design follows the existing components.
- Acceptance: mock mode produces a report; an unreachable speaker yields `unknown`/offline findings, not a defect; a speaker pointing at a different OCT host is reported as a warning with the observed target; export contains no token/credential/Wi-Fi fields (test asserts redaction).
- DoD: unit + integration tests, OpenAPI updated + types regenerated, i18n, docs; hardware verification read-only in T12. Migrations: n/a (no persisted data).

## Maintainer approval

- [x] **Plan approved:** Implementation, necessary docs, verification, routine repairs, local staging/commits and automatic execution of the listed tasks.
- **Approved tasks:** 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, Milestone 10 (cut shown before start), 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64
- **Approval branch:** `oct-redesign`
- **Basis:** maintainer chat approval 2026-12-02 ("Python, leg los" + fresh-start/Python clarification). Scope is this named Milestone-1 plan only; exclusions above are not granted.
- **Extension 2026-12-02:** maintainer chat "GAP-03 im neuen Onboarding lösen, passt so. Zwingend alle umgebauten Funktionen auf dem Testgerät verproben" grants tasks 6 and 7, including real-device reads/writes/reboots on the Testgerät only. Push/PR/merge/deploy and any other speaker remain excluded.
- **Extension 2026-12-03 (Milestone 2):** maintainer answered "Freigeben" to the Milestone-2 proposal: tasks 8, 9, 10, 11, 12, diagnostics spec kept locally in this plan, branch `oct-redesign`, local only. Real-device access in T12 is read-only on the Testgerät. Push/PR/merge/deploy, writes/reboots on real devices, Recovery and Firmware work and any other speaker remain excluded.
- **Extension 2026-12-04 (Milestone 3):** maintainer approved tasks 13, 14 and 15 ("Alles freigeben"). Guide in German. Hardware specs may write on the Testgerät only (volume 1, playback, standby, one preset slot written and restored, reboots, the full wizard with prior backup and byte-exact restore; ends on the previous OCT host, standby, volume 1). The temporary inbound firewall rule for pairing specs is created and deleted by the maintainer on request. Push/PR/merge/deploy, any other speaker, Recovery and Firmware work remain excluded.
- **Extension 2026-12-05 (Milestone 4):** maintainer approved tasks 16-19 ("Freigeben"). Writes and reboots on the Testgerät only, for the restore spec, with a backup before and a byte-exact restore after. The USB emergency update is documented, never executed. Flashing, factory reset, boot slots, TFTP, the Firmware area, push/PR and any other speaker remain excluded.
- **Extension 2026-12-05 (Milestone 5):** maintainer approved tasks 20-24 ("Freigeben"). Real-device writes, reboots and multiroom changes on the Testgerät and on the second speaker named "Zweitgerät" only (volume 1, end in standby, zones/pairs dissolved again; backups before writes). Firewall rule on request by the maintainer. Model-specific controls without an available model, push/PR/merge/deploy, Firmware work and any other speaker remain excluded.
- **Extension 2026-12-05 (Milestone 6):** maintainer approved tasks 25-27 ("Freigeben": Firmware feasibility as documents only; no flashing, no device access, no firmware files in the repository, no push/PR) and the Milestone 5 hardware follow-ups GAP-34 and GAP-36 (task 28: writes, pairing and multiroom changes on the Testgerät and the Zweitgerät only, backups before writes, volume 1, standby at the end; firewall rule on request). GAP-35 not testable (three speakers).
- **Extension 2026-12-06 (Milestone 7):** maintainer approved tasks 29-33 ("Freigegeben") with the condition of one real-hardware verification before each change. Real-device reads, writes, pairing and reboots on the Testgerät or the Zweitgerät (backups before writes, volume 1, standby at the end). If a capture beyond the OCT log and `logread` is needed, the agent states beforehand what the maintainer has to do. RemoveDevice/factory reset on a device, GAP-11 removal, GAP-12, push/PR/merge/deploy and any other speaker remain excluded.
- **Extension 2026-12-07 (Milestones 8-10):** maintainer chose "Freigeben, alle drei" for the evidence-first plan: Milestone 8 tasks 38-44, Milestone 9 tasks 45-48, and Milestone 10 whose cut is presented before it starts. Each task: firmware evidence, hardware baseline before the change, re-check after. Real-device reads, writes, pairing, reboots and playback at volume 1 on the Testgerät or the Zweitgerät (backups before writes, standby at the end). mDNS (new dependency), GAP-41 (factory-fresh unit), GAP-43 (official-app surface), push/PR/merge/deploy and any other speaker remain excluded.
- **Extension 2026-12-07 (Milestone 11):** maintainer approved the revised sleep-timer plan ("Freigeben" after asking for free minutes with preset choices, a fade-out and zone timers): tasks 54-59, branch `oct-redesign`, local only. Real-device playback at volume 1, standby, volume writes and zone creation/dissolution on the Testgerät and the Zweitgerät only; zones dissolved and both speakers in standby at the end. Timers surviving an OCT restart, alarms, push/PR/merge/deploy and any other speaker remain excluded.
- **Extension 2026-12-07 (Milestone 12):** maintainer approved tasks 60-64 ("Freigeben"): server-side speaker backup, its API and UI, restore of OCT's setup files from it, re-test entry and hardware spec; branch `oct-redesign`, local only. Real-device SSH reads on the Testgerät and the Zweitgerät, writes/pairing/reboots on the Testgerät for the restore spec (backup before, byte-exact restore, volume 1, standby). Backup download, full-partition backups, restoring firmware persistence, push/PR/merge/deploy and any other speaker remain excluded.
- **Extension 2026-12-10 (Milestone 14):** maintainer approved tasks 70-74 ("Wenn das alles erledigt ist, dann können wir gerne mit Meilenstein 14 weitermachen", after the play-state follow-up and the merge of main's cleanup). Branch `oct-redesign`, local only. Real-device reads and `POST /language` (value 2) on the Testgerät and the Zweitgerät, wizard runs and reboots on the Testgerät with a backup before (volume 1, standby at the end). Language follows the OCT UI language, English as the fallback. Push/PR/merge/deploy, factory reset, BLE/AP mode live, `/name` writes, Milestone 13 (alarm, mDNS, persistent sleep timer) and any other speaker remain excluded.
- **Extension 2026-12-10 (Milestone 15, push, PR, Milestone 13, language re-test):** maintainer approved the split of the three frontend files as Milestone 15 ("Vorschlag angenommen. Als kleiner Meilenstein 15"), new Gerbera albums for DLNA presets 1 and 4 (FLAC up to 16 bit, else MP3), a push and a PR of `oct-redesign`, then Milestone 13, and the hardware re-test of the speaker language including a factory reset with Wi-Fi setup over Bluetooth if the documented way is known. Merge and deploy remain excluded.
- **Extension 2026-12-14 (Milestone 16):** maintainer approved the milestone without task 86 ("ja, Meilenstein 16 ohne 86 freigegeben"): tasks 83, 84, 85 and 87, branch `oct-redesign`, local commits, and one hardware test on the Testgerät (one preset slot, one reboot, volume 1, backup before, preset restored and standby after). Push/merge/deploy of this milestone, any other speaker, firmware work, GAP-14 and GAP-21 remain excluded.
- **Extension 2026-12-14 (closing the open points):** maintainer asked to solve the open gaps (GAP-14, GAP-21, GAP-44), task 87 and the re-test entries T48, T49, T54 and T55 ("Dann lass uns hier nur noch die besagten GAPs lösen, die Aufgabe 87 T48, T54/T55 und T49 machen"), then to get PR #719 "feat: rebuild speaker handling on firmware evidence" green; the push of `oct-redesign` was approved in the message before. Logging work follows later in its own branch.
- **Extension 2026-12-14 (hardware and CodeQL):** maintainer approved ("1, 2, 3 und 5 ja, 4 erst kurz vor dem Merge"): (1) back up the Testgerät, pair it with the test OCT, run the four reworked Cypress specs and play one internet radio and one TuneIn station at volume 1, restore it; (2) the same for the Zweitgerät, join both as a stereo pair, start presets at volume 1, restore both; (3) dismiss the CodeQL alerts 674, 675 and 676 with individual reasons; (5) T54: only the guide is adapted, the message keeps its 5 seconds. (4) Shortening the subject of `2bf3fbfb` and the force push wait until shortly before the merge.
- **Extension 2026-12-14 (gap answers, device checks and push):** maintainer answered the gap list and approved the gap fixes GAP-05/08/28/35, then "Du kannst die beiden Tests am Testgerät durchführen", the removal of the streaming token header ("Wir können gerne die Kopfzeile wieder rausnehmen") and "Pushen darfst du". The tests: back up the Testgerät, pair it with a test OCT on the development PC, restart it, about 20 s of radio at volume 1, the DLNA error test of GAP-37 with a small test server on the same PC, then restore it. New feature wishes are collected in a private plan and are not approved for implementation. Merge, deploy and any other speaker remain excluded.
