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
