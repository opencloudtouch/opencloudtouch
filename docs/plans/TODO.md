# Next to-dos

Work that is agreed but belongs in its own branch. Each entry says why it waits and what
has to be settled first. Remove an entry when its pull request is merged.

## 1. Block Alexa and the firmware usage statistics on the speaker

**Status:** agreed in principle, separate branch.

**Why:** OCT replaces the Bose cloud by redirecting its hosts, but tells users to block
Alexa and the usage statistics in their router themselves
(`setup.wizard.step6.scopeHint`, `step9.routerBody`, GAP-21). The speaker resolves names
through `/etc/hosts` (GAP-06), so OCT can null-route these hosts with the same mechanism
it uses for the Bose hosts.

**Goal:** an opt-in wizard step "Block Alexa and usage statistics" that writes the block
entries and replaces the router hint.

**Mechanism:**

- A separate marker block (`# OCT block start` / `# OCT block end`) with
  `0.0.0.0 <host>` lines, next to the OCT redirect block, never inside it:
  `HostsService.update_oct_address` rewrites every line of the redirect block to the OCT
  address (`apps/backend/src/opencloudtouch/setup/hosts_service.py`).
- Written independently of the HTTPS-proxy decision: since re-test T93 the hosts step only
  runs when a proxy on port 443 is detected (`setup/wizard/strategy.py`).
- Cleanup, restore and verification must know the new block.

**Prerequisite:** capture the exact hosts on the test speaker (tcpdump or `logread`):
`voice.api.bose.io` (documented in `docs/ARCHITECTURE.md`), the exact AWS IoT endpoint
(no wildcards in a hosts file), and the host behind "the firmware's own usage
statistics" (unnamed so far). `statsServerUrl` is already pointed at OCT in step 5.

**Risks:** boot delay or retry and log storms (expect a fast "connection refused",
verify); hard-coded IP addresses bypass the hosts file; Alexa stops working (it most
likely already does without the Bose cloud).

**Tests:** unit tests for building, cleaning up and restoring the block and for an
address update that leaves it untouched; wizard unit and e2e tests for opt-in on and off;
a hardware spec measuring boot time and `logread` before and after, radio and presets
unaffected, byte-exact restore; a re-test guide entry.

**Open questions:** which hosts exactly; opt-in default off or on; should
`analytics.bose.com` and `telemetry.bose.com` (today redirected as optional hosts) be
null-routed instead.

## 2. Speaker clock: investigate setting the time

**Status:** dropped from the settings page (re-test T133); needs a hardware experiment
before any UI comes back.

**Why:** the settings page used to set the speaker clock with `POST /clockTime` (OCT time
or a time typed in by hand). The firmware research (opencloudtouch-research) never verified
that write (`reports/pkg-01-api.md`, "GET /clockTime"), and the real SoundTouch Portable
rejects it: the page said "saved" or "not applied" while the clock did not change. The
speaker sets its wall clock itself after boot with its own NTP client in `APServer`, which
reads `/etc/ntpservers.txt` (`reports/OCT_GAPS.md` GAP-20, `reports/pkg-04b-network-traffic.md`
Part D, G2; `reports/p2-07b-clock-time_live.md`). `reports/MODELS_FAMILY.md` (display
models) lists setting the clock time as not available over the documented API.

**Today:** OCT only reads `/clockTime` and shows the speaker's time read-only; the clock
display on/off and the 12/24 h format (`/clockDisplay`) are still written.

**Open questions:**

- Does a user time through `POST /clockDisplay` (`userEnable`, `userUtcTime`,
  `userOffsetMinute`) change `/clockTime`? Never exercised (`reports/p2-07b-clock-time_live.md`).
- Is `POST /clockTime` accepted on any model, and with which body
  (`protos/ClockTime.proto.txt`)?
- Without internet, does the speaker keep a correct time from its RTC, and what does
  `clockError` report?

**Next step:** a hardware experiment on the test speaker (with a backup of
`ClockDisplay.xml`), reading `/clockTime` before and after each write and after a reboot.
Only if a write is proven to stick does a design request for a "set time" control follow.
