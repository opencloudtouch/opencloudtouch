import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { i18next } from "../i18n";
import DeviceRestart from "./DeviceRestart";
import * as devicesApi from "../api/devices";

vi.mock("react-router", async () => await vi.importActual("react-router"));
vi.mock("../api/devices", async () => ({
  ...(await vi.importActual("../api/devices")),
  rebootDevice: vi.fn(),
}));
let endWait: ((result: "done" | "timeout") => void) | null = null;
vi.mock("../hooks/useRestartWait", () => ({
  useRestartWait: (active: boolean, _id: string, onEnd: (r: "done" | "timeout") => void) => {
    endWait = active ? onEnd : null;
    return false;
  },
}));

const t = (key: string, options?: Record<string, unknown>) => i18next.t(key, options);

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/devices/AABB/restart"]}>
      <Routes>
        <Route
          path="/devices/:deviceId/restart"
          element={
            <DeviceRestart
              devices={[{ device_id: "AABB", name: "Küche", model: "SoundTouch 10" }]}
            />
          }
        />
        <Route path="/" element={<p>devices page</p>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("DeviceRestart page", () => {
  beforeEach(() => {
    vi.mocked(devicesApi.rebootDevice).mockReset();
    endWait = null;
  });

  it("asks on the page, restarts and waits until the speaker is back", async () => {
    vi.mocked(devicesApi.rebootDevice).mockResolvedValue();
    renderPage();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(t("restartPage.question", { name: "Küche" }))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: t("restartPage.confirm") }));
    expect(await screen.findByText(t("restartPage.waitingTitle"))).toBeInTheDocument();
    expect(devicesApi.rebootDevice).toHaveBeenCalledWith("AABB");
    expect(endWait).not.toBeNull();
    endWait?.("done");
    expect(await screen.findByText(t("restartPage.doneTitle"))).toBeInTheDocument();
  });

  it("says the result is unknown when the speaker does not come back", async () => {
    vi.mocked(devicesApi.rebootDevice).mockResolvedValue();
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: t("restartPage.confirm") }));
    await screen.findByText(t("restartPage.waitingTitle"));
    endWait?.("timeout");
    expect(await screen.findByText(t("restartPage.timeoutTitle"))).toBeInTheDocument();
  });

  it("a failed command keeps the speaker running and offers a retry", async () => {
    vi.mocked(devicesApi.rebootDevice).mockRejectedValueOnce(new Error("down"));
    vi.mocked(devicesApi.rebootDevice).mockResolvedValueOnce();
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: t("restartPage.confirm") }));
    expect(await screen.findByText(t("restartPage.errorTitle"))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: t("common.retry") }));
    expect(await screen.findByText(t("restartPage.waitingTitle"))).toBeInTheDocument();
  });

  it("offers the way back to the speaker above the title", () => {
    renderPage();
    const back = screen.getByRole("link", { name: t("deviceMenu.back", { name: "Küche" }) });
    expect(back).toHaveAttribute("href", "/?device=AABB");
    fireEvent.click(back);
    expect(screen.getByText("devices page")).toBeInTheDocument();
  });

  it("cancel goes back to the speaker", () => {
    renderPage();
    fireEvent.click(screen.getByRole("link", { name: t("common.cancel") }));
    expect(screen.getByText("devices page")).toBeInTheDocument();
  });
});
