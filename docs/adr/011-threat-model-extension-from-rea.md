# ADR-011: Threat-model extension from the Bose firmware research

- **Status:** Accepted (2026-12-02)
- **Extends** `.github/SECURITY.md` (trusted-LAN model) and ADR-004 (no authentication).

## Context

`.github/SECURITY.md` defines a trusted-LAN, no-auth model. The REA firmware research surfaced
concrete risks that the policy does not yet name. A trusted LAN does not make arbitrary device
replies, XML, URLs, firmware files or uploaded archives trustworthy.

## Decision

Keep the trusted-LAN, no-auth baseline. Add these findings and handling rules to the threat model
and carry them through the redesign:

1. **Device replies are untrusted input.** All XML parsed from the network uses `defusedxml`;
   inputs are size-bounded; URLs and redirects from devices/services are validated (scheme/host
   allowlist) to mitigate SSRF and DNS-rebinding.
2. **Secret/token redaction.** No secrets, Marge/account tokens, Wi-Fi passphrases or full
   token-bearing URLs in code, logs, error `detail`, diagnostic exports or test fixtures. Logging
   stays at a level that cannot print a passphrase (BLE/AP provisioning) or a token.
3. **Documented upstream limitations (not OCT defects, recorded for honesty and scope):**
   the speaker's PtsServer on port 80 serves `pts.dat`/`logread.dat` unauthenticated on the LAN,
   and `logread.dat` decrypts to logs containing the Marge token in clear text; the 8090 device
   API uses a bearer token; multiroom has no inter-speaker authentication. OCT must not widen this
   exposure and must redact what it collects.
4. **Device-damaging write paths (class-A) are made safe by default:** atomic same-filesystem
   writes with read-back validation, never a cross-filesystem move represented as atomic; never
   claim rollback when the physical write cannot be undone; the firmware update index must never
   offer a speaker an image it did not choose (CRC-only verification means a real image would
   flash). See `REDESIGN_PLAN.md` tasks 4/5.
5. **Least privilege for listeners.** Recovery/TFTP-style listeners stay disabled by default,
   bound to a specific interface with file allowlists and explicit shutdown; ordinary playback
   never requires recovery tools. Bounded retries, queues, memory and connection counts.
6. **Distinguish device-LAN access from external stream/provider access;** no blanket network
   rule that breaks discovery or playback.

## Consequences

- The redesign's security review checks each item per area; new network access is intentional and
  documented. No weakening of existing checks to make a test or demo pass.
- Hardware-dependent safety claims (e.g. atomic write surviving power loss) are verified only
  under a separately named hardware gate; unit tests cover the software behaviour meanwhile.
