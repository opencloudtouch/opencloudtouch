import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import ServerBackups from "./ServerBackups";
import * as api from "../api/backups";
import { expectNoRawText } from "../../tests/unit/helpers/translatedError";

vi.mock("../hooks/useDevices", () => ({
  useDevices: () => ({
    data: [{ device_id: "689E194F7D2F", name: "Kitchen" }],
    isLoading: false,
  }),
}));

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

    expect(await screen.findByRole("alert")).toHaveTextContent("unusable");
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
    expect(screen.getByTestId("backup-create-hint")).toHaveTextContent("music-service logins");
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
});
