import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import RecentsSection, { recentStation } from "../../src/components/RecentsSection";
import type { RecentItem } from "../../src/api/devices";
import { i18next } from "../../src/i18n";

const DEVICE = "AABBCC123456";

function recent(id: number, extra: Partial<RecentItem> = {}): RecentItem {
  return {
    id,
    name: `Station ${id}`,
    source: "LOCAL_INTERNET_RADIO",
    image_url: null,
    played_at: "2026-12-01T18:30:00Z",
    playable: true,
    stream_url: `https://stream.example/${id}.mp3`,
    tunein_id: null,
    ...extra,
  };
}

describe("RecentsSection (the Recently played list)", () => {
  let answer: () => Promise<unknown>;
  const onPlay = vi.fn();
  const onSave = vi.fn();

  beforeEach(() => {
    onPlay.mockReset().mockResolvedValue(undefined);
    onSave.mockReset();
    answer = async () => ({ ok: true, status: 200, json: async () => [] });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => answer())
    );
  });

  const renderList = (props: Partial<Parameters<typeof RecentsSection>[0]> = {}) =>
    render(
      <RecentsSection
        deviceId={DEVICE}
        presets={{ 2: { station_name: "Old" } }}
        onPlay={onPlay}
        onSave={onSave}
        {...props}
      />
    );

  const withRecents = (items: RecentItem[]) => {
    answer = async () => ({ ok: true, status: 200, json: async () => items });
  };

  it("shows the ten newest playable entries, ten more on demand and the count", async () => {
    withRecents([
      recent(0, { playable: false }),
      ...Array.from({ length: 23 }, (_, i) => recent(i + 1)),
    ]);
    renderList();

    const list = await screen.findByRole("list", { name: i18next.t("device.recentsTitle") });
    expect(fetch).toHaveBeenCalledWith(`/api/devices/${DEVICE}/recents`);
    expect(within(list).getAllByRole("listitem")).toHaveLength(10);
    expect(screen.queryByText("Station 0")).toBeNull();
    const count = screen.getByText(i18next.t("device.recentsCount", { shown: 10, limit: 50 }));
    expect(count).toHaveAttribute("aria-live", "polite");
    expect(screen.getByText(i18next.t("device.recentsKeepHint", { limit: 50 }))).toBeVisible();

    const more = screen.getByRole("button", { name: i18next.t("device.recentsMore") });
    fireEvent.click(more);
    expect(within(list).getAllByRole("listitem")).toHaveLength(20);
    expect(count).toHaveTextContent(i18next.t("device.recentsCount", { shown: 20, limit: 50 }));
    fireEvent.click(more);
    expect(within(list).getAllByRole("listitem")).toHaveLength(23);
    expect(screen.queryByRole("button", { name: i18next.t("device.recentsMore") })).toBeNull();
  });

  it("says that all entries are shown at the limit of 50", async () => {
    withRecents(Array.from({ length: 50 }, (_, i) => recent(i + 1)));
    renderList();
    const more = await screen.findByRole("button", { name: i18next.t("device.recentsMore") });
    for (let i = 0; i < 4; i++) fireEvent.click(more);
    expect(
      screen.getByText(i18next.t("device.recentsCount", { shown: 50, limit: 50 }))
    ).toBeVisible();
    expect(screen.getByText(i18next.t("device.recentsAllShown"))).toBeVisible();
  });

  it("marks the playing entry with a word and drops its time", async () => {
    withRecents([recent(1), recent(2)]);
    renderList({ playingSource: "LOCAL_INTERNET_RADIO", playingName: "Station 2" });

    const play = await screen.findByRole("button", {
      name: i18next.t("browse.playLabel", { title: "Station 2" }),
    });
    expect(play.parentElement).toHaveClass("pr--playing");
    expect(within(play).getByText(i18next.t("browse.playing"))).toBeVisible();
    expect(within(play).getByText(i18next.t("device.recentsSourceRadio"))).toBeVisible();
    const other = screen.getByRole("button", {
      name: i18next.t("browse.playLabel", { title: "Station 1" }),
    });
    expect(other.parentElement).not.toHaveClass("pr--playing");
  });

  it("names the source in words and the time of each entry", async () => {
    const tenMinAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    withRecents([
      recent(1, { played_at: tenMinAgo }),
      recent(2, { source: "STORED_MUSIC", stream_url: null }),
    ]);
    renderList();

    const ago = new Intl.RelativeTimeFormat(i18next.language, {
      style: "short",
      numeric: "auto",
    }).format(-10, "minute");
    expect(
      await screen.findByText(`${i18next.t("device.recentsSourceRadio")} · ${ago}`)
    ).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(`^${i18next.t("player.source.storedMusic")} · `))
    ).toBeVisible();
  });

  it("plays a tapped entry and shows it as starting until the request returns", async () => {
    let finish = () => {};
    onPlay.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    withRecents([recent(1)]);
    renderList();

    const play = await screen.findByRole("button", {
      name: i18next.t("browse.playLabel", { title: "Station 1" }),
    });
    fireEvent.click(play);
    expect(onPlay).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    expect(play).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText(i18next.t("device.prStarting"))).toBeVisible();
    finish();
    await waitFor(() => expect(play).not.toHaveAttribute("aria-busy"));
  });

  it("does not play in a zone where the speaker follows its master", async () => {
    withRecents([recent(1)]);
    renderList({ disabled: true });

    const play = await screen.findByRole("button", {
      name: i18next.t("browse.playLabel", { title: "Station 1" }),
    });
    expect(play).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(play);
    expect(onPlay).not.toHaveBeenCalled();
  });

  it("saves a radio entry into the slot picked in the preset picker", async () => {
    withRecents([recent(1)]);
    renderList();

    fireEvent.click(
      await screen.findByRole("button", {
        name: i18next.t("browse.saveLabel", { title: "Station 1" }),
      })
    );
    const sheet = screen.getByRole("dialog", { name: i18next.t("browse.pickSlot") });
    expect(within(sheet).getByText("Old")).toBeVisible();
    fireEvent.click(
      within(sheet).getByRole("button", {
        name: new RegExp(`^${i18next.t("player.dlna.preset", { number: 2 })},`),
      })
    );
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), 2);
    expect(screen.queryByRole("dialog", { name: i18next.t("browse.pickSlot") })).toBeNull();
  });

  it("offers a save button for a playable media library entry", async () => {
    withRecents([recent(1, { source: "STORED_MUSIC", stream_url: null, playable: true })]);
    renderList();

    fireEvent.click(
      await screen.findByRole("button", {
        name: i18next.t("browse.saveLabel", { title: "Station 1" }),
      })
    );
    const sheet = screen.getByRole("dialog", { name: i18next.t("browse.pickSlot") });
    fireEvent.click(
      within(sheet).getByRole("button", {
        name: new RegExp(`^${i18next.t("player.dlna.preset", { number: 3 })},`),
      })
    );
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1, source: "STORED_MUSIC" }),
      3
    );
  });

  it("explains an empty list", async () => {
    renderList();
    expect(await screen.findByText(i18next.t("device.recentsEmpty"))).toBeVisible();
    expect(screen.getByText(i18next.t("device.recentsEmptyHint"))).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says when the list could not be loaded and loads it again on Retry", async () => {
    answer = async () => ({ ok: false, status: 500, json: async () => ({}) });
    renderList();

    expect(await screen.findByText(i18next.t("device.recentsLoadFailed"))).toBeVisible();
    expect(screen.getByText(i18next.t("device.recentsLoadFailedText"))).toBeVisible();
    withRecents([recent(1)]);
    fireEvent.click(screen.getByRole("button", { name: i18next.t("common.retry") }));
    expect(await screen.findByText("Station 1")).toBeVisible();
  });

  it("loads the list again when another item plays", async () => {
    const { rerender } = renderList();
    await screen.findByText(i18next.t("device.recentsEmpty"));
    withRecents([recent(1)]);
    rerender(
      <RecentsSection
        deviceId={DEVICE}
        playingSource="LOCAL_INTERNET_RADIO"
        playingName="Station 1"
        presets={{}}
        onPlay={onPlay}
        onSave={onSave}
      />
    );
    expect(await screen.findByText("Station 1")).toBeVisible();
  });
});

describe("recentStation", () => {
  it("turns a stream recent into a stream URL station", () => {
    const station = recentStation(recent(1, { image_url: "https://logo.example/a.png" }));
    expect(station).toMatchObject({
      name: "Station 1",
      url: "https://stream.example/1.mp3",
      favicon: "https://logo.example/a.png",
    });
    expect(station.stationuuid).toMatch(/^manual-/);
  });

  it("keeps the TuneIn id of a TuneIn recent", () => {
    expect(recentStation(recent(1, { stream_url: null, tunein_id: "s1234" }))).toMatchObject({
      stationuuid: "s1234",
      url: "",
    });
  });
});
