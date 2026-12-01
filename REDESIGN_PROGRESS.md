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
- Next: task 4 / GAP-03 (account via setMargeAccount, firmware reboot), GAP-04, GAP-07; then task
  5, task 3.
- Nothing written to real devices, no branch switch, no push. Hardware verification of every
  class-A fix remains a separate named gate.
