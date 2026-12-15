import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import ServerBackups from "./ServerBackups";
import * as api from "../api/backups";
import { i18next } from "../i18n";
import { formatBackupDate } from "../utils/serverBackupMessages";
import { addRecoveryStrings } from "../../tests/unit/helpers/recoveryI18nFixture";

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

const RESTORE_OK = {
  success: true,
  restore_type: "server_backup",
  steps: [],
  device_rebooted: true,
  snapshot_skipped: false,
  total_duration_seconds: 1,
};

const dialog = () => screen.findByRole("alertdialog", { hidden: true });
const date = () => formatBackupDate(BACKUP.created_at, i18next.language);

describe("ServerBackups", () => {
  beforeAll(() => {
    addRecoveryStrings();
  });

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

    // the message is a translated sentence naming speaker and next step; the speaker's own text
    // is only secondary detail
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      i18next.t("backups.errors.restoreNotRestarted", { speaker: "Kitchen", date: date() })
    );
    expect(alert).not.toHaveTextContent("unusable");
    expect(screen.getByTestId("backup-error-technical")).toHaveTextContent("unusable");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("shows a failed load as an error with a retry, not as an empty list", async () => {
    const load = vi
      .spyOn(api, "listBackups")
      .mockRejectedValueOnce(new Error("Server unreachable"))
      .mockResolvedValue([BACKUP]);
    view();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(i18next.t("backups.errors.load", { speaker: "Kitchen" }));
    expect(document.body).not.toHaveTextContent("Server unreachable");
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

  it("shows a failed create as a translated sentence with a retry, not the raw server text", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([]);
    const create = vi
      .spyOn(api, "createBackup")
      .mockRejectedValueOnce(new Error("SSH handshake EOF on 192.168.1.5"))
      .mockResolvedValue(BACKUP);
    view();
    fireEvent.click(await screen.findByTestId("backup-create"));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(i18next.t("backups.errors.create", { speaker: "Kitchen" }));
    expect(document.body).not.toHaveTextContent("handshake");

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  });

  it("keeps the create button focusable while busy and ignores a second click", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([]);
    let resolve: (b: typeof BACKUP) => void = () => {};
    const create = vi
      .spyOn(api, "createBackup")
      .mockImplementation(() => new Promise((r) => (resolve = r)));
    view();
    const button = await screen.findByTestId("backup-create");
    button.focus();
    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "true"));
    expect(button).not.toBeDisabled();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(create).toHaveBeenCalledTimes(1);
    resolve(BACKUP);
    await waitFor(() => expect(button).not.toHaveAttribute("aria-disabled"));
  });

  it("names the date in the restore title, the speaker in the body and warns about the restart", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    view();
    fireEvent.click(await screen.findByTestId("backup-restore"));
    const dlg = await dialog();
    expect(within(dlg).getByRole("heading", { hidden: true })).toHaveTextContent(
      i18next.t("backups.restoreTitleDated", { date: date() })
    );
    expect(dlg).toHaveTextContent(i18next.t("backups.restoreMessageNamed", { speaker: "Kitchen" }));
    expect(within(dlg).getByRole("note", { hidden: true })).toHaveTextContent(
      i18next.t("backups.restoreNotice", { speaker: "Kitchen" })
    );
  });

  it("names speaker and date in the delete dialog and says it cannot be undone", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    view();
    fireEvent.click(await screen.findByTestId("backup-delete"));
    const dlg = await dialog();
    expect(within(dlg).getByRole("heading", { hidden: true })).toHaveTextContent(
      i18next.t("backups.deleteTitleDated", { date: date() })
    );
    expect(dlg).toHaveTextContent(
      i18next.t("backups.deleteMessageNamed", { speaker: "Kitchen", date: date() })
    );
    expect(within(dlg).getByRole("note", { hidden: true })).toHaveTextContent(
      i18next.t("backups.deleteNotice")
    );
  });

  it("after a delete moves focus to the speaker heading, never to body", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValueOnce([BACKUP]).mockResolvedValue([]);
    vi.spyOn(api, "deleteBackup").mockResolvedValue(undefined);
    view();
    const opener = await screen.findByTestId("backup-delete");
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(within(await dialog()).getByTestId("confirm-dialog-confirm"));

    expect(await screen.findByTestId("backup-empty")).toBeInTheDocument();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Kitchen" }))
    );
    expect(screen.getByTestId("backup-status")).toHaveTextContent(i18next.t("backups.deleted"));
  });

  it("keeps the dialog open with a busy confirm while restoring, then focuses the heading", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    let resolve: (r: typeof RESTORE_OK) => void = () => {};
    const restore = vi
      .spyOn(api, "restoreBackup")
      .mockImplementation(() => new Promise((r) => (resolve = r)) as never);
    view();
    fireEvent.click(await screen.findByTestId("backup-restore"));
    const confirm = within(await dialog()).getByTestId("confirm-dialog-confirm");
    confirm.focus();
    fireEvent.click(confirm);
    await waitFor(() => expect(confirm).toHaveAttribute("aria-disabled", "true"));
    expect(document.activeElement).toBe(confirm);
    fireEvent.click(confirm);
    expect(restore).toHaveBeenCalledTimes(1);

    resolve(RESTORE_OK);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Kitchen" }))
    );
    expect(screen.queryByRole("alertdialog", { hidden: true })).toBeNull();
  });

  it("after a failed restore focuses Retry, which asks for confirmation again", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    const restore = vi
      .spyOn(api, "restoreBackup")
      .mockRejectedValue(new Error("HTTP 502 Bad Gateway"));
    view();
    fireEvent.click(await screen.findByTestId("backup-restore"));
    fireEvent.click(within(await dialog()).getByTestId("confirm-dialog-confirm"));

    const retry = await screen.findByRole("button", { name: "Retry" });
    await waitFor(() => expect(document.activeElement).toBe(retry));
    expect(screen.getByRole("alert")).toHaveTextContent(
      i18next.t("backups.errors.restore", { speaker: "Kitchen", date: date() })
    );

    fireEvent.click(retry);
    expect(await dialog()).toBeInTheDocument();
    expect(restore).toHaveBeenCalledTimes(1);
  });
});
