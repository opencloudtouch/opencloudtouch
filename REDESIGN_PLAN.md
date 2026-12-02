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

## Exclusions (require separate, explicitly named authorization)

Any real-device read/write, SSH to real speakers, AP-mode/BLE live, firmware flashing, recovery/factory-reset execution, boot-slot changes, credential changes; **push/PR/merge/deploy**; GitHub issue/PR writes; **deletion of old code** (per-area retirement comes after proven parity and is separately authorized); custom-firmware development (Firmware area stays research-gated). Hardware verification of every class-A correction (GAP-01/02/03/04/07) is a separate named gate, not part of this grant.

## Local DoR note

No GitHub spec issue (local workflow; this approved plan is the spec-equivalent, no `gh` writes). All Milestone-1 tasks are software/mock-complete; no unmerged prerequisite blocks them. Device-facing contracts (Marge/BMX/swupdate) and existing user data are preserved.

## Maintainer approval

- [x] **Plan approved:** Implementation, necessary docs, verification, routine repairs, local staging/commits and automatic execution of the listed tasks.
- **Approved tasks:** 1, 2, 3, 4, 5, 6, 7
- **Approval branch:** `oct-redesign`
- **Basis:** maintainer chat approval 2026-12-02 ("Python, leg los" + fresh-start/Python clarification). Scope is this named Milestone-1 plan only; exclusions above are not granted.
- **Extension 2026-12-02:** maintainer chat "GAP-03 im neuen Onboarding lösen, passt so. Zwingend alle umgebauten Funktionen auf dem Testgerät verproben" grants tasks 6 and 7, including real-device reads/writes/reboots on the Testgerät only. Push/PR/merge/deploy and any other speaker remain excluded.
