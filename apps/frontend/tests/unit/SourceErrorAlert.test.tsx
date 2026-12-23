import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import SourceErrorAlert from "../../src/components/dlna/SourceErrorAlert";
import { i18next } from "../../src/i18n";

describe("SourceErrorAlert", () => {
  it.each([
    [1608, "devices.sourceError.notFound.title"],
    [1602, "devices.sourceError.serviceUnreachable.title"],
    [1604, "devices.sourceError.badFormat.title"],
    [1652, "devices.sourceError.badFormat.title"],
    [3102, "devices.sourceError.badFormat.title"],
    [1615, "devices.sourceError.subFolders.title"],
    [1699, "devices.sourceError.generic.title"],
    [0, "devices.sourceError.notSetUp.title"],
    [3101, "devices.sourceError.fileMissing.title"],
    [1651, "devices.sourceError.fileMissing.title"],
    [1654, "devices.sourceError.serverNoAnswer.title"],
    [3103, "devices.sourceError.serverNoAnswer.title"],
    [1649, "devices.sourceError.brokenFile.title"],
    [1036, "devices.sourceError.busy.title"],
    [1653, "devices.sourceError.underrun.title"],
    [1655, "devices.sourceError.badPlaylist.title"],
    [3104, "devices.sourceError.badPlaylist.title"],
  ])("shows the mapped message for code %i", (code, key) => {
    render(<SourceErrorAlert code={code} onDismiss={vi.fn()} />);
    const alert = screen.getByTestId("source-error");
    expect(alert).toHaveTextContent(i18next.t(key));
    expect(alert).toHaveTextContent(i18next.t(key.replace(".title", ".body")));
  });

  it.each([1036, 1615, 1653])("shows code %i as a warning: status role, tag word", (code) => {
    render(<SourceErrorAlert code={code} deviceName="Küche" onDismiss={vi.fn()} />);
    const notice = screen.getByRole("status");
    expect(notice).toHaveClass("wz-status--warning");
    expect(notice).toHaveTextContent(i18next.t("devices.sourceError.warning"));
    expect(notice).toHaveTextContent("Küche");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([0, 1604, 1608, 1649, 1652, 3101, 3102, 1699])(
    "shows code %i as an error: alert role, tag word and the speaker's name",
    (code) => {
      render(<SourceErrorAlert code={code} deviceName="Küche" onDismiss={vi.fn()} />);
      const notice = screen.getByRole("alert");
      expect(notice).toHaveClass("wz-status--error");
      expect(notice).toHaveTextContent(i18next.t("devices.sourceError.error"));
      expect(notice).toHaveTextContent("Küche");
    }
  );

  it("shows the lost media server (code 0, MEDIA_SERVER_LOST) as an error", () => {
    render(<SourceErrorAlert code={0} name="MEDIA_SERVER_LOST" onDismiss={vi.fn()} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(i18next.t("devices.sourceError.serverLost.title"));
    expect(alert).toHaveTextContent(i18next.t("devices.sourceError.serverLost.body"));
    expect(alert).toHaveClass("wz-status--error");
  });

  it("has a dismiss button", () => {
    const onDismiss = vi.fn();
    render(<SourceErrorAlert code={1608} onDismiss={onDismiss} />);
    fireEvent.click(screen.getByRole("button"));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("Escape dismisses", () => {
    const onDismiss = vi.fn();
    render(<SourceErrorAlert code={1608} onDismiss={onDismiss} />);
    fireEvent.keyDown(screen.getByRole("button"), { key: "Escape" });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
