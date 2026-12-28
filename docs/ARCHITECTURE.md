# Architecture

**OpenCloudTouch** is a **modular monolith** serving as a local-network bridge between Bose SoundTouch devices and open radio services (RadioBrowser). It runs as a single Docker container with host networking.

## Why Monolith?

- Local-network appliance — no geographic scaling needed
- Single household use — no multi-tenancy
- Low complexity — 12 modules, ~5000 LOC backend
- Simple deployment — one container, one command (`docker run`)

## System Overview

```
┌──────────────────────────────────────────────────────────┐
│ Docker Container (host network)                           │
│                                                           │
│  ┌────────────────────────────────────────────────────┐  │
│  │ FastAPI Application                                 │  │
│  │                                                     │  │
│  │  Routes → Services → Repositories → SQLite          │  │
│  │                                                     │  │
│  │  External Adapters:                                 │  │
│  │  ├─ Bose Device API (bosesoundtouchapi)             │  │
│  │  ├─ SSDP Discovery (UDP multicast)                  │  │
│  │  ├─ RadioBrowser (httpx)                            │  │
│  │  └─ TuneIn (httpx, stream resolution)               │  │
│  └────────────────────────────────────────────────────┘  │
│                                                           │
│  ┌────────────────────────────────────────────────────┐  │
│  │ React SPA (pre-built static files via Starlette)    │  │
│  └────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────┘
         ↕                           ↕
   Local Network                RadioBrowser.org
   (Bose devices)
```

## Module Responsibilities

| Module | Responsibility |
|--------|---------------|
| `core` | Config, logging, exceptions, DI, repository base |
| `devices` | Discovery, sync, CRUD, health checks, capabilities |
| `presets` | Preset management (1-6 per device), device programming |
| `zones` | Multi-room zone management |
| `stereo_pairs` | Stereo pairs (LEFT/RIGHT) of two SoundTouch 10 speakers: create/repair/dissolve lifecycle, speaker group client, Marge group XML |
| `radio` | RadioBrowser search provider |
| `settings` | User settings persistence |
| `setup` | SSH/USB device configuration wizard |
| `setup/wizard/` | Step-organized subpackage (one file per wizard step under `setup/wizard/`, mixins composed in `wizard/service.py`, routers aggregated in `wizard/router.py`) |
| `bmx` | Bose Media Exchange emulation |
| `marge` | Bose cloud API emulation (XML) |
| `recents` | Recently played items |
| `swupdate` | Firmware update emulation |
| `discovery` | SSDP/UPnP + manual fallback |

## Dependency Flow

```
Routes (HTTP layer)
  ↓
Services (business logic)
  ↓
Repositories (data access via BaseRepository)
  ↓
SQLite (/data/oct.db via aiosqlite)
```

Cross-module dependencies are minimal:
- `presets` → `devices` (DeviceRepository for preset sync)
- `zones` → `devices` (DeviceRepository for zone enrichment), `stereo_pairs` (pair membership)
- `stereo_pairs` → `devices` (speaker lookup); `marge` group routes → `stereo_pairs` (speaker-initiated group calls)
- `setup` → `devices` (DeviceRepository for setup context)
- `bmx` → `devices`, `radio` (stream resolution)
- `marge` → `devices` (Bose cloud emulation)

## Design Patterns

| Pattern | Usage |
|---------|-------|
| Repository | All data access via BaseRepository subclasses |
| Adapter | External APIs (Bose, RadioBrowser, SSDP) |
| Factory | Mock/Real adapter selection based on `OCT_MOCK_MODE` |
| Dependency Injection | FastAPI `Depends()` + `app.state` |
| Strategy | RadioProvider interface with pluggable providers |
| Observer (SSE) | Streaming discovery progress to browser |

## Key Decisions

| Decision | Rationale |
|----------|-----------|
| SQLite | Single-user appliance, no concurrent write pressure, zero-config |
| FastAPI | Async-native, auto OpenAPI docs, Pydantic validation |
| Pre-built frontend | Eliminates Node.js from Docker image, solves ARM32 Rolldown issue |
| Host networking | Required for SSDP multicast discovery on local network |
| No authentication | Trusted local network only (documented in SECURITY.md) |
| `setup/wizard/step8_finalize_verify.py` stays unsplit | Holds both `finalize_device`/`verify_setup` flows (largest file in the package) because they share `_verify_sys_config` and are both driven by the same frontend component (`Step8Verification.tsx`); see #466 item 1. Renumbered from `step7_finalize_verify.py`/`Step7Verification.tsx` when #469 inserted the NTP step ahead of it. |

## Marge Emulation: Household Account

Speakers sync their account with OCT's Marge emulation (`marge/`) instead of the Bose cloud.

- **One household account.** Setup wizard step 8 (`POST /api/setup/wizard/finalize`) puts every speaker into one shared Marge account. OCT's DB gets the device → account mapping and the speaker's registered media servers (copied from its old account) *before* the speaker is written and restarted, so the first `/full` after the restart already resolves. A speaker already in the household account gets no SSH write; a failed speaker write restores the previous DB account. Presets and recents stay per device.
- **`/full` answers only the caller.** The speaker takes presets from the first `<device>` of `/full`, so the answer holds exactly the calling device. `MargeService.resolve_caller` identifies it by (1) the per-device token in the `Authorization` header, (2) else the client IP among the account's devices, (3) else HTTP 503 with an empty body: the speaker keeps its data and retries later.
- **Per-device Marge token.** Each device gets a random token (`devices.marge_token`, unique), created on first use. OCT hands it out as the `Refresh` response header on `/full` (only when the speaker did not present it) and as `Credentials` on the AddDevice 201 (`POST /streaming/account/{id}/device/`). The speaker persists it and sends it on later Marge calls. Tokens are never rotated, never expire and never cause a 401 (the firmware does not retry after a 401). Logs show only a short hash prefix. The speaker reads both headers case-sensitively, so uvicorn must run with the h11 protocol (see [Configuration](CONFIGURATION.md#server)).
- **IP update.** When the token identifies a speaker that calls from a different IP, OCT stores the new IP and logs the change.
- **Household media servers.** Media-server sources are stored per account (`media_server_sources`), so a server set up on one speaker is listed in `/full` for every speaker of the household. Each change pushes `sourcesUpdated` to all speakers of the account, which then re-read `/full`. Per speaker, `/api/dlna/native` reports `ready`, `not_enabled`, `unavailable` (listed but not ready, or speaker unreachable) or `pending` (stored for the account but not yet listed by this speaker; "Set up" registers it there now). Removing a server removes it from the account and pushes to every speaker, so it disappears on all of them; presets are never rewritten.

## One restore, or other changes, per speaker

`core/speaker_lock.py` keeps a restore and the other operations that write to a speaker's file system, store or remove its presets, change its account or restart it apart. A restore (restore wizard, server backup) holds the speaker exclusively; the other operations share it. What does not fit is refused at once with 409: `restore_already_running` while a restore runs, `speaker_change_running` for a restore while another change runs or within 180 s after a restart command (`Hold.restarting`). There is one lock per process (`app.state.speaker_lock`). The two restore services take it themselves, the routes of the other operations through `SpeakerLockDep`; steps inside a restore call the services directly. Playback, volume, speaker settings, checks and the calls that the speaker itself makes (`/marge`) take no lock. A new operation of this kind, a migration step or a background job for example, has to take it too.

## What OCT does not replace

OCT replaces the Bose servers for radio, presets, recents, media servers, multiroom and the account (see the Marge section above). The speaker keeps contacting a few outside servers that OCT neither replaces nor redirects:

- **Voice assistant (Alexa).** Host `voice.api.bose.io` and AWS IoT. Alexa on the speaker does not work through OCT.
- **The firmware's own usage statistics.**

Evidence: a socket to a public host on port 443 was seen live on a speaker; the certificate request was found by static analysis only; the request body was never captured. No effect on radio, presets, media servers, multiroom or the speaker's state was observed.

Whoever wants to stop these contacts blocks them in the router; OCT does not do that on the speaker. The setup wizard says so in the hosts step (`setup.wizard.step6.scopeHint`).

## Real-Time Architecture

Device discovery uses Server-Sent Events (SSE):

```
Browser → GET /api/discover/stream → FastAPI → SSDP multicast → Network
Browser ← event: device_found ←── FastAPI ←── device response
Browser ← event: completed ←────── FastAPI
```

## API Response Formats

| Path | Format | Audience |
|------|--------|----------|
| `/api/*` | JSON | Frontend SPA |
| `/marge/*` | XML | Bose device firmware |
| `/bmx/*` | JSON/XML | Bose device firmware |
| `/swupdate/*` | XML | Bose device firmware |

## API error format

Every `/api/*` error is an `ErrorDetail` JSON object (`core/exceptions.py`). The keys
`code`, `params` and `extra` are always present (`null` when unset); all other keys are
unchanged from the original RFC 7807-inspired format. Only a few errors carry a `code`
today (`device_not_found`, `device_unreachable`, `not_found`, `validation_error`,
`internal_error`); radio, SSH, external-service, restore and most route-level errors are
already `ErrorDetail` but have `code: null` until their domain migration (see the
error-code rollout specs).

```json
{
  "type": "validation_error",
  "title": "Invalid Request Data",
  "status": 422,
  "detail": "Request validation failed",
  "instance": "/api/mqtt/config",
  "errors": [
    {
      "field": "body.port",
      "path": "port",
      "message": "Invalid value",
      "type": "value_error",
      "code": "mqtt_invalid_port"
    }
  ],
  "code": "validation_error",
  "params": null,
  "extra": null
}
```

- `type` is the coarse category (derived from the HTTP status); `code` is the precise,
  stable identifier (`^[a-z][a-z0-9_]*$`, prefixed by domain when feature-specific, for
  example `mqtt_invalid_host`). Codes are public contract and are never renamed after release.
- `params` is a flat `{string: string}` map for message interpolation (values are coerced
  with `str()`); `extra` carries structured data the client needs (not for translation).
- `errors[].field` is the legacy dotted location (`body.port`); `errors[].path` is the same
  location without the leading `body.`/`query.`/`path.`/`header.` segment (`port`,
  `config.url`). Clients map field errors with `path`.
- Status conventions: `DomainValidationError` → 400, request-body validation → 422,
  unknown resource → 404, state conflict → 409, upstream failures → 502/503/504.
  `raise_coded` enforces this: for status ≥ 500 the given text is only logged and the
  response carries the generic text ("An unexpected error occurred. Please try again
  later."); clients show the translated `code` instead.

**Code format.** `raise_coded` and `DomainValidationError(code=…)` reject codes that do not match
`^[a-z][a-z0-9_]*$` with a `ValueError`. `extra` is passed through `jsonable_encoder`; a value
that cannot be serialised is dropped (with a warning) instead of breaking the error response.

**Raising coded errors.** Use `raise_coded(status, code, detail, *, field=None, params=None,
extra=None, title=None)` from any route or service. Pydantic validators signal a code with
`raise ValueError("code:my_code")`; the validation handler then sets `errors[].code` to
`my_code` and `message` to `"Invalid value"`. Model-level validators have no field
(`field: "body"`, `path: ""`); raise `raise_coded(422, code, ..., field="<name>")` from the
service when a field attribution is needed.

**Registry rule.** Every code is a constant in `core/error_codes.py`. A test checks the
pattern, uniqueness and that no code from the committed snapshot
(`tests/unit/core/error_codes_snapshot.txt`) was removed or renamed. Feature changes add
their constants to both.

**Never put secrets, stack traces, filesystem paths or raw exception text into `params`,
`extra` or the `detail` of a 5xx response.**

The frontend turns the response into a typed `ApiError` (`api/types.ts`) and shows
translated messages through `getApiErrorMessage` / `getFieldErrors` (`utils/apiErrors.ts`),
using the keys `errors.api.<code>` in all locales. The `bmx/` routes keep the Bose protocol
formats and are out of scope.

## Security

- Parameterized SQL queries (no injection risk)
- `defusedxml` for all XML parsing (XXE protection)
- Non-root container user
- CORS configurable origins
- RFC 7807 error responses (no internal details leaked)
- Stream URL scheme validation (SSRF mitigation)
