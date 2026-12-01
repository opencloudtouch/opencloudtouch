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
- Next ready task: 3 (first vertical slice); 4/5 (legacy safety patch) independent.
- Nothing written to real devices, no branch switch, no push. Hardware verification of every
  class-A fix remains a separate named gate.
