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
- [doing] Task 1: durable artifacts + ADR-010 (architecture) + ADR-011 (threat-model extension).
- Next ready task: 2 (oct_core seam + typed DeviceIdentity), then 3 (first vertical slice);
  4/5 (legacy safety patch, software-only) can proceed independently if 2/3 block.
- Nothing written to real devices, no branch switch, no push. Hardware verification of every
  class-A fix remains a separate named gate.
