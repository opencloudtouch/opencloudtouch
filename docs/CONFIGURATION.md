# Configuration Reference

OpenCloudTouch is configured via `OCT_`-prefixed environment variables (case-insensitive), read by `AppConfig` in [`apps/backend/src/opencloudtouch/core/config.py`](../apps/backend/src/opencloudtouch/core/config.py). This page documents every variable; see [README.md](../README.md#configuration) for the short version.

## Server

| Variable | Default | Description |
|----------|---------|-------------|
| `OCT_HOST` | `0.0.0.0` | API bind address |
| `OCT_PORT` | `7777` | API port |
| `OCT_LOG_LEVEL` | `INFO` | `DEBUG` \| `INFO` \| `WARNING` \| `ERROR` \| `CRITICAL` |
| `OCT_LOG_FORMAT` | `text` | `text` or `json` |
| `OCT_LOG_FILE` | unset | Optional log file path |
| `OCT_PERF_LOG` | unset | Optional file path; every device-operation timing (SSH connect, command, backup step) is appended as one JSON line, in addition to the `PERF` lines in the backend log |
| `OCT_LOG_DIR` | unset | Directory for persistent clustered log files (e.g. `/logs`); if set, each log cluster writes a `RotatingFileHandler` here |

The server runs uvicorn with the h11 HTTP protocol (`python -m opencloudtouch` does this). If you start the uvicorn CLI yourself, pass `--http h11`: the default httptools protocol lowercases response header names, and the speaker ignores the Marge `Refresh`/`Credentials` headers unless their casing is exact.

## CORS

| Variable | Default | Description |
|----------|---------|-------------|
| `OCT_CORS_ORIGINS` | localhost dev ports + `OCT_PORT` | JSON array of allowed origins. Use `["*"]` for development only. The configured `OCT_PORT` is automatically appended if not already present. |

## Mock Mode & Database

| Variable | Default | Description |
|----------|---------|-------------|
| `OCT_MOCK_MODE` | `false` | Enable mock mode (no real devices required — useful for UI development) |
| `OCT_DB_PATH` | auto | SQLite database path. Empty = auto-configured: `:memory:` when `CI=true`, `data-local/oct-test.db` in mock mode, otherwise `/data/oct.db` |

## Discovery & Device Polling

| Variable | Default | Description |
|----------|---------|-------------|
| `OCT_DISCOVERY_ENABLED` | `true` | Enable SSDP/UPnP discovery |
| `OCT_DISCOVERY_TIMEOUT` | `3` | Discovery timeout (seconds) |
| `OCT_DISCOVERY_INTERFACE` | `""` | IPv4 address of the LAN interface for SSDP search and listening; empty uses the default-route address (needed on hosts with virtual NICs such as WSL, Hyper-V or Docker) |
| `OCT_DISCOVERY_LISTEN` | `true` | Listen on UDP 1900 for the speakers' announcements to pick up new speakers and address changes; a taken port only logs a warning |
| `OCT_MANUAL_DEVICE_IPS` | `""` | Comma-separated fallback IPs, used when SSDP discovery doesn't find a device (e.g. different subnet, discovery disabled) |
| `OCT_DEVICE_POLLING_ENABLED` | `true` | Enable the periodic background alive-polling task (ping every 5 min, SSH BMX verify every 30 min, zone sync every 15 min). Disable if your devices are mostly offline and the polling noise/load is unwanted. |

## Device Ports & Station Descriptor

| Variable | Default | Description |
|----------|---------|-------------|
| `OCT_DEVICE_HTTP_PORT` | `8090` | SoundTouch device HTTP API port |
| `OCT_DEVICE_WS_PORT` | `8080` | SoundTouch device WebSocket port |
| `OCT_STATE_CACHE_MAX_AGE` | `10.0` | Max age (seconds) for WebSocket-fed state cache before falling back to an HTTP poll |
| `OCT_STATION_DESCRIPTOR_BASE_URL` | `http://localhost:7777` | Base URL OCT advertises to speakers. Only a value whose host is not a Bose name is used as given; the default (`localhost`) means "not configured". |
| `OCT_BACKEND_URL` | unset | Explicit base URL for all links OCT serves to speakers; wins over everything else. |

Speakers reach OCT under the address in the links OCT hands out. In order: `OCT_BACKEND_URL`, a configured `OCT_STATION_DESCRIPTOR_BASE_URL`, the address the speaker itself used for the request (Host header), and last the legacy name `content.api.bose.io:<port>` that older setups resolve through an `/etc/hosts` redirect. A hosts-file redirect of Bose names is therefore no longer needed; it stays only for the HTTPS reverse-proxy strategy (`hosts_only`, proxy on port 443). Old setups with a redirect keep working.

## Bug Reports & Production Safety

| Variable | Default | Description |
|----------|---------|-------------|
| `OCT_GITHUB_TOKEN` | `""` | GitHub token used to create bug-report issues from the UI (optional) |
| `OCT_GITHUB_REPO` | `""` | `owner/repo` target for bug reports (optional) |
| `OCT_ALLOW_DANGEROUS_OPERATIONS` | `false` | Allow destructive endpoints such as `DELETE /api/devices` — testing only, do not enable in production |
| `OCT_COUNT_SPEAKER_REQUESTS` | `false` | Test/measurement only: count outgoing speaker HTTP requests (port 8090) per host and minute and log one `speaker-requests` INFO line per host and minute |

## Container Entrypoint

| Variable | Default | Description |
|----------|---------|-------------|
| `OCT_SKIP_PAGE_SIZE_CHECK` | unset | Set to exactly `1` to skip the library self-test that the entrypoint runs on kernels with a 32 KB page size. Any other value keeps the self-test. Only for troubleshooting, see [Troubleshooting](TROUBLESHOOTING.md#arm-nas-with-a-32-kb-page-size). |

## Docker Build Arguments

These are **build-time** (`docker build --build-arg ...`), not runtime environment variables — set once when the image is built, baked into the image afterward.

| Build Arg | Description |
|-----------|-------------|
| `OCT_BUILD_SIGNATURE` | HMAC-SHA256 signature of the version, produced only by CI. Marks a build as "official" (`is_official_build()`, exposed as `build: "official"` on `/health`). Cannot be produced locally — self-built images are always `"community"`. |
| `OCT_VERSION` | Optional override for the reported version string. Not required for a correct version — the real `pyproject.toml` version is already baked into every image via package metadata, official or self-built. Only useful for forks that want to stamp a custom version string. Example: `docker build --build-arg OCT_VERSION=my-fork-2.0.0 ...` |

See [`deployment/README.md`](../deployment/README.md#build-arguments) for build examples.

## Also See

- [Troubleshooting](TROUBLESHOOTING.md)
- [`.env` file structure](../ENV-FILES.md) — which `.env` file to use for local dev vs. deployment
