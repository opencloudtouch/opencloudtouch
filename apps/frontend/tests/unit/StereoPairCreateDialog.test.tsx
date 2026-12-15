import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import StereoPairCreateDialog from "../../src/components/StereoPairCreateDialog";
import type { Device } from "../../src/api/devices";
import type { StereoPairCreate } from "../../src/hooks/useStereoPairCreate";
import { registerZonesI18n } from "./helpers/zonesI18n";
import { registerZonesBatch2I18n } from "./helpers/zonesBatch2I18n";

registerZonesI18n();
registerZonesBatch2I18n();

const waiting = [
  { key: "preflight", state: "waiting" },
  { key: "create_left", state: "waiting" },
  { key: "create_right", state: "waiting" },
  { key: "verify", state: "waiting" },
] as StereoPairCreate["steps"];

const idle = (): StereoPairCreate => ({
  phase: "idle",
  steps: waiting,
  pair: null,
  error: null,
  request: null,
  start: vi.fn(),
  reset: vi.fn(),
});

const st10 = (id: string, over: Partial<Device> = {}): Device => ({
  device_id: id,
  name: `Speaker ${id}`,
  model: "SoundTouch 10",
  firmware: "27.0.6",
  stereo_capable: true,
  oct_provisioned: true,
  stereo_ineligible_reason: null,
  stereo_pair_id: null,
  stereo_role: null,
  stereo_master: false,
  ...over,
});

const renderDialog = (create: StereoPairCreate, devices: Device[], extra = {}) =>
  render(
    <MemoryRouter>
      <StereoPairCreateDialog
        open
        onClose={vi.fn()}
        devices={devices}
        create={create}
        repairing={false}
        onRepair={vi.fn()}
        onReloadPairs={vi.fn()}
        {...extra}
      />
    </MemoryRouter>
  );

const speakers = () => [
  st10("A"),
  st10("B"),
  st10("C", { stereo_ineligible_reason: "in_zone" }),
  { device_id: "W", name: "Wave", model: "Wave SoundTouch" } as Device,
];

describe("StereoPairCreateDialog", () => {
  it("step 1 lists only capable speakers and blocks ineligible ones with the reason", () => {
    renderDialog(idle(), speakers());

    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    expect(screen.queryByText("Wave")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Speaker C" })).toBeDisabled();
    expect(screen.getByText("In a zone")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  });

  it("limits the selection to two speakers", () => {
    renderDialog(idle(), [...speakers(), st10("D")]);

    fireEvent.click(screen.getByRole("checkbox", { name: "Speaker A" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Speaker B" }));

    expect(screen.getByRole("checkbox", { name: "Speaker D" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();
  });

  it("assigns sides, swaps them and starts the operation with LEFT first", () => {
    const create = idle();
    renderDialog(create, speakers());

    fireEvent.click(screen.getByRole("checkbox", { name: "Speaker A" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Speaker B" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Which speaker stands where?")).toBeInTheDocument();
    expect(screen.getByText("The pair uses the presets of the left speaker.")).toBeInTheDocument();
    expect(screen.queryByText(/main speaker/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Swap sides" }));
    fireEvent.change(screen.getByLabelText("Name (optional)"), { target: { value: " Office " } });
    fireEvent.click(screen.getByRole("button", { name: "Create stereo pair" }));

    expect(create.start).toHaveBeenCalledWith({
      left_device_id: "B",
      right_device_id: "A",
      name: "Office",
      leftName: "Speaker B",
      rightName: "Speaker A",
      defaultName: "Speaker B + Speaker A",
    });
  });

  it("warns, but does not block, when the firmware versions differ", () => {
    renderDialog(idle(), [st10("A"), st10("B", { firmware: "27.0.9" })]);

    fireEvent.click(screen.getByRole("checkbox", { name: "Speaker A" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Speaker B" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(screen.getByRole("status")).toHaveTextContent("27.0.6");
    expect(screen.getByRole("button", { name: "Create stereo pair" })).toBeEnabled();
  });

  it("step 3 shows one progress indication with visible text while running (ZONE-08)", () => {
    const create: StereoPairCreate = {
      ...idle(),
      phase: "running",
      steps: waiting.map((s, i) => ({
        ...s,
        state: i === 0 ? "done" : i === 1 ? "running" : "waiting",
      })),
    };
    renderDialog(create, speakers());

    expect(screen.getAllByRole("progressbar")).toHaveLength(1);
    const status = screen.getByText("Part 2 of 4: Setting up the left speaker");
    expect(status.closest("output")).not.toBeNull();
    expect(status.closest(".visually-hidden")).toBeNull();
    // no per-row spinner and no placeholder rings for steps that have not run
    expect(document.querySelector(".sp-ops .wz-spinner")).toBeNull();
    expect(document.querySelector(".sp-ring")).toBeNull();
    expect(screen.queryByText("Waiting")).not.toBeInTheDocument();
    // only the sub-result that exists is listed
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("listitem")).toHaveTextContent("Checking speakers");
  });

  it("step 3 lists the finished and failed sub-steps after a failure", () => {
    const create: StereoPairCreate = {
      ...idle(),
      phase: "failed",
      error: { code: "stereo_pair_marge_failed", message: "raw" },
      steps: waiting.map((s, i) => ({
        ...s,
        state: i === 0 ? "done" : i === 1 ? "failed" : "waiting",
      })),
    };
    renderDialog(create, speakers());

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[1]).toHaveTextContent("Failed");
  });

  it("step 3 lets the user continue in the background while running", () => {
    const onClose = vi.fn();
    const create: StereoPairCreate = {
      ...idle(),
      phase: "running",
      steps: waiting.map((s, i) => ({
        ...s,
        state: i === 0 ? "done" : i === 1 ? "running" : "waiting",
      })),
    };
    renderDialog(create, speakers(), { onClose });

    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "1");
    fireEvent.click(screen.getAllByRole("button", { name: "Continue in background" }).at(-1)!);
    expect(onClose).toHaveBeenCalled();
  });

  it("step 3 failure shows the translated reason and says nothing was changed", () => {
    const create: StereoPairCreate = {
      ...idle(),
      phase: "failed",
      error: { code: "stereo_pair_marge_failed", message: "raw" },
    };
    renderDialog(create, speakers());

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("The speakers did not accept the pairing");
    expect(alert).toHaveTextContent("Nothing was changed.");
    expect(alert).toHaveTextContent("stereo_pair_marge_failed");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("step 3 degraded offers repair for the pair", () => {
    const onRepair = vi.fn();
    const create: StereoPairCreate = {
      ...idle(),
      phase: "failed",
      error: { code: "stereo_pair_degraded", message: "raw" },
      pair: {
        id: 9,
        name: "Office",
        status: "degraded",
        source: "oct",
        members: [],
        warnings: [],
      },
    };
    renderDialog(create, speakers(), { onRepair });

    const repair = screen.getByRole("button", { name: "Repair" });
    expect(repair).not.toHaveClass("btn-primary");
    fireEvent.click(repair);

    expect(onRepair).toHaveBeenCalledWith(9);
  });

  it("keeps focus on the busy repair button and ignores further clicks", () => {
    const onRepair = vi.fn();
    const create: StereoPairCreate = {
      ...idle(),
      phase: "failed",
      error: { code: "stereo_pair_degraded", message: "raw" },
      pair: { id: 9, name: "Office", status: "degraded", source: "oct", members: [], warnings: [] },
    };
    renderDialog(create, speakers(), { onRepair, repairing: true });

    const repair = screen.getByRole("button", { name: /Repairing/ });
    expect(repair).not.toBeDisabled();
    expect(repair).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(repair);
    expect(onRepair).not.toHaveBeenCalled();
  });

  it("a timeout says the outcome is unknown, not that nothing was changed", () => {
    const onReloadPairs = vi.fn();
    const onClose = vi.fn();
    const create: StereoPairCreate = {
      ...idle(),
      phase: "failed",
      error: { code: "stereo_pair_timeout", message: "raw", outcomeUnknown: true },
    };
    renderDialog(create, speakers(), { onReloadPairs, onClose });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Outcome unknown");
    expect(alert).toHaveTextContent("may have been created anyway");
    expect(alert).not.toHaveTextContent("Nothing was changed.");
    // no blind retry that could start a second create
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reload list" }));
    expect(onReloadPairs).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
    expect(create.reset).toHaveBeenCalled();
  });

  it("a poll error after the start also reports an unknown outcome", () => {
    const create: StereoPairCreate = {
      ...idle(),
      phase: "failed",
      error: { code: "internal_error", message: "Network error", outcomeUnknown: true },
    };
    renderDialog(create, speakers());

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Outcome unknown");
    expect(alert).not.toHaveTextContent("Nothing was changed.");
  });

  it("moves focus to the heading of each step, also after Back", () => {
    renderDialog(idle(), speakers());

    fireEvent.click(screen.getByRole("checkbox", { name: "Speaker A" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Speaker B" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(document.activeElement).toHaveTextContent("Which speaker stands where?");

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    const legend = document.activeElement as HTMLElement;
    expect(legend.tagName).toBe("LEGEND");
    expect(legend.isConnected).toBe(true);
  });

  it("moves focus to the result heading when the running operation ends", () => {
    const running: StereoPairCreate = { ...idle(), phase: "running" };
    const { rerender } = renderDialog(running, speakers());
    expect(document.activeElement).toHaveTextContent("Creating stereo pair");

    const failed: StereoPairCreate = {
      ...running,
      phase: "failed",
      error: { code: "stereo_pair_marge_failed", message: "raw" },
    };
    rerender(
      <MemoryRouter>
        <StereoPairCreateDialog
          open
          onClose={vi.fn()}
          devices={speakers()}
          create={failed}
          repairing={false}
          onRepair={vi.fn()}
          onReloadPairs={vi.fn()}
        />
      </MemoryRouter>
    );
    expect(document.activeElement?.tagName).toBe("H3");
    expect(document.activeElement).toHaveTextContent("stereo pair was not created");
  });

  it("step 3 success confirms and resets when done", () => {
    const create: StereoPairCreate = {
      ...idle(),
      phase: "succeeded",
      request: {
        left_device_id: "A",
        right_device_id: "B",
        leftName: "Speaker A",
        rightName: "Speaker B",
        defaultName: "Speaker A + Speaker B",
      },
    };
    const onClose = vi.fn();
    renderDialog(create, speakers(), { onClose });

    // the run-status region stays mounted (empty) next to the success result
    const statuses = screen.getAllByRole("status");
    expect(statuses.filter((el) => el.textContent !== "")).toHaveLength(1);
    expect(statuses.find((el) => el.textContent !== "")).toHaveTextContent(
      "Speaker A plays left, Speaker B plays right"
    );
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalled();
    expect(create.reset).toHaveBeenCalled();
  });
});
