/**
 * Real hardware: speaker discovery (GAP-23/25/26/27/39; re-test guide T32-T34).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Read-only on the speakers;
 * changes only the test OCT (manual IP list, one device row, both restored). Opt-in: skips
 * without CYPRESS_OCT_URL, CYPRESS_HW_DEVICE_ID, CYPRESS_HW_OTHER_DEVICE_ID and
 * CYPRESS_HW_DISCOVERY=1. The search and the announcement tests are opt-in with
 * CYPRESS_HW_MULTICAST=1: OCT then reads every speaker that answers or announces itself, so
 * run them only on a network that holds approved speakers alone. They also need inbound UDP
 * from the speakers on the OCT host (Windows firewall rule) and, on a multi-homed host, the
 * LAN address as discovery interface (the default-route address is used when unset).
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");
const testId = process.env.CYPRESS_HW_DEVICE_ID ?? "";
const otherId = process.env.CYPRESS_HW_OTHER_DEVICE_ID ?? "";
const multicast = process.env.CYPRESS_HW_MULTICAST === "1";

// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(
  !oct || !testId || !otherId || process.env.CYPRESS_HW_DISCOVERY !== "1",
  "needs CYPRESS_OCT_URL, _HW_DEVICE_ID, _HW_OTHER_DEVICE_ID and _HW_DISCOVERY=1"
);

type Row = { device_id: string; ip: string; last_seen?: string };

test("a known speaker outside the manual list is re-probed at its address", async ({ request }) => {
  const devices = async (): Promise<Row[]> => {
    const body = await (await request.get(`${oct}/api/devices`)).json();
    return body.devices ?? body;
  };
  const other = (await devices()).find((d) => d.device_id === otherId);
  expect(other, "second speaker known to the test OCT").toBeTruthy();
  const manual: string[] = (await (await request.get(`${oct}/api/settings/manual-ips`)).json()).ips;
  try {
    await request.post(`${oct}/api/settings/manual-ips`, {
      data: { ips: manual.filter((ip) => ip !== other!.ip) },
    });
    const before = other!.last_seen;
    const sync = await (await request.post(`${oct}/api/devices/sync`)).json();
    expect(sync.failed).toBe(0);
    const after = (await devices()).find((d) => d.device_id === otherId);
    expect(after?.last_seen, "probed by unicast at its stored address").not.toBe(before);
  } finally {
    await request.post(`${oct}/api/settings/manual-ips`, { data: { ips: manual } });
  }
});

test("the search finds both speakers", async ({ request }) => {
  // Reads every speaker on the LAN: skipped unless opted in.
  test.skip(!multicast, "reads every speaker on the LAN: opt-in");
  const body = await (await request.get(`${oct}/api/devices/discover`)).json();
  const ips: string[] = (body.devices ?? []).map((d: { ip: string }) => d.ip);
  const rows: Row[] = await (await request.get(`${oct}/api/devices`))
    .json()
    .then((b) => b.devices ?? b);
  for (const id of [testId, otherId]) {
    const ip = rows.find((d) => d.device_id === id)?.ip;
    expect(ips, `${id} answered the search`).toContain(ip);
  }
});

test("an announcement brings a removed speaker back without a search", async ({ request }) => {
  // Reads every speaker on the LAN: skipped unless opted in.
  test.skip(!multicast, "reads every speaker on the LAN: opt-in");
  const ids = async () =>
    ((await (await request.get(`${oct}/api/devices`)).json()).devices ?? []).map(
      (d: Row) => d.device_id
    );
  // Speakers announce every 30 s; the listener probes the unknown one and adds it again
  expect((await request.delete(`${oct}/api/devices/${otherId}`)).ok()).toBe(true);
  try {
    await expect.poll(ids, { timeout: 75000, intervals: [3000] }).toContain(otherId);
  } finally {
    if (!(await ids()).includes(otherId)) await request.post(`${oct}/api/devices/sync`);
  }
});
