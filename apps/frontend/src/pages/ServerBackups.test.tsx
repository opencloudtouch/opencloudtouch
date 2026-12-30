import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import ServerBackups from "./ServerBackups";
import * as api from "../api/backups";
import { ApiError } from "../api/types";
import * as diagnostics from "../api/diagnostics";
import { expectNoRawText } from "../../tests/unit/helpers/translatedError";

const KITCHEN = { device_id: "689E194F7D2F", name: "Kitchen" };
const list = vi.hoisted(() => ({ current: { data: [] as unknown[], isLoading: false } }));
vi.mock("../hooks/useDevices", () => ({ useDevices: () => list.current }));

const BACKUP = {
  id: "20261207T120000Z",
  created_at: "2026-12-07T12:00:00+00:00",
  size: 46592,
  sha256: "a".repeat(64),
  file_count: 33,
};

const view = () =>
  render(
    <MemoryRouter>
      <ServerBackups />
    </MemoryRouter>
  );

describe("ServerBackups", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    list.current = { data: [KITCHEN], isLoading: false };
  });

  it("creates a backup and lists it", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValueOnce([]).mockResolvedValue([BACKUP]);
    const create = vi.spyOn(api, "createBackup").mockResolvedValue(BACKUP);
    view();
    expect(await screen.findByTestId("backup-empty")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("backup-create"));

    await waitFor(() => expect(create).toHaveBeenCalledWith("689E194F7D2F"));
    expect(await screen.findAllByTestId("backup-item")).toHaveLength(1);
  });

  it("restores only after the confirmation", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    const restore = vi.spyOn(api, "restoreBackup").mockResolvedValue({
      success: true,
      restore_type: "server_backup",
      steps: [],
      device_rebooted: true,
      snapshot_skipped: false,
      total_duration_seconds: 1,
    });
    view();
    fireEvent.click(await screen.findByTestId("backup-restore"));
    expect(restore).not.toHaveBeenCalled();

    fireEvent.click(
      within(await screen.findByRole("alertdialog", { hidden: true })).getByRole("button", {
        name: /wiederherstellen|restore/i,
      })
    );

    await waitFor(() => expect(restore).toHaveBeenCalledWith("689E194F7D2F", BACKUP.id));
  });

  describe("waiting for the restart after a restore", () => {
    const restored = {
      success: true,
      restore_type: "server_backup" as const,
      steps: [],
      device_rebooted: true,
      snapshot_skipped: false,
      total_duration_seconds: 1,
    };
    const found = (reachable: boolean) =>
      ({ findings: [{ code: reachable ? "reachable.ok" : "reachable.no" }] }) as Awaited<
        ReturnType<typeof diagnostics.getDeviceDiagnosis>
      >;
    const seconds = async (n: number) => {
      for (let i = 0; i < n; i++) await act(() => vi.advanceTimersByTimeAsync(1000));
    };
    const startRestore = async () => {
      view();
      fireEvent.click(await screen.findByTestId("backup-restore"));
      fireEvent.click(
        within(await screen.findByRole("alertdialog", { hidden: true })).getByRole("button", {
          name: /wiederherstellen|restore/i,
        })
      );
    };

    beforeEach(() => {
      // only the interval of the wait is faked: the page and Testing Library keep their real timers
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
      vi.spyOn(api, "restoreBackup").mockResolvedValue(restored);
    });
    afterEach(() => vi.useRealTimers());

    it("shows the steps and says the speaker is back only after the observed restart", async () => {
      const answers = [false, true];
      vi.spyOn(diagnostics, "getDeviceDiagnosis").mockImplementation(async () =>
        found(answers.shift() ?? true)
      );
      await startRestore();

      const waiting = await screen.findByTestId("backup-restart");
      expect(waiting).toHaveTextContent("Backup written back");
      expect(waiting).toHaveTextContent("Waiting for the speaker to restart");
      expect(screen.queryByText(/is back/)).toBeNull();
      expect(screen.getByTestId("backup-restore")).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(screen.getByTestId("backup-restore"));
      expect(screen.queryByRole("alertdialog", { hidden: true })).toBeNull();
      // one bar and words, no spinner next to it (UA-092)
      expect(waiting).toHaveTextContent("This takes about one to two minutes.");
      expect(waiting.querySelectorAll(".wz-spinner, .spinner-small")).toHaveLength(0);
      expect(waiting.querySelectorAll(".wz-progress")).toHaveLength(1);

      await seconds(3);
      expect(screen.getByTestId("backup-restart")).toHaveTextContent("Speaker restarted");
      expect(screen.queryByText(/is back/)).toBeNull();

      await seconds(3);
      expect(await screen.findByTestId("backup-status")).toHaveTextContent("Kitchen is back");
      expect(screen.queryByTestId("backup-restart")).toBeNull();
      expect(screen.getByTestId("backup-restore")).not.toHaveAttribute("aria-disabled");
    });

    it("offers to check again after 4 minutes and then reports the speaker if it answers", async () => {
      const diagnosis = vi
        .spyOn(diagnostics, "getDeviceDiagnosis")
        .mockRejectedValue(new Error("down"));
      await startRestore();
      await screen.findByTestId("backup-restart");
      await seconds(240);

      expect(await screen.findByTestId("backup-status")).toHaveTextContent(
        "Kitchen does not answer after 4 minutes"
      );
      diagnosis.mockResolvedValue(found(true));
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      await waitFor(() =>
        expect(screen.getByTestId("backup-status")).toHaveTextContent("Kitchen is back")
      );
    });
  });

  it("shows a failed restore as an error", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    vi.spyOn(api, "restoreBackup").mockResolvedValue({
      success: false,
      restore_type: "server_backup",
      steps: [
        {
          name: "config",
          status: "failed",
          message: "",
          duration_seconds: 0,
          error: "Override in the backup is unusable",
        },
      ],
      device_rebooted: false,
      snapshot_skipped: false,
      total_duration_seconds: 1,
    });
    view();
    fireEvent.click(await screen.findByTestId("backup-restore"));
    fireEvent.click(
      within(await screen.findByRole("alertdialog", { hidden: true })).getByRole("button", {
        name: /wiederherstellen|restore/i,
      })
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Restore failed; the speaker was not restarted."
    );
    expectNoRawText(document, "Override in the backup is unusable");
  });

  it("shows a failed load as an error with a retry, not as an empty list", async () => {
    const load = vi
      .spyOn(api, "listBackups")
      .mockRejectedValueOnce(new Error("Server unreachable"))
      .mockResolvedValue([BACKUP]);
    view();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The backups could not be loaded. Saved backups are unchanged."
    );
    expectNoRawText(document, "Server unreachable");
    expect(screen.queryByTestId("backup-empty")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findAllByTestId("backup-item")).toHaveLength(1);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("marks deleting as destructive and keeps the consequence next to the buttons", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    view();
    expect(await screen.findByTestId("backup-delete")).toHaveClass("btn-danger-outline");
    expect(screen.getByTestId("backup-restore")).not.toHaveClass("btn-danger-outline");
    expect(screen.getByTestId("backup-create-hint")).toHaveTextContent(
      "OCT keeps the newest 5 backups per speaker."
    );
  });

  it("explains the missing download in a permanent notice with a lock", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    view();
    const notice = await screen.findByTestId("backup-no-download");
    expect(notice).toHaveTextContent("No download");
    expect(notice).toHaveTextContent("music-service logins");
    expect(notice).toHaveTextContent("stay on the OCT server");
    expect(notice.querySelector("svg")).not.toBeNull();
    expect(screen.queryByRole("link", { name: /download/i })).toBeNull();
  });

  it("deletes with an icon button that names its backup, after a confirmation naming it", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    const remove = vi.spyOn(api, "deleteBackup").mockResolvedValue();
    view();
    const button = await screen.findByTestId("backup-delete");
    expect(button).toHaveAccessibleName(/^Delete backup 12\D0?7\D2026/);
    expect(button).not.toHaveTextContent(/\w/);
    fireEvent.click(button);
    const dialog = await screen.findByRole("alertdialog", { hidden: true });
    expect(dialog).toHaveTextContent("Delete this backup?");
    expect(dialog).toHaveTextContent(/2026.* · Kitchen/);
    fireEvent.click(within(dialog).getByTestId("confirm-dialog-confirm"));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("689E194F7D2F", BACKUP.id));
  });

  it("names the chosen backup in the restore confirmation, with the risk in its own notice", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    view();
    fireEvent.click(await screen.findByTestId("backup-restore"));
    const dialog = await screen.findByRole("alertdialog", { hidden: true });
    expect(dialog).toHaveTextContent(/2026.* · Kitchen/);
    const risk = within(dialog).getByTestId("dialog-notice");
    expect(risk).toHaveTextContent("This takes about one to two minutes.");
    expect(risk.querySelector("svg")).not.toBeNull();
    expect(within(dialog).getByTestId("confirm-dialog-confirm")).toHaveClass("btn-danger");
    expect(within(dialog).getByTestId("confirm-dialog-cancel")).toHaveFocus();
  });

  const FIVE = [5, 4, 3, 2, 1].map((n) => ({
    ...BACKUP,
    id: `id${n}`,
    created_at: `2026-12-0${n}T12:00:00+00:00`,
  }));

  it("marks the newest backup and sorts the list newest first", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([...FIVE].reverse());
    view();
    const items = await screen.findAllByTestId("backup-item");
    expect(items).toHaveLength(5);
    const rows = screen.getAllByTestId("backup-row");
    expect(rows[0]).toHaveTextContent("Newest");
    expect(rows[0]).toHaveTextContent(/12\D0?5\D2026/);
    expect(rows[4]).not.toHaveTextContent("Newest");
  });

  it("asks before a backup that deletes the oldest one, and names that one", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue(FIVE);
    const create = vi.spyOn(api, "createBackup").mockResolvedValue(BACKUP);
    view();
    expect(await screen.findByTestId("backup-create-hint")).toHaveTextContent(
      "The list is full: the oldest is deleted when backing up."
    );
    fireEvent.click(screen.getByTestId("backup-create"));
    const dialog = await screen.findByRole("alertdialog", { hidden: true });
    expect(dialog).toHaveTextContent("Create a new backup?");
    expect(dialog).toHaveTextContent(/5 backups stay\. The oldest is deleted: .*12\D0?1\D2026/);
    expect(create).not.toHaveBeenCalled();
    expect(within(dialog).getByTestId("confirm-dialog-confirm")).toHaveTextContent(
      "Back up and delete oldest"
    );
    fireEvent.click(within(dialog).getByTestId("confirm-dialog-confirm"));
    await waitFor(() => expect(create).toHaveBeenCalledWith("689E194F7D2F"));
  });

  it("shows one spinner in the button that started the backup", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    let done: (b: typeof BACKUP) => void = () => {};
    vi.spyOn(api, "createBackup").mockReturnValue(new Promise((resolve) => (done = resolve)));
    view();
    fireEvent.click(await screen.findByTestId("backup-create"));
    const button = await screen.findByRole("button", { name: "Backing up Kitchen …" });
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button.querySelector(".spinner-small")).not.toBeNull();
    done(BACKUP);
    expect(await screen.findByRole("button", { name: "Back up now Kitchen" })).not.toHaveAttribute(
      "aria-disabled"
    );
  });

  it("puts the one backup button into the empty state", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([]);
    view();
    const empty = await screen.findByTestId("backup-empty");
    expect(empty.querySelector("svg")).not.toBeNull();
    expect(screen.getAllByTestId("backup-create")).toHaveLength(1);
    expect(within(empty).getByTestId("backup-create")).toBeInTheDocument();
  });

  it("shows a result with an icon where the action was", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    vi.spyOn(api, "createBackup").mockResolvedValue(BACKUP);
    view();
    fireEvent.click(await screen.findByTestId("backup-create"));
    const status = await screen.findByTestId("backup-status");
    expect(status).toHaveTextContent("Backup created.");
    expect(status.querySelector("svg")).not.toBeNull();
  });

  it("lists date, size and checksum as separate facts", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    view();
    const facts = within(await screen.findByTestId("backup-item")).getAllByRole("listitem");
    expect(facts).toHaveLength(3);
    expect(facts[1]).toHaveTextContent("46 KB");
    expect(facts[2]).toHaveTextContent("aaaaaaaaaaaa");
  });

  it("gives the empty list an icon and a sentence", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([]);
    view();
    expect(await screen.findByTestId("backup-empty")).toHaveTextContent("No backup yet.");
  });

  it("says in the user's language that a backup failed (UA-106)", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    vi.spyOn(api, "createBackup").mockRejectedValue(new TypeError("Failed to fetch"));
    view();
    fireEvent.click(await screen.findByTestId("backup-create"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The backup could not be created. Saved backups are unchanged."
    );
    expectNoRawText(document, "Failed to fetch");
  });

  it.each([
    ["a lost connection", new TypeError("Failed to fetch")],
    ["a proxy that gave up", new ApiError("Gateway Timeout", { status: 504 })],
  ])("does not claim an outcome when OCT did not answer a restore: %s", async (_name, error) => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    vi.spyOn(api, "restoreBackup").mockRejectedValue(error);
    view();
    fireEvent.click(await screen.findByTestId("backup-restore"));
    fireEvent.click(await screen.findByTestId("confirm-dialog-confirm"));
    expect(await screen.findByRole("alert")).toHaveTextContent("it is unknown whether");
  });

  it("names every button with its backup and leaves the focus on the page (UA-119, UA-066)", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValueOnce(FIVE).mockResolvedValue(FIVE.slice(1));
    vi.spyOn(api, "deleteBackup").mockResolvedValue();
    view();
    await screen.findByTestId("backup-list");
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-labelledby") ?? "");
    const spoken = screen.getAllByTestId("backup-restore");
    expect(spoken[0]).toHaveAccessibleName(/^Restore 12\D0?5\D2026/);
    expect(new Set(names.filter(Boolean)).size).toBe(names.filter(Boolean).length);
    expect(document.querySelectorAll(".btn-primary")).toHaveLength(0);

    fireEvent.click(screen.getAllByTestId("backup-delete")[0]!);
    fireEvent.click(await screen.findByTestId("confirm-dialog-confirm"));
    await waitFor(() => expect(screen.getAllByTestId("backup-row")).toHaveLength(4));
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    expect(screen.getByTestId("device-backups")).toContainElement(
      document.activeElement as HTMLElement
    );
  });

  it("keeps the focus on the button while the backup runs (UA-009)", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    let done: (b: typeof BACKUP) => void = () => {};
    const create = vi
      .spyOn(api, "createBackup")
      .mockReturnValue(new Promise((resolve) => (done = resolve)));
    view();
    const button = await screen.findByTestId("backup-create");
    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button).toHaveFocus();
    done(BACKUP);
    await screen.findByTestId("backup-status");
    expect(button).toHaveFocus();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("shows how to find a speaker when none is known (UA-126)", () => {
    list.current = { data: [], isLoading: false };
    view();
    const empty = screen.getByText("No speakers known yet.").closest(".ui-state");
    expect(empty?.querySelector("svg")).not.toBeNull();
    expect(screen.getByRole("link", { name: "Search for speakers" })).toHaveAttribute(
      "href",
      "/settings"
    );
  });

  it("loads with the shared loading view and leads back to Diagnostics (UA-152, UA-195)", () => {
    list.current = { data: [], isLoading: true };
    view();
    expect(screen.getByRole("status")).toHaveTextContent("Loading …");
    expect(screen.getByRole("link", { name: "Diagnostics" })).toHaveAttribute(
      "href",
      "/diagnostics"
    );
  });
});
