# ADR-010: Greenfield five-module architecture, parity-driven, on Python

- **Status:** Accepted (2026-12-02)
- **Supersedes none.** Extends ADR-002 (FastAPI), ADR-004 (no auth), ADR-005 (host network), ADR-009 (speaker-as-truth).

## Context

The application grew quickly in many directions and is now architecturally hard to maintain:
responsibilities are spread across modules without clear ownership, some behaviour rests on
assumptions the Bose firmware research has since disproved (invented provider ids, SSDP-only
discovery, DB treated as authority over the speaker, recents capped at 20, non-atomic device
writes, raw device frames shaped for the browser). The maintainer wants a lean application
structured along clear responsibilities, realized as the five-area vision from the mission spec.
The maintainer is satisfied with Python and wants to keep it.

## Decision

1. **Keep the technology:** Python/FastAPI backend, React/TypeScript frontend, SQLite, single
   Docker container, host networking. No language or framework change (ADR-002 still holds).
2. **Rebuild the architecture greenfield** into five areas with explicit ownership:
   **OCT Core** (reusable, framework-free: device identity, transport, typed
   commands/observations/errors/capabilities, timeouts/retries/reconnect, state reconciliation —
   no routes/UI/deployment inside), **Device Control**, **Diagnostics** (read-only by default),
   **Recovery** (disabled by default; hardware execution separately authorized),
   **Firmware** (research-gated, no install engine). Marge and BMX stay dedicated device-facing
   contract modules; persistence stays SQLite/repository; application hosting/lifecycle stays in
   `core`/`main`.
3. **Authority rule:** the speaker is the source of truth. The DB is metadata plus a latency
   cache; every served value is flagged cache or confirmed; on disagreement the speaker wins.
4. **Parity-driven migration, not a blind rewrite:** the existing implementation, its tests and
   the 35-gap research are the parity/specification source. New code is built fresh; old code is
   frozen as reference and retired per area only after the new area proves parity and removal is
   separately authorized. The application stays usable at every checkpoint.
5. **Lean, no stub skeleton:** build only what the current vertical slice needs. Do not scaffold
   all five modules up front as stubs. New abstractions are extracted only when concrete use
   cases justify them (YAGNI).
6. **Reactive browser state over SSE, not WebSocket.** SSE already delivers reactive state with
   reconnection; browser-to-backend commands use REST. This is a deliberate departure from the
   mission spec's WebSocket wording. Two connections stay separate: device→backend (Bose
   protocol WebSocket :8080) and backend→browser (OCT's versioned SSE event contract described in
   `apps/backend/openapi.yaml`). Raw device frames are never proxied to the browser.

## Consequences

- Clear ownership and a smaller, auditable surface; the mission's class-A safety work is not
  blocked by the rebuild and is prioritised.
- Two code paths coexist during migration (new area + frozen old area); one source of truth per
  area at any time, no contradictory device/data writes. Slightly larger repo until retirement.
- Device-facing contracts (Marge/BMX/swupdate) and existing user data are preserved across the
  migration.
- Re-evaluate the SSE decision only if a concrete bidirectional requirement appears; a change
  would need a new ADR.
