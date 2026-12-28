import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import StereoPairCreateDialog from "../../src/components/StereoPairCreateDialog";
import type { Device } from "../../src/api/devices";
import type { StereoPairCreate } from "../../src/hooks/useStereoPairCreate";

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
    // design-system box (Design: Checkbox)
    for (const box of screen.getAllByRole("checkbox")) expect(box).toHaveClass("ui-check");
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

  it("step 3 lists the finished and the running step only and lets the user continue in the background", () => {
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

    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Checking speakersDone",
      "Setting up the left speakerRunning",
    ]);
    // one indicator: the bar and words, no spinner (UA-092)
    expect(document.querySelector(".wz-spinner, .spinner-small, .ui-spin")).toBeNull();
    expect(screen.getByText(/This can take up to 2 minutes\./)).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "1");
    fireEvent.click(screen.getAllByRole("button", { name: "Continue in background" }).at(-1)!);
    expect(onClose).toHaveBeenCalled();
  });

  it("step 3 failure shows the translated reason and no promise about the speakers", () => {
    const create: StereoPairCreate = {
      ...idle(),
      phase: "failed",
      error: { code: "stereo_pair_marge_failed", message: "raw" },
    };
    renderDialog(create, speakers());

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("The speakers did not accept the pairing");
    // the speakers were already written to (UA-031)
    expect(alert).not.toHaveTextContent("Nothing was changed.");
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

    fireEvent.click(screen.getByRole("button", { name: "Repair" }));

    expect(onRepair).toHaveBeenCalledWith(create.pair);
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

    expect(screen.getByRole("status")).toHaveTextContent(
      "Speaker A plays left, Speaker B plays right"
    );
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalled();
    expect(create.reset).toHaveBeenCalled();
  });

  const failed = (code: string, over: Partial<StereoPairCreate> = {}): StereoPairCreate => ({
    ...idle(),
    phase: "failed",
    error: { code, message: "raw server text" },
    ...over,
  });

  it.each([
    ["stereo_pair_device_not_capable", waiting, true],
    ["stereo_pair_device_unreachable", waiting, true],
    [
      "stereo_pair_device_unreachable",
      waiting.map((s, i) => ({ ...s, state: i === 0 ? "done" : i === 1 ? "failed" : "waiting" })),
      false,
    ],
    ["internal_error", waiting, false],
  ])("says that nothing was changed only when that is certain (%s)", (code, steps, certain) => {
    renderDialog(failed(code, { steps: steps as StereoPairCreate["steps"] }), speakers());
    const alert = screen.getByRole("alert");
    expect(alert.textContent?.includes("Nothing was changed.")).toBe(certain);
    expect(alert).not.toHaveTextContent("raw server text");
  });

  it.each([
    "stereo_pair_timeout",
    "stereo_pair_connection_lost",
    "stereo_pair_operation_not_found",
  ])("an unknown result is called that, and only offers to close (%s)", (code) => {
    renderDialog(failed(code, { phase: "unknown" }), speakers());
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Result unknown");
    expect(alert).toHaveTextContent(/stereo pair/i);
    expect(alert).not.toHaveTextContent("Nothing was changed.");
    expect(alert).not.toHaveTextContent("raw server text");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("shows why the repair failed inside the dialog", () => {
    renderDialog(failed("stereo_pair_degraded"), speakers(), { repairError: "Not repaired." });
    expect(screen.getByRole("alert")).toHaveTextContent("Not repaired.");
  });

  it("the setup link names its speaker and leads to its wizard (UA-030)", () => {
    renderDialog(idle(), [st10("A"), st10("N 1", { stereo_ineligible_reason: "not_provisioned" })]);
    expect(screen.getByRole("link", { name: "Start setup: Speaker N 1" })).toHaveAttribute(
      "href",
      "/setup-wizard?deviceId=N%201&mode=setup"
    );
  });

  it("every step change puts the focus on the title of the new step (UA-109)", () => {
    renderDialog(idle(), speakers());
    fireEvent.click(screen.getByRole("checkbox", { name: "Speaker A" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Speaker B" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("heading", { name: "Which speaker stands where?" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Choose two speakers" })).toHaveFocus();
  });

  it("closes on a click outside (UA-189); the close button has a tooltip (UA-074)", () => {
    const onClose = vi.fn();
    renderDialog(idle(), speakers(), { onClose });
    expect(screen.getByRole("button", { name: "Close" })).toHaveAttribute("title", "Close");
    fireEvent.click(document.querySelector(".dlg-overlay")!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
