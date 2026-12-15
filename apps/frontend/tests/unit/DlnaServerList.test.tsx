import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import DlnaServerList from "../../src/components/dlna/DlnaServerList";
import { ApiError } from "../../src/api/types";
import * as api from "../../src/api/dlna";
import { nativeServersQuery } from "../../src/hooks/useDlna";
import { i18next as i18n } from "../../src/i18n";

vi.mock("../../src/api/dlna");

const native = (
  server_id: string,
  name: string,
  state: api.NativeServer["state"],
  host: string | null = "10.0.0.5",
  discovered = true
): api.NativeServer => ({ server_id, name, state, discovered, host });

const list = (
  servers: api.NativeServer[],
  migration_reason: string | null = null
): api.NativeServerList => ({
  servers,
  migration_failed: migration_reason !== null,
  migration_reason,
});

function setup(
  onOpenServer = vi.fn(),
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
) {
  const view = render(
    <QueryClientProvider client={client}>
      <DlnaServerList deviceId="dev1" onOpenServer={onOpenServer} />
    </QueryClientProvider>
  );
  return Object.assign(onOpenServer, { client, unmount: view.unmount });
}

/** Mocks the quick (discover=false) and the full list with promises the test settles. */
function deferred() {
  const calls: {
    discover: boolean | undefined;
    resolve: (v: api.NativeServerList) => void;
    reject: (e: Error) => void;
  }[] = [];
  vi.mocked(api.getNativeServers).mockImplementation(
    (_id, _signal, discover) =>
      new Promise((resolve, reject) => calls.push({ discover, resolve, reject }))
  );
  const pending = (discover: boolean) => calls.filter((c) => c.discover === discover);
  return { calls, pending };
}

describe("DlnaServerList", () => {
  beforeEach(() => vi.resetAllMocks());

  it("renders ready, not-set-up and not-available states", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(
      list([
        native("a", "Alpha", "ready", "10.0.0.1"),
        native("b", "Beta", "not_enabled", "10.0.0.2"),
        native("c", "Gamma", "unavailable", "10.0.0.3"),
      ])
    );
    const onOpen = setup();
    expect(await screen.findByText("Ready")).toBeInTheDocument();
    expect(screen.getByText("Not set up")).toBeInTheDocument();
    expect(screen.getByText("Not available")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set up Beta" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Remove Gamma" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove Gamma" })).toHaveClass("btn-danger-outline");
    await userEvent.click(screen.getByRole("button", { name: "Open Alpha" }));
    expect(onOpen).toHaveBeenCalledWith("a", "Alpha");
  });

  it("shows each state as a tag with icon and short word, the host, and the long text below", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(
      list([
        native("a", "Alpha", "ready", "10.0.0.1"),
        native("b", "Beta", "not_enabled", "10.0.0.2"),
        native("c", "Gamma", "unavailable", "10.0.0.3"),
        native("d", "Delta", "pending", null),
      ])
    );
    setup();
    await screen.findByText("Alpha");
    const tag = (name: string) => {
      const row = screen.getByText(name).closest("li") as HTMLElement;
      return row.querySelector(".ui-badge") as HTMLElement;
    };
    const expectTag = (name: string, tone: string | null, word: string) => {
      const el = tag(name);
      expect(el).toHaveTextContent(new RegExp(`^${word}$`));
      expect(el.querySelector(".ui-badge-icon")).toHaveAttribute("aria-hidden", "true");
      expect(el.querySelector("svg")).not.toBeNull();
      if (tone) expect(el).toHaveClass(`ui-badge--${tone}`);
    };
    expectTag("Alpha", "success", "Ready");
    expectTag("Beta", null, "Not set up");
    expectTag("Gamma", "danger", "Not available");
    expectTag("Delta", "warning", i18n.t("dlna.servers.pending"));
    // The explanation is a description beside the name, never the tag itself.
    const pendingText = i18n.t("dlna.servers.pendingRestart");
    expect(tag("Delta")).not.toHaveTextContent(pendingText);
    expect(screen.getByText(pendingText)).toHaveClass("dsl-hint");
    expect(screen.getByText(i18n.t("dlna.servers.unavailableHint"))).toHaveClass("dsl-hint");
    // The address shows in mono; a server without one shows none.
    expect(screen.getByText("10.0.0.1")).toHaveClass("ui-mono");
    expect(screen.getByText("Delta").closest("li")?.querySelector(".dsl-host")).toBeNull();
  });

  it("gives the row actions no primary emphasis: one primary per view, not one per row", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(
      list([native("a", "Alpha", "ready"), native("b", "Beta", "not_enabled")])
    );
    setup();
    const open = await screen.findByRole("button", { name: "Open Alpha" });
    expect(open).toHaveClass("btn-secondary");
    expect(screen.getByRole("button", { name: "Set up Beta" })).toHaveClass("btn-secondary");
    expect(document.querySelectorAll(".dsl-row .btn-primary")).toHaveLength(0);
  });

  it("leaves out servers the user hid in the settings and says how many", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(
      list([
        native("a", "Alpha", "ready", "10.0.0.1"),
        native("UUID-B", "Fritzbox", "not_enabled", "10.0.0.2"),
      ])
    );
    vi.mocked(api.getSearchSettings).mockResolvedValue([
      { server_id: "uuid-b", hidden: true } as api.DlnaSearchSetting,
    ]);
    setup();
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Fritzbox")).toBeNull());
    expect(screen.getByText("Hidden media servers: 1")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Show in settings" })).toHaveAttribute(
      "href",
      "/settings#st-dlna-title"
    );
  });

  it("shows no hidden note when nothing is hidden", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(
      list([native("a", "Alpha", "ready", "10.0.0.1")])
    );
    vi.mocked(api.getSearchSettings).mockResolvedValue([]);
    setup();
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByText(/Hidden media servers/)).toBeNull();
  });

  it("opening a server whose search probe failed keeps it to the folder filter", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(
      list([
        { ...native("a", "Alpha", "ready", "10.0.0.1"), search: false },
        { ...native("b", "Beta", "ready", "10.0.0.2"), search: true },
        { ...native("c", "Gamma", "ready", "10.0.0.3"), search: null },
      ])
    );
    const onOpen = setup();
    for (const name of ["Alpha", "Beta", "Gamma"]) {
      await userEvent.click(await screen.findByRole("button", { name: `Open ${name}` }));
    }
    expect(onOpen).toHaveBeenCalledWith("a", "Alpha");
    // The verdict DlnaBrowser reads (useDlnaNoSearch); unprobed servers learn it on a search.
    expect(onOpen.client.getQueryData(["dlna", "noSearch", "a"])).toBe(true);
    expect(onOpen.client.getQueryData(["dlna", "noSearch", "b"])).toBeUndefined();
    expect(onOpen.client.getQueryData(["dlna", "noSearch", "c"])).toBeUndefined();
  });

  it("the dialog's prefetched quick list marks servers whose search probe failed", async () => {
    // The edit path opens the browser without this list; the prefetch must carry the verdict.
    vi.mocked(api.getNativeServers).mockResolvedValue(
      list([
        { ...native("a", "Alpha", "ready"), search: false },
        { ...native("b", "Beta", "ready"), search: true },
      ])
    );
    const client = new QueryClient();
    await client.prefetchQuery(nativeServersQuery("dev1", false));
    expect(client.getQueryData(["dlna", "noSearch", "a"])).toBe(true);
    expect(client.getQueryData(["dlna", "noSearch", "b"])).toBeUndefined();
  });

  it("stores the search status of a list and lets it replace an earlier runtime verdict", async () => {
    const search_status = {
      state: "ok" as const,
      enabled: true,
      user_choice: null,
      probed_at: null,
      error_code: null,
      failed_at: null,
      timeout_seconds: 3,
    };
    vi.mocked(api.getNativeServers).mockResolvedValue(
      list([{ ...native("a", "Alpha", "ready"), search: true, search_status }])
    );
    const client = new QueryClient();
    client.setQueryData(["dlna", "noSearch", "a"], true);
    await client.prefetchQuery(nativeServersQuery("dev1", false));
    expect(client.getQueryData(["dlna", "searchStatus", "a"])).toEqual(search_status);
    expect(client.getQueryData(["dlna", "noSearch", "a"])).toBe(false);
  });

  it("registered but undiscovered server is listed as not available and removable", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(
      list([native("uuid:x", "uuid:x", "unavailable", null, false)])
    );
    setup();
    expect(await screen.findByText("uuid:x")).toBeInTheDocument();
    expect(await screen.findByText("Not available")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open uuid:x" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove uuid:x" })).toBeInTheDocument();
  });

  it("undiscovered but speaker-ready server shows Ready and stays removable", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(
      list([native("uuid:y", "uuid:y", "ready", null, false)])
    );
    setup();
    expect(await screen.findByText("Ready")).toBeInTheDocument();
    expect(screen.queryByText("Not available")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open uuid:y" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove uuid:y" })).toBeInTheDocument();
  });

  it("an undiscovered server is still searched for and only removable once the search ends", async () => {
    let finish: (value: api.NativeServerList) => void = () => {};
    const gerbera = native("g", "Gerbera", "ready", null, false);
    vi.mocked(api.getNativeServers).mockImplementation((_id, _signal, discover) =>
      discover === false
        ? Promise.resolve(list([gerbera]))
        : new Promise((resolve) => (finish = resolve))
    );
    setup();
    expect(await screen.findByText("Searching …")).toBeInTheDocument();
    expect(screen.queryByText("Ready")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove Gerbera" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Gerbera" })).not.toBeInTheDocument();

    finish(list([gerbera]));
    expect(await screen.findByRole("button", { name: "Remove Gerbera" })).toBeInTheDocument();
    expect(screen.queryByText("Searching …")).not.toBeInTheDocument();
  });

  it("an undiscovered server found by the search becomes openable", async () => {
    let finish: (value: api.NativeServerList) => void = () => {};
    vi.mocked(api.getNativeServers).mockImplementation((_id, _signal, discover) =>
      discover === false
        ? Promise.resolve(list([native("g", "Gerbera", "ready", null, false)]))
        : new Promise((resolve) => (finish = resolve))
    );
    setup();
    expect(await screen.findByText("Searching …")).toBeInTheDocument();

    finish(list([native("g", "Gerbera", "ready")]));
    expect(await screen.findByRole("button", { name: "Open Gerbera" })).toBeInTheDocument();
    // Ready: removable for the whole household (14.D).
    expect(screen.getByRole("button", { name: "Remove Gerbera" })).toBeInTheDocument();
  });

  it("enable calls the API and refreshes the list", async () => {
    let enabled = false;
    vi.mocked(api.getNativeServers).mockImplementation(async () =>
      list([native("b", "Beta", enabled ? "ready" : "not_enabled")])
    );
    vi.mocked(api.enableNativeServer).mockImplementation(async () => {
      enabled = true;
      return native("b", "Beta", "ready");
    });
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Set up Beta" }));
    expect(api.enableNativeServer).toHaveBeenCalledWith("dev1", "b");
    expect(await screen.findByText("Ready")).toBeInTheDocument();
    expect(
      screen.getByText("Beta is set up. Open the server to choose a folder or title.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Beta" })).toHaveTextContent("Open");
  });

  it("a household server not yet on this speaker says so and can be set up here now", async () => {
    let enabled = false;
    vi.mocked(api.getNativeServers).mockImplementation(async () =>
      list([native("b", "Beta", enabled ? "ready" : "pending")])
    );
    vi.mocked(api.enableNativeServer).mockImplementation(async () => {
      enabled = true;
      return native("b", "Beta", "ready");
    });
    setup();
    expect(
      await screen.findByText(
        "Becomes available once this speaker is reachable again, or set it up here now."
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove Beta" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Set up Beta" }));
    expect(api.enableNativeServer).toHaveBeenCalledWith("dev1", "b");
    expect(await screen.findByText("Ready")).toBeInTheDocument();
  });

  it("enable that ends unavailable shows the not-available hint", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(list([native("b", "Beta", "not_enabled")]));
    vi.mocked(api.enableNativeServer).mockResolvedValue(native("b", "Beta", "unavailable"));
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Set up Beta" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Beta is not available");
  });

  it("failed enable shows an alert", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(list([native("b", "Beta", "not_enabled")]));
    vi.mocked(api.enableNativeServer).mockRejectedValue(new Error("boom"));
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Set up Beta" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Beta could not be set up");
  });

  it("enable without a speaker account explains the missing setup", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(list([native("b", "Beta", "not_enabled")]));
    vi.mocked(api.enableNativeServer).mockRejectedValue(
      new ApiError("x", { status: 409, code: "dlna_speaker_no_account" })
    );
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Set up Beta" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Beta could not be set up: the speaker has no OpenCloudTouch account yet."
    );
  });

  it("migration failure shows the reason and disables enable", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(
      list([native("b", "Beta", "not_enabled")], "step 1 failed")
    );
    setup();
    expect(await screen.findByRole("alert")).toHaveTextContent("step 1 failed");
    expect(screen.getByRole("button", { name: "Set up Beta" })).toBeDisabled();
  });

  it("two servers on one host show the hint", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(
      list([native("a", "Alpha", "ready"), native("b", "Beta", "ready")])
    );
    setup();
    expect(await screen.findByText(/one server per IP/i)).toBeInTheDocument();
  });

  it("no hint for servers on different hosts", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(
      list([
        native("a", "Alpha", "ready", "10.0.0.5"),
        native("b", "Beta", "ready", "10.0.0.6"),
        native("c", "Gone", "unavailable", null, false),
        native("d", "Gone2", "unavailable", null, false),
      ])
    );
    setup();
    await screen.findByText("Alpha");
    expect(screen.queryByText(/one server per IP/i)).not.toBeInTheDocument();
  });

  it("empty state offers a rescan", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(list([]));
    setup();
    expect(await screen.findByText("No media servers found")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Rescan" }));
    // Quick and full list on mount, then the rescan of the full list.
    await waitFor(() => expect(api.getNativeServers).toHaveBeenCalledTimes(3));
  });

  it("error state shows an alert with retry", async () => {
    let fail = true;
    vi.mocked(api.getNativeServers).mockImplementation(async () => {
      if (fail) throw new Error("x");
      return list([]);
    });
    setup();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No media servers found")).toBeInTheDocument();
  });

  it("a retried load keeps the focus on Retry and then hands it to the list", async () => {
    let fail = true;
    let answer: (v: api.NativeServerList) => void = () => {};
    vi.mocked(api.getNativeServers).mockImplementation((_id, _signal, discover) => {
      if (fail) return Promise.reject(new Error("x"));
      if (discover === false) return Promise.resolve(list([]));
      return new Promise((r) => (answer = r));
    });
    setup();
    const retry = await screen.findByRole("button", { name: "Retry" });
    fail = false;
    await userEvent.click(retry);
    // While it runs the pressed button stays, busy and focused.
    expect(retry).toBeInTheDocument();
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute("aria-busy", "true");
    expect(retry).toHaveAttribute("aria-disabled", "true");
    answer(list([native("a", "Alpha", "ready")]));
    const open = await screen.findByRole("button", { name: "Open Alpha" });
    await waitFor(() => expect(open).toHaveFocus());
  });

  it("a retried load that fails again keeps the focus on Retry", async () => {
    vi.mocked(api.getNativeServers).mockRejectedValue(new Error("x"));
    setup();
    const retry = await screen.findByRole("button", { name: "Retry" });
    await userEvent.click(retry);
    await waitFor(() => expect(retry).not.toHaveAttribute("aria-busy"));
    expect(retry).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("Media servers could not be loaded");
  });

  it("shows the known servers at once, ready first, while the search runs", async () => {
    let finish: (value: api.NativeServerList) => void = () => {};
    vi.mocked(api.getNativeServers).mockImplementation((_id, _signal, discover) =>
      discover === false
        ? Promise.resolve(
            list([native("b", "Beta", "not_enabled", "10.0.0.2"), native("a", "Alpha", "ready")])
          )
        : new Promise((resolve) => (finish = resolve))
    );
    setup();
    expect(await screen.findByText(/Searching for more media servers/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveAttribute("aria-live", "polite");
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringContaining("Alpha"),
      expect.stringContaining("Beta"),
    ]);

    finish(list([native("a", "Alpha", "ready"), native("n", "New", "not_enabled", "10.0.0.9")]));
    expect(await screen.findByText("New")).toBeInTheDocument();
    expect(screen.queryByText("Beta")).not.toBeInTheDocument();
    expect(screen.queryByText("Searching for more media servers …")).not.toBeInTheDocument();
  });

  it("a failed search keeps the known servers and offers a retry", async () => {
    let fail = true;
    vi.mocked(api.getNativeServers).mockImplementation(async (_id, _signal, discover) => {
      if (discover !== false && fail) throw new Error("x");
      return list([
        native(discover === false ? "a" : "n", discover === false ? "Alpha" : "New", "ready"),
      ]);
    });
    setup();
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
    expect(
      await screen.findByText("The search for more media servers failed.")
    ).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("New")).toBeInTheDocument();
  });

  it("offline speaker shows the offline banner", async () => {
    vi.mocked(api.getNativeServers).mockRejectedValue(
      new ApiError("x", { status: 503, code: "device_unreachable" })
    );
    setup();
    expect(await screen.findByTestId("device-offline-banner")).toBeInTheDocument();
  });

  it("rows are keyboard operable with accessible names", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(list([native("b", "Beta", "not_enabled")]));
    vi.mocked(api.enableNativeServer).mockResolvedValue(native("b", "Beta", "ready"));
    setup();
    const btn = await screen.findByRole("button", { name: "Set up Beta" });
    btn.focus();
    await userEvent.keyboard("{Enter}");
    expect(api.enableNativeServer).toHaveBeenCalled();
    expect(screen.getByRole("list")).toBeInTheDocument();
  });

  it("remove opens the confirm dialog", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(list([native("c", "Gamma", "unavailable")]));
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Remove Gamma" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Remove Gamma?");
  });

  it("a ready household server can be removed for every speaker, presets kept", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue(list([native("a", "Alpha", "ready")]));
    setup();
    expect(await screen.findByRole("button", { name: "Open Alpha" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove Alpha" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("Remove Alpha?");
    expect(dialog).toHaveTextContent(/all speakers/i);
    expect(dialog).toHaveTextContent(/presets stay/i);
  });
  it("starts the full search only after the quick list has settled", async () => {
    const { calls, pending } = deferred();
    setup();
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.discover).toBe(false);
    pending(false)[0]?.resolve(list([native("a", "Alpha", "ready")]));
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
    await waitFor(() => expect(pending(true)).toHaveLength(1));
  });

  it("shows the last list at once when opened again and keeps the search row while it refreshes", async () => {
    const { pending } = deferred();
    const first = setup();
    await waitFor(() => expect(pending(false)).toHaveLength(1));
    pending(false)[0]?.resolve(list([native("a", "Alpha", "ready")]));
    await waitFor(() => expect(pending(true)).toHaveLength(1));
    pending(true)[0]?.resolve(
      list([native("a", "Alpha", "ready"), native("n", "New", "not_enabled", "10.0.0.9")])
    );
    expect(await screen.findByText("New")).toBeInTheDocument();
    expect(screen.queryByText(/Searching for more media servers/)).not.toBeInTheDocument();
    first.unmount();

    setup(vi.fn(), first.client);
    // At 0 ms: the cached full list, no loading state.
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("New")).toBeInTheDocument();
    expect(screen.queryByText("Loading media servers")).not.toBeInTheDocument();
    expect(screen.getByText(/Searching for more media servers/)).toBeInTheDocument();

    // The quick list refreshes the known entries, the full search stays pending meanwhile.
    await waitFor(() => expect(pending(false)).toHaveLength(2));
    expect(pending(true)).toHaveLength(1);
    pending(false)[1]?.resolve(list([native("a", "Alpha", "not_enabled")]));
    expect(await screen.findByRole("button", { name: "Set up Alpha" })).toBeInTheDocument();
    expect(screen.getByText("New")).toBeInTheDocument();
    await waitFor(() => expect(pending(true)).toHaveLength(2));
    expect(screen.getByText(/Searching for more media servers/)).toBeInTheDocument();

    pending(true)[1]?.resolve(list([native("a", "Alpha", "ready")]));
    await waitFor(() => expect(screen.queryByText("New")).not.toBeInTheDocument());
    expect(screen.queryByText(/Searching for more media servers/)).not.toBeInTheDocument();
  });

  it("a failed refresh keeps the last list and shows only the small retry row", async () => {
    const { pending } = deferred();
    const first = setup();
    await waitFor(() => expect(pending(false)).toHaveLength(1));
    pending(false)[0]?.resolve(list([]));
    await waitFor(() => expect(pending(true)).toHaveLength(1));
    pending(true)[0]?.resolve(list([native("a", "Alpha", "ready")]));
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
    first.unmount();

    setup(vi.fn(), first.client);
    await waitFor(() => expect(pending(false)).toHaveLength(2));
    pending(false)[1]?.reject(new Error("x"));
    await waitFor(() => expect(pending(true)).toHaveLength(2));
    pending(true)[1]?.reject(new Error("x"));
    expect(
      await screen.findByText("The search for more media servers failed.")
    ).toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByText("Media servers could not be loaded")).not.toBeInTheDocument();
  });
  it("set up shows its progress in the focused button and ignores a second press", async () => {
    let finish: (v: api.NativeServer) => void = () => {};
    vi.mocked(api.getNativeServers).mockResolvedValue(list([native("b", "Beta", "not_enabled")]));
    vi.mocked(api.enableNativeServer).mockReturnValue(new Promise((r) => (finish = r)));
    setup();
    const button = await screen.findByRole("button", { name: "Set up Beta" });
    await userEvent.click(button);
    expect(button).toHaveFocus();
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button.querySelector(".spinner-small")).not.toBeNull();
    await userEvent.click(button);
    expect(api.enableNativeServer).toHaveBeenCalledTimes(1);
    finish(native("b", "Beta", "unavailable"));
    await waitFor(() => expect(button).not.toHaveAttribute("aria-busy"));
    expect(button).toHaveFocus();
  });

  it("a set-up server moves focus from the removed button to its row's next action", async () => {
    let enabled = false;
    vi.mocked(api.getNativeServers).mockImplementation(async () =>
      list([native("b", "Beta", enabled ? "ready" : "not_enabled")])
    );
    vi.mocked(api.enableNativeServer).mockImplementation(async () => {
      enabled = true;
      return native("b", "Beta", "ready");
    });
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Set up Beta" }));
    const open = await screen.findByRole("button", { name: "Open Beta" });
    await waitFor(() => expect(open).toHaveFocus());
  });
});
