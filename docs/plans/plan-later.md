# Plan (later): replace the global fetch wrapper with `apiFetch`

## Context

The reachability work (see the connection-state design) wraps `window.fetch` once in
`apps/frontend/src/main.tsx` to classify transport failures. That is the cheap, central way, but it
is implicit: the behaviour of every `fetch` call changes without the call site showing it.

This plan replaces the wrapper by an explicit client. Do it only after the reachability feature is
stable and covered by the Playwright suite, so the suite can prove the refactor changes nothing.

## Goal

One function, `apiFetch(path, init?)`, is the only way the frontend talks to the OCT API. It
- prefixes `API_BASE_URL`,
- reports every outcome to the reachability store (transport failure, 502/504 without an OCT
  error body, or any answered request),
- keeps `AbortSignal` support and throws the same errors as today (`throwIfNotOk` stays).

## Non-goals

- No change to request or response shapes, no new error types for callers.
- No retry logic in `apiFetch`; retries stay with react-query and the reachability probes.

## Steps

1. Add `apps/frontend/src/api/apiFetch.ts` with unit tests (classification table: network error,
   502/504 with and without OCT error body, 500, 503 `device_unreachable`, abort).
2. Migrate file by file, one commit per file group, each green on its own:
   `devices.ts`, `presets.ts`, `dlna.ts`, `settings.ts`, `zones.ts`, `stereoPairs.ts`,
   `alarms.ts`, `backups.ts`, `diagnostics.ts`, `restore.ts`, `setup.ts`, `wizard.ts`,
   `health.ts`, `bugReport.ts`.
3. Migrate the raw `fetch` calls outside `src/api`: `RadioSearch.tsx` (2), `StationDetail.tsx`,
   `useWizardAudit.ts` (2), `useDiscoveryStream`-related calls if any.
4. Remove the `window.fetch` wrapper from `main.tsx`.
5. Add an ESLint rule (`no-restricted-globals` for `fetch`, allowed only in `apiFetch.ts`) so new
   code cannot bypass the client.

## Risks

- Tests that mock `fetch` globally keep working only if `apiFetch` calls the global `fetch` at call
  time (not a captured reference). Keep it that way.
- Cypress `cy.intercept` matches on URL; the prefix logic must not change any URL.
- `EventSource` is not covered by `apiFetch`; the SSE hook reports to the reachability store on its
  own.

## Done when

- `grep -rn "fetch(" apps/frontend/src` finds only `apiFetch.ts`.
- Unit, Cypress and Playwright suites are green without test changes (other than mock imports).
