# Firmware feasibility (OCT Firmware area)

Status: research result, 2026-12-05. Scope: SoundTouch 10 ("rhino", SM2 board), firmware
27.0.6.46330. Other models are **not examined** for anything in this document.

**Conclusion: feasibility of a custom firmware is not established. No production firmware
function is authorised.** The Linux-level update path has no cryptographic signature (static
evidence), but no modified image has ever been flashed, the in-field slot rule and the SoC's
secure-boot state are unknown, and there is no reproducible build. OCT keeps the Firmware area as
gated research; Recovery (`/recovery/emergency`) stays limited to documenting the verified USB
recovery with an unmodified Bose image.

Sources: the local REA research corpus (not part of this repository): package 10 (update),
package 12 (boot and recovery), package 15 (hardware), package 9 (crypto), `RECOVERY.md`,
`UNVERIFIED_FACTS.md` and the "Firmware security notes" in `OCT_GAPS.md`. No firmware payloads,
keys or binaries are part of this repository, and none may be added (see section 5).

## 1. Evidence classes

| Class | Meaning |
|---|---|
| verified live | observed on an identified unit (model, firmware, date) |
| static | read from the shipped firmware (decompile, strings, configuration, the real `Update.stu`) |
| hypothesis | reasoning or generalisation; could be wrong |
| unknown | not examined or not measurable without a risky action |

## 2. Evidence inventory

### 2.1 Update path and image format

| Claim | Class | Notes |
|---|---|---|
| `Update.stu` container layout: top header, four modules (installer, kernel `linuxPatched`, rootfs `ubi.img`, U-Boot + MLO) | verified (real file) | decoded from the real 27.0.6 image, read-only |
| Image integrity = CRC32 per section and container, plus a version/board guard ("not valid for SM2/SCM board") | static | `SoftwareUpdateCRC32` in every update binary; U-Boot `sweup` CRC messages |
| No signature, key or certificate takes part in deciding whether an image is flashed | static | exhaustive string/binary search; the only certificates are the HTTPS CA bundle |
| A modified `Update.stu` with recomputed CRCs **is accepted** by the speaker | **hypothesis** | follows from the static result, but was never tried. The research text calls it "definitive"; this document does not, because static analysis cannot rule out a check that was missed or one enforced below Linux |
| The flash path streams through a FIFO straight to NAND, no staging copy | static | `ARMUpdate` decompile |
| The speaker polls the update index on its own | unknown | not seen at boot; the check appears to be app/CLI-triggered |

### 2.2 Boot chain and slots

| Claim | Class | Notes |
|---|---|---|
| Boot chain: AM335x mask ROM, MLO/SPL, U-Boot 2014.07 (Bose build 2017), kernel 3.14.43, read-only UBIFS rootfs, SysV init, shepherdd, BoseApp | verified live + static | `fw_printenv`, `/proc/cmdline`, rootfs |
| Two kernel slots (mtd6/7) and two rootfs slots (mtd8 "Ping", mtd9 "Pong"); user data only on `/mnt/nv` (mtd10) | verified live | partition map read on the test speaker |
| `bootcmd` always runs the Ping path; the "boot next" flag lives in the kernel image name (`Linux`/`Linem`/`Linub`/`Linnb`), no slot variable in the environment | verified live + static | |
| Which slot an in-field update writes (inactive slot vs. Ping plus boot-next) | **unknown** | decompile incomplete; needed before any claim about A/B safety |
| Automatic rollback after a bad image (boot counter) | unknown, likely absent | no boot counter in the environment |
| Secure boot at the SoC (signed MLO, e-fuses; GP vs. HS device) | **unknown** | cannot be read non-destructively; matters for replacing MLO/U-Boot, not for kernel/rootfs |

### 2.3 Recovery routes

| Claim | Class | Notes |
|---|---|---|
| USB `sweup` at power-on (Vol- + Preset 4 = keep `/mnt/nv`, Vol- + Preset 1 = wipe) re-flashes from a FAT32 stick with an **unmodified** Bose `Update.stu` | verified live (2026-11-24, one bricked SoundTouch 10) | the only proven route back |
| `sweup` writes **both** slots (not A/B-safe) and, in the key-combination variants, U-Boot and MLO too | static | a bad image flashed this way removes the fallback |
| UART3 console (115200 8N1) gives a U-Boot prompt and can boot the other slot | static + verified env | needs opening the case |
| AM335x ROM USB download as last resort when MLO/U-Boot are dead | hypothesis | never performed |
| `/mnt/nv/rc.local` runs as root before BoseApp | static | a persistence and code-execution hook, not an update route |

## 3. Barriers

1. **No proof of acceptance.** The core premise (a modified image flashes and boots) rests on
   static analysis only. Until a modified image has been flashed and booted on a sacrificial unit,
   every downstream claim is speculative.
2. **Recovery depends on an unmodified Bose image.** The verified route back needs the original
   `Update.stu`. Bose's download host may disappear; the image itself is proprietary (section 5).
   Anyone experimenting must keep their own copy of the matching image first.
3. **No A/B safety for experiments.** `sweup` overwrites both slots; the in-field slot rule is
   unknown. A failed experimental image can leave no bootable slot, with only UART or the
   (unproven) ROM USB download left.
4. **Boot-loader changes are blocked by an unknown.** The secure-boot state is unknown, so
   replacing MLO/U-Boot could permanently brick a unit. Kernel/rootfs changes do not depend on it.
5. **No reproducible build.** There is no known toolchain, kernel configuration or board support
   for the Bose rootfs; BoseApp and the other daemons are proprietary binaries that a community
   image could only re-use, not rebuild.
6. **Model scope.** Everything above is for the SoundTouch 10 (SM2). The `scm` models (Portable)
   and others differ in board and update modules; nothing transfers without its own evidence.

## 4. Future research plan (bounded, not authorised)

Starts only with a separately approved plan that names a **sacrificial device** (never the test
speaker or a production unit) and the maintainer's acceptance that it may be lost.

| Step | Goal | Action | Stop condition |
|---|---|---|---|
| R1 | Recovery readiness | Keep the unit's matching original `Update.stu` (SHA-256 recorded, outside the repository); prove the USB route on this unit with the unmodified image; attach UART | the unmodified recovery does not work: stop, nothing else is attempted |
| R2 | Acceptance proof | Rebuild the original image with one harmless rootfs change (a text file), recompute CRCs, flash via `sweup` preserve | the unit does not boot or rejects the image: recover (R1), record the result, stop |
| R3 | Slot rule | Decompile the in-field slot writer; observe one in-field update of an unmodified image on the sacrificial unit | unclear result: no in-field route is used later |
| R4 | Build feasibility | Find whether kernel and rootfs can be rebuilt reproducibly with the GPL sources and the proprietary binaries kept as-is | not reproducible: the research ends with "feasibility not established" |

Not part of any step: MLO/U-Boot replacement, e-fuse access, distribution of images, any use on
units other than the named sacrificial device, any product UI for flashing.

## 5. Licence and redistribution limits

- Bose firmware images, BoseApp and the other proprietary daemons must **not** be committed,
  redistributed or downloaded by OCT. A future workflow could only operate on an image the owner
  supplies for their own unit.
- The Linux kernel and U-Boot are GPL; a speaker ships `licenses.pdf/.txt` under `/opt/Bose/html`.
  Which sources Bose published, and whether a modified image may be shared, needs a legal review
  before any distribution. This document is not legal advice.
- Research artifacts with firmware content (decompiles, dumps, keys, captures) stay in the local
  research corpus, outside this repository.

## 6. What this means for OCT today

- No firmware build, flash or upload function in OCT. The update index stays pinned to the
  device's own version (GAP-07), so a speaker never flashes something the owner did not choose.
- Recovery documents the verified USB route with an unmodified image only (`/recovery/emergency`).
- Diagnostics may report the firmware version and slot evidence read-only; it must not claim that a
  custom firmware is possible or supported.
