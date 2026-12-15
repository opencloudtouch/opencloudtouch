import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import ServerBackups from "./ServerBackups";
import * as api from "../api/backups";
import { i18next } from "../i18n";
import { formatBackupDate } from "../utils/serverBackupMessages";
import { addRecoveryStrings } from "../../tests/unit/helpers/recoveryI18nFixture";

const KITCHEN = { device_id: "689E194F7D2F", name: "Kitchen" };
const deviceList = vi.hoisted(() => ({ current: [] as { device_id: string; name: string }[] }));
vi.mock("../hooks/useDevices", () => ({
  useDevices: () => ({ data: deviceList.current, isLoading: false }),
}));

/** English strings of REC-25/REC-26; added without overwriting, so the real locale strings win. */
const EN_C9: Record<string, string> = {
  "backups.errors.loadSeveral":
    "The backups of {{speakers}} could not be loaded. Check that the OCT server is running and try again.",
  "backups.notLoaded": "The list could not be loaded.",
  "backups.busyReason.create": "Available again once the backup is created.",
  "backups.busyReason.restore": "Available again once the restore has finished.",
  "backups.busyReason.delete": "Available again once the backup is deleted.",
};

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
    for (const [key, text] of Object.entries(EN_C9)) {
      if (!i18next.exists(key, { lng: "en" })) i18next.addResource("en", "translation", key, text);
    }
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    deviceList.current = [KITCHEN];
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

  // REC-25
  it("shows one load error for the page, not one alert per speaker, and Retry reloads all", async () => {
    deviceList.current = [KITCHEN, { device_id: "AABBCCDDEEFF", name: "Office" }];
    const load = vi
      .spyOn(api, "listBackups")
      .mockRejectedValueOnce(new Error("Server unreachable"))
      .mockRejectedValueOnce(new Error("Server unreachable"))
      .mockResolvedValue([BACKUP]);
    view();
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    const error = await screen.findByTestId("backup-load-error");
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(1));
    expect(screen.getByRole("alert")).toHaveTextContent(/Kitchen/);
    expect(screen.getByRole("alert")).toHaveTextContent(/Office/);
    expect(error.querySelector(".ui-state-icon")).not.toBeNull();

    const retry = within(error).getByRole("button", { name: "Retry" });
    retry.focus();
    fireEvent.click(retry);

    expect(await screen.findAllByTestId("backup-item")).toHaveLength(2);
    expect(load).toHaveBeenCalledTimes(4);
    expect(screen.queryByTestId("backup-load-error")).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Kitchen" }))
    );
  });

  it("shows the result of a restore in the row of that backup", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    vi.spyOn(api, "restoreBackup").mockResolvedValue(RESTORE_OK);
    view();
    fireEvent.click(await screen.findByTestId("backup-restore"));
    fireEvent.click(within(await dialog()).getByTestId("confirm-dialog-confirm"));

    const rowStatus = await screen.findByTestId("backup-row-status");
    await waitFor(() => expect(rowStatus).toHaveTextContent(i18next.t("backups.restored")));
    expect(rowStatus.tagName).toBe("OUTPUT");
    expect(screen.getByTestId("backup-status")).toHaveTextContent("");
  });

  it("shows a failed delete in the row of that backup", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    vi.spyOn(api, "deleteBackup").mockRejectedValue(new Error("HTTP 500"));
    view();
    fireEvent.click(await screen.findByTestId("backup-delete"));
    fireEvent.click(within(await dialog()).getByTestId("confirm-dialog-confirm"));

    const alert = await screen.findByRole("alert");
    const row = screen.getByTestId("backup-item").closest("li.bk-item") as HTMLElement;
    expect(row).toContainElement(alert);
    expect(alert).toHaveTextContent(i18next.t("backups.errors.delete", { date: date() }));
  });

  // REC-26
  it("says visibly why the other buttons wait while a backup is created; aria-busy only on it", async () => {
    vi.spyOn(api, "listBackups").mockResolvedValue([BACKUP]);
    vi.spyOn(api, "createBackup").mockImplementation(() => new Promise(() => {}));
    view();
    const restore = await screen.findByTestId("backup-restore");
    const create = screen.getByTestId("backup-create");
    expect(restore).not.toHaveAttribute("aria-describedby");

    fireEvent.click(create);

    const reason = await screen.findByTestId("backup-busy-reason");
    expect(reason).toHaveTextContent(i18next.t("backups.busyReason.create"));
    expect(create).toHaveAttribute("aria-busy", "true");
    for (const button of [restore, screen.getByTestId("backup-delete")]) {
      expect(button).toHaveAttribute("aria-disabled", "true");
      expect(button).not.toHaveAttribute("aria-busy");
      expect(button).toHaveAttribute("aria-describedby", reason.id);
      expect(button).toHaveAccessibleDescription(i18next.t("backups.busyReason.create"));
    }
  });
});
