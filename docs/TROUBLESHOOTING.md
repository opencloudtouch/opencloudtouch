# Troubleshooting

## Common Problems

| Problem | Solution |
|---------|----------|
| Container won't start | `docker compose -f deployment/docker-compose.yml logs opencloudtouch` |
| Devices not found | Ensure `network_mode: host` and same network; use `OCT_MANUAL_DEVICE_IPS` as fallback (see [Configuration](CONFIGURATION.md#discovery--device-polling)) |
| Port 7777 in use | `OCT_PORT=8080 docker compose -f deployment/docker-compose.yml up -d` |
| Health check fails | `curl -f http://<your-host>:7777/health` from another machine, or `docker inspect --format '{{json .State.Health}}' opencloudtouch` for the last probe results — check the response and container logs for the actual error |
| Devices mostly offline, polling noise in logs | Set `OCT_DEVICE_POLLING_ENABLED=false` (see [Configuration](CONFIGURATION.md#discovery--device-polling)) |
| Speaker plays louder than the volume set before standby | Firmware behaviour, not OCT: a SoundTouch 10 (fw 27.0.6) raised volume 1 to 10 when woken from standby and after a reboot. Set the volume again once playback has started. |
| `UnicodeEncodeError: 'charmap' codec` in logs of a local Windows run | Cosmetic: the Windows console code page cannot print some log characters. Start the backend with `PYTHONIOENCODING=utf-8`. |
| "Update available" shown for a self-built image | Expected to no longer happen — self-built images report `build: "community"` on `/health` and the update check is skipped entirely for them. If you still see it, check that you're on a build that includes the fix (>= the release that closed the negative-dentry-growth issue). |
| Speakers stopped working after the OCT server IP changed | See [OCT server IP changed](#oct-server-ip-changed) for causes and recovery steps. |

## OCT server IP changed

If your speakers stop working after the OCT server IP changes, two configuration areas may be affected:

1. **DNS redirects:** During setup, OCT writes the server's IP address into each speaker's `/etc/hosts` file. If the server IP changes, the speaker continues using the old address because hostnames are resolved only once during setup.
2. **Device configuration:** The server URLs in `OverrideSdkPrivateCfg.xml` may still point to the previous OCT server.

Radio presets are a separate consideration: they are affected if `OCT_STATION_DESCRIPTOR_BASE_URL` was explicitly configured with an IP address.

**Prevention:** Assign the OCT server a stable IP address, preferably using a DHCP reservation, before configuring your speakers.

Normally leave `OCT_STATION_DESCRIPTOR_BASE_URL` unset. See [Configuration](CONFIGURATION.md#device-ports--station-descriptor).

### Recovery using the setup wizard

For most users, the recommended approach is to run the complete OCT setup wizard again for each affected speaker, using the new server address.

The wizard steps must be worked through in sequence; you cannot jump directly to the DNS step. In the current GUI, DNS is displayed as step 5 (the corresponding backend operation is Wizard Step 6). Some steps can be skipped when the wizard offers that option, for example NTP.

### Alternative: Complete recovery via API (advanced users)

Advanced users can update the affected configuration directly through the existing setup API.

**Prerequisites:**
- The OCT server is reachable from the speaker.
- SSH access to the speaker is working.
- The API is accessed from a trusted local network.

If SSH access is no longer available, repeat the full setup wizard to restore it before using the API recovery steps.

Replace the example addresses below with the actual OCT server and speaker IP addresses. The examples use the default OCT port, `7777`; adjust it if your server uses a different port.

**1. Update the DNS redirects**

```bash
curl -sS -X POST "http://<new-server-ip>:7777/api/setup/wizard/modify-hosts" \
  -H "Content-Type: application/json" \
  -d '{
    "device_ip": "<speaker-ip>",
    "target_addr": "http://<new-server-ip>:7777",
    "include_optional": true
  }'
```

This updates the OCT-managed block in `/etc/hosts`. Existing entries are replaced rather than duplicated. The `/etc/hosts` file maps hostnames to IP addresses, not ports. The server port is included in the XML configuration URLs.

**2. Update the device configuration**

```bash
curl -sS -X POST "http://<new-server-ip>:7777/api/setup/wizard/modify-config" \
  -H "Content-Type: application/json" \
  -d '{
    "device_ip": "<speaker-ip>",
    "target_addr": "http://<new-server-ip>:7777"
  }'
```

This updates the four server URLs in `OverrideSdkPrivateCfg.xml`:

- `margeServerUrl`
- `statsServerUrl`
- `swUpdateUrl`
- `bmxRegistryUrl`

**3. Reboot the speaker**

```bash
curl -sS -X POST "http://<new-server-ip>:7777/api/setup/wizard/reboot-device" \
  -H "Content-Type: application/json" \
  -d '{
    "ip": "<speaker-ip>"
  }'
```

The reboot endpoint sends the reboot command via SSH. The speaker will become temporarily unreachable while restarting. Allow sufficient time for it to boot again.

**4. Verify the configuration**

After the restart, connect to the speaker via SSH (replace `SPEAKER_IP` with its IP address) and inspect both configuration files:

```bash
ssh -o HostKeyAlgorithms=+ssh-rsa root@SPEAKER_IP
cat /etc/hosts
cat /mnt/nv/OverrideSdkPrivateCfg.xml
```

Verify that:
- The OCT-managed entries in `/etc/hosts` point to the new server IP.
- All four URLs in `OverrideSdkPrivateCfg.xml` point to the new server address and port.
- The speaker is reachable in the OCT interface.
- Radio playback works.

Repeat the procedure for every affected speaker.

**Verification:** Both recovery paths were successfully tested on a Bose SoundTouch 10 by switching between two OCT servers. All final wizard checks passed. Both configuration files were inspected directly on the speaker. Repeated execution of the hosts step produced no duplicate entries, and radio playback worked after rebooting. Other SoundTouch models were not tested.

**Security:** The `modify-hosts`, `modify-config` and `reboot-device` endpoints do not require authentication and modify the speaker's configuration or reboot the device via SSH. They must only be accessible from a trusted local network. Never expose them to the internet. See [Security – No Authentication](../.github/SECURITY.md#no-authentication).

### Repairing affected radio presets

With the default configuration, radio presets use the hostname `content.api.bose.io` rather than a fixed OCT server IP. They remain valid after an IP change once the speaker's `/etc/hosts` redirects have been updated.

If `OCT_STATION_DESCRIPTOR_BASE_URL` was explicitly configured with an IP address, affected presets contain that address. Remove or update the variable and re-save every affected preset through the OCT interface or `POST /api/presets/set`.

See [Configuration](CONFIGURATION.md#device-ports--station-descriptor) for details.

## Understanding `docker stats` memory numbers

`docker stats` MEM USAGE includes the container's kernel page cache and dentry/inode slab caches, not just the application's own memory. These caches are reclaimable by the kernel under memory pressure and are expected to grow over time — **this is not a leak**.

For the application's actual memory usage, use `rss_mb` from `GET /api/diagnostics/memory` instead — that's the number that reflects what the Python process itself is using.

To confirm reclaimable memory is behind a high `docker stats` number (diagnostic only — **not** a recommended workaround, it doesn't fix anything and the caches simply refill):

```bash
sync; echo 2 > /proc/sys/vm/drop_caches
```

If `docker stats` drops sharply after this while `rss_mb` stays unchanged, the growth was reclaimable kernel cache, not an application memory leak.

### Related diagnostics

```bash
# Dentry/inode cache state
cat /proc/sys/fs/dentry-state

# Slab allocator breakdown (look for the "dentry" row)
grep ^dentry /proc/slabinfo

# Full cgroup memory breakdown, including slab_reclaimable
docker exec <container> cat /sys/fs/cgroup/memory.stat  # cgroup v2
```

## Build & Deployment

See [`deployment/README.md`](../deployment/README.md) (Troubleshooting section) for build-specific issues (SSDP inside containers, SSH errors to a remote deploy target, cache invalidation).

## ARM NAS with a 32 KB page size

Some ARMv7 NAS kernels use 32 KB memory pages instead of the usual 4 KB. The `linux/arm/v7` image ships its libraries aligned for 64 KB, so the same image starts on 4 KB, 32 KB and 64 KB kernels. When the entrypoint detects a 32 KB page size it runs a short library self-test and logs `library self-test passed`.

### Supported platforms (by model series)

| Series | Image | Status |
|--------|-------|--------|
| Raspberry Pi 2/3 (4 KB pages) | `linux/arm/v7` | Supported; behaviour unchanged. Verified on a Raspberry Pi 2 Model B (4 KB pages, Docker 29.9.3): container healthy, no self-test in the log. |
| ARM NAS with 32 KB pages, reference device WD My Cloud EX2 Ultra (kernel 4.14) | `linux/arm/v7` | Supported; verified on Docker 19.03.8 (with the legacy seccomp profile) and Docker 29.9.3 (without a profile, needs `--allow-direct-routing`); Docker 20.10.14 worked without a profile |
| amd64 / arm64 hosts | `linux/amd64`, `linux/arm64` | Supported; unchanged |

Other NAS models are added after feedback in the discussion [NAS compatibility reports](https://github.com/opencloudtouch/opencloudtouch/discussions/637). Raspberry Pi 1 and Zero (ARMv6) are not covered.

### Docker version

- **Docker 20.10.9 or newer:** minimum for configuration-free operation on every platform. Nothing to configure. One exception on the WD My Cloud OS5 firmware: Docker 28 or newer needs the daemon option `--allow-direct-routing`, see [Starting Docker automatically after a NAS reboot](#starting-docker-automatically-after-a-nas-reboot).
- **Docker 19.03.8 up to 20.10.8** (for example the 19.03.8 that WD ships): recommended minimum for the legacy path; needs a seccomp profile, see below.
- **Docker 19.03.3 and similar early 19.03 releases:** `docker pull` fails with `mediaType in manifest should be 'application/vnd.docker.distribution.manifest.v2+json' not 'application/vnd.oci.image.manifest.v1+json'`. Importing the image with `docker load` avoids the error, see [Importing the image with `docker load`](#importing-the-image-with-docker-load). Running the container on 19.03.3 itself has not been verified.
- **Docker older than 19.03:** not supported.

On Docker older than 20.10.9 the default seccomp profile answers system calls it does not know with `EPERM` instead of `ENOSYS`. The C library of the image only falls back to the old calls on `ENOSYS`, so Python fails at `time.time()` with `OSError: [Errno 75] Value too large for defined data type`; the container log then shows that line as the self-test error. Either update Docker, or start the container with the profile [`seccomp-legacy-docker.json`](https://github.com/opencloudtouch/opencloudtouch/releases/latest/download/seccomp-legacy-docker.json) (also in the repository as [`deployment/seccomp-legacy-docker.json`](../deployment/seccomp-legacy-docker.json)):

```bash
docker run --security-opt seccomp=/path/to/seccomp-legacy-docker.json ...
```

or in a Compose file:

```yaml
security_opt:
  - seccomp=./seccomp-legacy-docker.json
```

The `docker` command-line client reads the profile file itself and sends its content to the Docker daemon, so the path only has to be valid on the machine where you run the command.

**Portainer:** a stack is deployed by Portainer's own container, and that container reads the profile file, not your NAS shell. A path that exists only on the NAS fails with "no such file or directory". Put the file where the Portainer container can see it, for example into the folder that is mounted as Portainer's `/data`, and use the path as Portainer sees it:

```yaml
services:
  opencloudtouch:
    image: ghcr.io/opencloudtouch/opencloudtouch:<version>
    network_mode: host
    security_opt:
      - seccomp=/data/seccomp-legacy-docker.json
```

The profile does not have to be mounted into the OpenCloudTouch container.

With the ready-made apps below, Portainer keeps its data in the Docker volume `portainer_data`, which lies in the app's data root (`<data root>/volumes/portainer_data/_data`). The profile file can be copied there and was used from that folder with the `docker` command-line client; deploying it as a Portainer stack from that volume was not verified.

**Docker Compose on the command line (no Portainer):** with Docker Compose v2 or newer (a single binary, for example `docker-compose-linux-armv7`), `seccomp=./seccomp-legacy-docker.json` (relative to the Compose file) and an absolute path both work on Docker 19.03.8; Compose reads the file and passes its content to the daemon. Without the `security_opt` line the container exits at once with the hint about Docker older than 20.10.9.

The profile allows all system calls by default and blocks the dangerous ones that Docker's own profile blocks (mount, ptrace, namespaces, kernel modules, and so on). It is a deny-list: it is weaker than Docker's default allow-list profile but much stronger than `seccomp=unconfined`, and it does not block dangerous system calls that newer kernels add. It also makes `clone3` answer `ENOSYS`, so that the C library falls back to `clone`, which the profile filters. Use it **only on old kernels (below 5.3)** and only on Docker older than 20.10.9; it is not needed and not recommended on Docker 20.10.9 or newer.

Maintenance: the maintainers review this profile whenever the supported Docker baseline changes.

### Importing the image with `docker load`

Use this when `docker pull` is not possible (for example on Docker 19.03.3). On a computer with a current Docker or Podman, in an empty working folder:

```bash
podman pull --platform linux/arm/v7 ghcr.io/opencloudtouch/opencloudtouch:<version>
podman save --format docker-archive -o opencloudtouch-armv7.tar ghcr.io/opencloudtouch/opencloudtouch:<version>
```

Copy `opencloudtouch-armv7.tar` to the NAS and run:

```bash
docker load -i opencloudtouch-armv7.tar
```

Then start the container with the image tag as usual, together with the seccomp profile. Use a `docker-archive`, not an OCI archive: the OCI format is the one old Docker versions cannot read.

### Starting Docker automatically after a NAS reboot

On WD My Cloud OS5 nobody starts the Docker daemon at boot: after every reboot `docker ps` fails and the containers stay down, even with `--restart unless-stopped`. Docker has to be started by a WD app, because only apps get a start script that the firmware runs at boot.

- **Ready-made apps (verified):** an unofficial build guide and script for apps that start Docker (19.03.8 or 29.9.3) and Portainer at boot, including the bundled images, is in the discussion [Docker + Portainer app for WD My Cloud OS5](https://github.com/opencloudtouch/opencloudtouch/discussions/644). Create the Portainer admin user within 5 minutes after its first start, otherwise Portainer locks itself until you restart the container. If such an app is installed but Docker or Portainer does not come up, read its start log in a browser at `http://<NAS>/<app folder name>/startup.log`.
- **Docker 19.03.x:** the app's `start.sh` must do what you would do by hand. It was verified on a My Cloud EX2 Ultra with firmware 5.x:
  1. wait until the cgroup mounts `memory`, `devices`, `cpu`, `cpuacct` and `pids` exist under `/sys/fs/cgroup` (at boot they appear a little after the apps start, so wait up to about two minutes);
  2. load the kernel modules Docker's bridge network needs from `/usr/local/modules/driver/`: `nf_nat`, `nf_nat_ipv4`, `nf_nat_masquerade_ipv4`, `xt_addrtype`, `xt_nat`, `ipt_MASQUERADE`, `iptable_nat`, `llc`, `stp`, `bridge`, `br_netfilter` (`insmod`, skip the ones already loaded);
  3. start `dockerd --data-root <folder on the data volume> --storage-driver vfs --host unix:///var/run/docker.sock --pidfile /var/run/docker.pid` in the background.

  Keep the data root on the data volume, not in the firmware partition. The `vfs` storage driver needs more disk space than `overlay2` but works on this kernel. The `stop.sh` of the app should only stop the daemon and never delete the data root.
- **Docker 28 or newer:** the same steps, plus start `dockerd` with `--allow-direct-routing`. Docker 28 adds an iptables `raw` table rule for every container, this firmware kernel has no `raw` table, and without the flag no container can start ("Unable to enable DIRECT ACCESS FILTERING"). The flag has one consequence: published ports also answer on the container address from the local network segment, as in Docker 27 and older. Verified with Docker 29.9.3 and OpenCloudTouch; it needs no seccomp profile.
- **Uninstall:** removing the app only unregisters it, so the app's `remove.sh` has to delete the data root, the Docker bridge, the mounts and the firewall rules and chains Docker created. Kernel modules and the `FORWARD` policy that Docker sets to `DROP` come back to normal only after a reboot.
- **Verify:** reboot the NAS and wait about a minute. `docker ps` should list your containers as `Up`, and the OCT web interface should open without any manual step. In the verified setup the Docker API was ready about 40 seconds after boot.

An app is also a clean place for the hook: it shows up under Apps, where you can switch it off or uninstall it.

### Troubleshooting path

1. Collect the facts: `getconf PAGE_SIZE`, `uname -a` and `docker version` (client and server).
2. Match the container log:
   - `library self-test passed`: the image works, look elsewhere (network mode, ports).
   - `library self-test failed`: the next log line is the last error Python printed, followed by the two possible causes. On Docker older than 20.10.9 the cause is its default seccomp profile: update Docker or use the profile above. On Docker 20.10.9 or newer it is not: the image cannot load its libraries on this kernel, so report the facts from step 1.
   - `docker run` or the stack fails before the container starts with `Unable to enable DIRECT ACCESS FILTERING`: Docker 28 or newer on the WD My Cloud OS5 firmware needs the daemon option `--allow-direct-routing`, see [Starting Docker automatically after a NAS reboot](#starting-docker-automatically-after-a-nas-reboot).
   - `OCT_SKIP_PAGE_SIZE_CHECK=1 is set`: the self-test was skipped on purpose, remove the variable unless you know you need it.
3. Try the fix from step 2 (Docker update or the profile) and restart the container.
4. Still failing? Open a [bug report](https://github.com/opencloudtouch/opencloudtouch/issues/new?template=bug_report.yml) and attach: the output of step 1, the full container log (`docker logs <container>`), your `docker run` or Compose settings without secrets, and the device model. Do not include tokens, passwords or personal data.

## DLNA: error 1608 / server "not available"

OCT reads the state of a media server live from the speaker. A server is **ready** when the speaker lists it as READY in its sources,
finds it on the network (`/listMediaServers`) and can browse it. It is **not available** when it is registered on the speaker but one of
these checks fails; pressing a preset of that server then fails with error 1608 (`STORED_MUSIC_SERVER_NOT_FOUND`, "temporarily
unavailable"). OCT can explain this state, it cannot fix it: the speaker has to see the server.

**Most common cause: two media servers on one host.** When two DLNA servers run on the same host IP (for example a NAS app plus a
container), both answer the speaker's network search within a few milliseconds and the speaker keeps only one of them in its table. Measured:

- Both servers on one IP, answering together: the second server was listed only 12-16 % of the time and its presets failed.
- Only one server running, or the two servers on separate IP addresses: both listed all the time, presets played.
- Both on one IP, but one server's answer delayed by about 1 second (either one): both listed all the time, presets played.

What helps (on the NAS or host, not in OCT):

1. Run **one media server per IP address**: serve all media from one server, or give the second server its own IP address. A container
   on its own address (macvlan) is reachable by the speaker, but by default not from the Docker host itself, so OCT on the same host then
   cannot browse it.
2. Or delay one server's search answers by about 1 second.

**Other causes:** the server is switched off or asleep, or it is on a different network segment than the speaker. A single failed browse
with error 1602 is usually transient; OCT retries it once.

**Removing a server that presets use:** OCT lists the preset slots that use it (read from the speaker). "Remove anyway" removes the
server and keeps the presets; pressing them then fails with a speaker error until the server is registered again or the slots are
overwritten.

## Put a speaker back on its previous account id by hand

Step 8 of the setup wizard moves every speaker into one shared account (the OCT household account, see
[Architecture](ARCHITECTURE.md)). It does this by writing the id into one file on the speaker:
`/mnt/nv/BoseApp-Persistence/1/SystemConfigurationDB.xml`. OCT has no undo button for this step, does not store the previous id and does
not keep a copy of this file next to it. OCT's own "Restore" does not put this file back either.

**Do this only if the speaker leaves OCT,** for example to use it with another server. It does not give you OCT with a separate account:

- OCT keeps the household id for the speaker in its database. A later discovery or sync does not change the speaker and does not take over
  the old id.
- OCT no longer recognises the speaker when it asks for its account after a start. It answers HTTP 503: the speaker keeps its id and its
  presets, but no longer gets presets and media servers from OCT at startup.
- Running the setup wizard again moves the speaker back into the household account.
- If you point the speaker at another server, that server must know the old id **and** this speaker. A speaker that is missing from the
  account it loads leaves the account and deletes its presets. Write your presets down first.

### 1. Open an SSH session

SSH is available if you enabled it permanently in the wizard, or while a USB stick with the file `remote_services` is plugged in and the
speaker was started with it (see [Device access](soundtouch-device-reference/30-device-access.md#enabling-remote-access)). Leave the stick
in until you are finished. There is no password; the speaker needs old SSH algorithms:

```bash
ssh -o HostKeyAlgorithms=+ssh-rsa -o KexAlgorithms=+diffie-hellman-group14-sha1 -o Ciphers=+aes128-cbc root@<speaker-ip>
```

Run the commands below in this session, and set this variable first:

```bash
F=/mnt/nv/BoseApp-Persistence/1/SystemConfigurationDB.xml
```

### 2. Before you run the wizard: make a copy

Once the wizard has moved the speaker it is too late for this step; continue with step 3.

```bash
cp $F /mnt/nv/SystemConfigurationDB.before-oct.xml && sync
md5sum $F /mnt/nv/SystemConfigurationDB.before-oct.xml
grep AccountUUID $F
```

Both checksums must be equal. Note the number in `<AccountUUID>`: this is the account id. The file can hold the speaker's encrypted server
token, so do not post it publicly.

### 3. Find the previous id

Use the first source that you have:

1. Your copy from step 2.
2. The USB stick from the wizard's backup step, if you made that backup. It holds the whole `/mnt/nv` partition, including this file. Plug
   the stick into the speaker and list the archives, then print the id from the one that was made **before** the wizard moved the speaker:

   ```bash
   ls /media/sda1/oct-backup/*-nv.tar
   tar xOf /media/sda1/oct-backup/soundtouch-<device-id>-<date>-nv.tar mnt/nv/BoseApp-Persistence/1/SystemConfigurationDB.xml | grep AccountUUID
   ```

   A backup from a later wizard run already holds the household id. Two runs on the same day write the same file name, so only the last
   one is left. `<AccountUUID />` means that the speaker had no account at that time, so there is no id to go back to.
3. If the speaker already used OCT before: old lines in the OCT log. Use a line from before the wizard run.

   ```bash
   docker logs opencloudtouch 2>&1 | grep 'Caller of account' | grep <device-id>
   ```
4. Any older output of `http://<speaker-ip>:8090/info` (`margeAccountUUID`), or the account data of the server the speaker used before.

Without one of these the previous id cannot be recovered. Do not guess one.

### 4. Write the previous id

Check that the partition is writable. If the options start with `ro`, run the second line:

```bash
grep ' /mnt/nv ' /proc/mounts
mount -o remount,rw /mnt/nv
```

**With your copy from step 2,** put the whole file back:

```bash
cp /mnt/nv/SystemConfigurationDB.before-oct.xml $F.new && mv $F.new $F && sync
```

**With only the id,** change just the number (replace `<previous-id>`, digits only):

```bash
cp $F /mnt/nv/SystemConfigurationDB.household.xml
sed -i 's#<AccountUUID>[0-9]*</AccountUUID>#<AccountUUID><previous-id></AccountUUID>#' $F && sync
```

### 5. Check the file, then restart

```bash
grep AccountUUID $F
```

The line must show the previous id. If you put your copy back, `md5sum` of both files must also be equal. Then restart at once, because
the running speaker software still uses the other id:

```bash
reboot
```

### 6. Check the result

After one to two minutes open `http://<speaker-ip>:8090/info`. `<margeAccountUUID>` must show the previous id. The speaker can come back
with a different volume than before; turn it down before you play something.

## Still stuck?

Open a [bug report](https://github.com/opencloudtouch/opencloudtouch/issues/new?template=bug_report.yml) or check [GitHub Discussions](https://github.com/opencloudtouch/opencloudtouch/discussions).
