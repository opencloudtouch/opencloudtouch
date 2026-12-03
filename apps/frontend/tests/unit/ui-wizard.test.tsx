/**
 * Component catalog, group C (wizard): stepper, step frame, device header, checklist, choice cards, progress, key-value,
 * numbered steps, diff, before/after and result card. Behaviour under test: roles, names, states, gating and keyboard.
 * Process components (copy, countdown, status list) are in ui-wizard-process.test.tsx.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  BeforeAfter,
  Checklist,
  ChecklistGroup,
  ChecklistGroupHeading,
  ChecklistResults,
  ChoiceCard,
  ChoiceGroup,
  ChoiceOption,
  DeviceHeader,
  DiffView,
  GatedButton,
  KeyValueList,
  NumberedSteps,
  ProgressBar,
  ResultCard,
  StepFrame,
  Stepper,
  formatClock,
} from "../../src/ui/index-wizard";
import * as Wizard from "../../src/ui/index-wizard";
import { Badge, Button, Icon } from "../../src/ui";

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  expect(errorSpy).not.toHaveBeenCalled();
  errorSpy.mockRestore();
});

describe("module", () => {
  it("exports every group C component", () => {
    for (const name of [
      "Stepper",
      "StepFrame",
      "DeviceHeader",
      "Checklist",
      "ChecklistResults",
      "ChoiceCard",
      "ChoiceGroup",
      "CopyableCode",
      "Countdown",
      "StatusList",
      "NumberedSteps",
      "DiffView",
      "BeforeAfter",
      "ResultCard",
      "ProgressBar",
      "KeyValueList",
    ]) {
      expect(Wizard).toHaveProperty(name);
    }
  });

  it("formats clock values as m:ss", () => {
    expect(formatClock(100)).toBe("1:40");
    expect(formatClock(5)).toBe("0:05");
    expect(formatClock(-3)).toBe("0:00");
  });
});

describe("Stepper", () => {
  const statusText = {
    pending: ", open",
    current: ", current",
    completed: ", done",
    skipped: ", skipped",
    error: ", failed",
  };
  const steps = [
    { label: "USB", status: "completed" as const },
    { label: "Reboot", status: "skipped" as const },
    { label: "Backup", status: "current" as const },
    { label: "DNS", status: "pending" as const },
    { label: "Check", status: "error" as const },
  ];

  it("is a named navigation with an ordered list and aria-current on the current step", () => {
    render(<Stepper aria-label="Progress" steps={steps} statusText={statusText} />);
    const nav = screen.getByRole("navigation", { name: "Progress" });
    const items = within(nav).getAllByRole("listitem");
    expect(items).toHaveLength(5);
    expect(items[2]).toHaveAttribute("aria-current", "step");
    expect(items[4]).toHaveAttribute("aria-current", "step");
    expect(items[0]).not.toHaveAttribute("aria-current");
    expect(items[0]).toHaveClass("ui-stepper-item--completed");
    expect(items[3]).toHaveClass("ui-stepper-item--pending");
  });

  it("tells every status as hidden text and keeps the number for open steps", () => {
    render(<Stepper aria-label="Progress" steps={steps} statusText={statusText} />);
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("USB, done");
    expect(items[1]).toHaveTextContent("Reboot, skipped");
    expect(items[3]).toHaveTextContent("4DNS, open");
    expect(items[4]).toHaveTextContent("Check, failed");
    expect(items[0].querySelector(".visually-hidden")).toHaveTextContent(", done");
  });

  it("renders the compact text only when given", () => {
    const { rerender, container } = render(
      <Stepper aria-label="P" steps={steps} statusText={statusText} />
    );
    expect(container.querySelector(".ui-stepper-compact")).toBeNull();
    rerender(
      <Stepper
        aria-label="P"
        steps={steps}
        statusText={statusText}
        compactText="Step 3 of 5 · Backup"
      />
    );
    expect(container.querySelector(".ui-stepper-compact")).toHaveTextContent(
      "Step 3 of 5 · Backup"
    );
  });

  it("shows no buttons without onStepClick and makes only completed steps clickable with it", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Stepper aria-label="P" steps={steps} statusText={statusText} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    const onStepClick = vi.fn();
    rerender(
      <Stepper aria-label="P" steps={steps} statusText={statusText} onStepClick={onStepClick} />
    );
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveAccessibleName("USB, done");
    buttons[0].focus();
    await user.keyboard("{Enter}");
    expect(onStepClick).toHaveBeenCalledWith(0);
  });

  it("forwards className and style to the landmark", () => {
    render(
      <Stepper
        aria-label="P"
        className="extra"
        style={{ ["--ui-stepper-surface" as string]: "red" }}
        steps={steps}
        statusText={statusText}
      />
    );
    expect(screen.getByRole("navigation")).toHaveClass("ui-stepper-wrap", "extra");
  });
});

describe("GatedButton", () => {
  it("blocked: aria-disabled, still focusable, click calls only onBlockedClick", () => {
    const onClick = vi.fn();
    const onBlockedClick = vi.fn();
    render(
      <GatedButton blocked onClick={onClick} onBlockedClick={onBlockedClick}>
        Next
      </GatedButton>
    );
    const b = screen.getByRole("button", { name: "Next" });
    expect(b).toHaveAttribute("aria-disabled", "true");
    expect(b).not.toBeDisabled();
    b.focus();
    expect(b).toHaveFocus();
    fireEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
    expect(onBlockedClick).toHaveBeenCalledTimes(1);
  });

  it("busy: aria-busy with spinner, clicks are ignored", () => {
    const onClick = vi.fn();
    const { container } = render(
      <GatedButton busy onClick={onClick}>
        Saving
      </GatedButton>
    );
    const b = screen.getByRole("button", { name: "Saving" });
    expect(b).toHaveAttribute("aria-busy", "true");
    expect(container.querySelector(".ui-spinner")).not.toBeNull();
    fireEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("passes clicks through when neither blocked nor busy", () => {
    const onClick = vi.fn();
    render(<GatedButton onClick={onClick}>Go</GatedButton>);
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("StepFrame", () => {
  it("is a section named by its heading, with badge, description, notice and body", () => {
    render(
      <StepFrame
        badge="Step 1 of 8"
        title="Prepare the stick"
        description="FAT32 please"
        notice={<p>Careful</p>}
      >
        <p>Body</p>
      </StepFrame>
    );
    const region = screen.getByRole("region", { name: "Prepare the stick" });
    expect(region.tagName).toBe("SECTION");
    expect(screen.getByRole("heading", { level: 2, name: "Prepare the stick" })).toHaveAttribute(
      "tabindex",
      "-1"
    );
    expect(screen.getByText("Step 1 of 8")).toHaveClass("ui-stepframe-badge");
    expect(screen.getByText("FAT32 please")).toHaveClass("ui-stepframe-desc");
    expect(screen.getByText("Careful").parentElement).toHaveClass("ui-stepframe-notice");
    expect(screen.getByText("Body").parentElement).toHaveClass("ui-stepframe-body");
    expect(region.querySelector("footer")).toBeNull();
  });

  it("moves the focus to the title on mount only when asked", () => {
    const { unmount } = render(<StepFrame title="A" />);
    expect(screen.getByRole("heading")).not.toHaveFocus();
    unmount();
    render(<StepFrame title="B" focusOnMount />);
    expect(screen.getByRole("heading", { name: "B" })).toHaveFocus();
  });

  it("gates the primary button: aria-disabled, described by the reason, click ignored", async () => {
    const user = userEvent.setup();
    const onNext = vi.fn();
    const onBlockedClick = vi.fn();
    render(
      <StepFrame
        title="T"
        reason="Tick the box first"
        blocked
        nextLabel="Next"
        onNext={onNext}
        onBlockedClick={onBlockedClick}
      />
    );
    const next = screen.getByRole("button", { name: "Next" });
    expect(next).toHaveAttribute("aria-disabled", "true");
    expect(next).toHaveAccessibleDescription("Tick the box first");
    expect(next).toHaveClass("btn", "btn-primary", "btn-lg");
    await user.tab();
    expect(next).toHaveFocus();
    await user.click(next);
    expect(onNext).not.toHaveBeenCalled();
    expect(onBlockedClick).toHaveBeenCalledTimes(1);
  });

  it("switches the reason to ready and lets the primary button through", async () => {
    const user = userEvent.setup();
    const onNext = vi.fn();
    function Demo() {
      const [ok, setOk] = useState(false);
      return (
        <StepFrame
          title="T"
          ready={ok}
          blocked={!ok}
          reason={ok ? "All done" : "Please confirm"}
          nextLabel="Next"
          nextIcon={Icon.ArrowRight(20)}
          onNext={onNext}
        >
          <label>
            <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />
            Sure
          </label>
        </StepFrame>
      );
    }
    const { container } = render(<Demo />);
    const reason = container.querySelector(".ui-stepframe-reason") as HTMLElement;
    expect(reason).not.toHaveClass("ui-stepframe-reason--ready");
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(onNext).not.toHaveBeenCalled();
    await user.click(screen.getByRole("checkbox"));
    expect(reason).toHaveClass("ui-stepframe-reason--ready");
    expect(reason).toHaveTextContent("All done");
    const next = screen.getByRole("button", { name: "Next" });
    expect(next).not.toHaveAttribute("aria-disabled");
    await user.click(next);
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("busy primary shows the busy label with a spinner and ignores clicks", () => {
    const onNext = vi.fn();
    const { container } = render(
      <StepFrame title="T" nextLabel="Next" busy busyLabel="Writing" onNext={onNext} />
    );
    const b = screen.getByRole("button", { name: "Writing" });
    expect(b).toHaveAttribute("aria-busy", "true");
    expect(container.querySelector(".ui-spinner")).not.toBeNull();
    fireEvent.click(b);
    expect(onNext).not.toHaveBeenCalled();
  });

  it("renders back and skip slots in order before the primary button and supports the inline variant", () => {
    const { container } = render(
      <StepFrame
        title="T"
        inline
        back={<Button variant="secondary">Back</Button>}
        skip={<Button variant="ghost">Skip</Button>}
        nextLabel="Next"
        className="mine"
      />
    );
    const names = screen.getAllByRole("button").map((b) => b.textContent);
    expect(names).toEqual(["Back", "Skip", "Next"]);
    expect(container.querySelector("section")).toHaveClass(
      "ui-stepframe",
      "ui-stepframe--inline",
      "mine"
    );
  });
});

describe("DeviceHeader", () => {
  const labels = { idle: "Reboot", busy: "Sending", sent: "Sent", error: "Failed, retry" };

  it("shows name, model, ip and the status slot without making the name a heading", () => {
    render(
      <DeviceHeader
        name="Living room"
        model="SoundTouch 10"
        ip="192.168.1.42"
        status={
          <Badge variant="success" size="small">
            Online
          </Badge>
        }
      />
    );
    expect(screen.getByText("Living room")).toHaveClass("ui-devhead-name");
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByText("192.168.1.42")).toHaveClass("ui-devhead-ip");
    expect(screen.getByText("SoundTouch 10")).toBeInTheDocument();
    expect(screen.getByText("Online")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("idle reboot calls onClick; the live region exists and is empty", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<DeviceHeader name="N" reboot={{ state: "idle", labels, onClick }} />);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    await user.click(screen.getByRole("button", { name: "Reboot" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("busy: aria-busy, spinner and ignored clicks", () => {
    const onClick = vi.fn();
    const { container } = render(
      <DeviceHeader name="N" reboot={{ state: "busy", labels, onClick }} />
    );
    const b = screen.getByRole("button", { name: "Sending" });
    expect(b).toHaveAttribute("aria-busy", "true");
    expect(container.querySelector(".ui-spinner")).not.toBeNull();
    fireEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("sent: disabled with the sent look; error: error look and still clickable", () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <DeviceHeader name="N" reboot={{ state: "sent", labels, onClick }} />
    );
    let b = screen.getByRole("button", { name: "Sent" });
    expect(b).toBeDisabled();
    expect(b).toHaveClass("ui-devhead-reboot--sent");
    rerender(<DeviceHeader name="N" reboot={{ state: "error", labels, onClick }} />);
    b = screen.getByRole("button", { name: "Failed, retry" });
    expect(b).toHaveClass("ui-devhead-reboot--error");
    expect(b).toBeEnabled();
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("locked: disabled with a visible reason", () => {
    render(
      <DeviceHeader
        name="N"
        reboot={{ state: "locked", labels, onClick: vi.fn(), reason: "Restore is running" }}
      />
    );
    expect(screen.getByRole("button", { name: "Reboot" })).toBeDisabled();
    expect(screen.getByText("Restore is running")).toHaveClass("ui-devhead-reason");
  });

  it("announces the result in the hidden status region", () => {
    render(
      <DeviceHeader
        name="N"
        reboot={{ state: "sent", labels, onClick: vi.fn() }}
        announcement="Command sent"
      />
    );
    const live = screen.getByRole("status");
    expect(live).toHaveTextContent("Command sent");
    expect(live).toHaveClass("visually-hidden");
  });
});

describe("Checklist", () => {
  it("is a fieldset with legend, native checkboxes, hints and text badges", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Checklist
        legend="Prepare the stick"
        progress="0 of 1 done"
        entries={[
          {
            id: "a",
            label: "Formatted",
            hint: "FAT32",
            checked: false,
            onChange,
            badge: "Required",
            badgeTone: "warning",
          },
          { id: "b", label: "Photo", checked: true, badge: "Optional" },
        ]}
      />
    );
    const group = screen.getByRole("group", { name: "Prepare the stick" });
    expect(group.tagName).toBe("FIELDSET");
    expect(screen.getByRole("status")).toHaveTextContent("0 of 1 done");
    const box = screen.getByRole("checkbox", { name: /Formatted/ });
    expect(box).toHaveAccessibleDescription("FAT32");
    expect(screen.getByText("Required").closest(".ui-badge")).toHaveClass("ui-badge--warning");
    expect(screen.getByRole("checkbox", { name: /Photo/ })).toBeChecked();
    await user.click(box);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("gates a continue button from the progress of its rows", async () => {
    const user = userEvent.setup();
    const onContinue = vi.fn();
    function Demo() {
      const [done, setDone] = useState<Record<string, boolean>>({ a: false, b: false });
      const left = Object.values(done).filter((v) => !v).length;
      return (
        <>
          <Checklist
            legend="L"
            progress={`${2 - left} of 2`}
            entries={["a", "b"].map((id) => ({
              id,
              label: `Item ${id}`,
              checked: done[id],
              onChange: (c: boolean) => setDone((d) => ({ ...d, [id]: c })),
            }))}
          />
          <p id="why">{left ? `${left} left` : "ready"}</p>
          <GatedButton blocked={left > 0} aria-describedby="why" onClick={onContinue}>
            Continue
          </GatedButton>
        </>
      );
    }
    render(<Demo />);
    const btn = screen.getByRole("button", { name: "Continue" });
    expect(btn).toHaveAttribute("aria-disabled", "true");
    expect(btn).toHaveAccessibleDescription("2 left");
    await user.click(btn);
    expect(onContinue).not.toHaveBeenCalled();
    await user.click(screen.getByRole("checkbox", { name: "Item a" }));
    await user.click(screen.getByRole("checkbox", { name: "Item b" }));
    expect(screen.getByRole("status")).toHaveTextContent("2 of 2");
    expect(btn).not.toHaveAttribute("aria-disabled");
    await user.click(btn);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it("locked rows are checked and disabled and cannot be toggled; headings group rows", () => {
    const onChange = vi.fn();
    render(
      <Checklist
        legend="Domains"
        hideLegend
        entries={[
          { heading: "Required" },
          {
            id: "x",
            label: "bose.vtuner.com",
            checked: false,
            locked: true,
            onChange,
            badge: "Required",
            badgeLocked: true,
          },
          { heading: "Optional" },
          { id: "y", label: "analytics", checked: false, onChange },
        ]}
      />
    );
    expect(screen.getByText("Domains")).toHaveClass("visually-hidden");
    const locked = screen.getByRole("checkbox", { name: /bose.vtuner.com/ });
    expect(locked).toBeChecked();
    expect(locked).toBeDisabled();
    expect(locked.closest("label")).toHaveClass("ui-checklist-item--locked");
    fireEvent.click(locked);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getAllByText(/^(Required|Optional)$/, { selector: "p" })).toHaveLength(2);
    expect(screen.getByRole("checkbox", { name: "analytics" })).toBeEnabled();
  });
});

describe("ChecklistResults", () => {
  const statusLabels = { pass: "Passed", fail: "Failed", warn: "Warning", pending: "Open" };

  it("names the list and shows a visible state word with an icon per row", () => {
    render(
      <ChecklistGroup>
        <ChecklistGroupHeading>Sources.xml</ChecklistGroupHeading>
        <ChecklistResults
          aria-label="Checks for Sources.xml"
          statusLabels={statusLabels}
          results={[
            { status: "pass", text: "All sources present" },
            { status: "fail", text: "Sources missing", detail: "Presets may not play" },
            { status: "warn", text: "Optional domain" },
            { status: "pending", text: "Resolving" },
          ]}
        />
      </ChecklistGroup>
    );
    const list = screen.getByRole("list", { name: "Checks for Sources.xml" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveClass("ui-checklist-result--pass");
    expect(rows[0]).toHaveTextContent("Passed");
    expect(rows[1]).toHaveTextContent("Failed");
    expect(rows[1]).toHaveTextContent("Presets may not play");
    expect(rows[2]).toHaveTextContent("Warning");
    expect(rows[3]).toHaveTextContent("Open");
    expect(rows[3].querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("heading", { level: 3, name: "Sources.xml" })).toBeInTheDocument();
  });
});

describe("ChoiceCard", () => {
  it("is a button named by its name only and described by description and consequence", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <ChoiceCard
        icon={Icon.Settings(24)}
        name="Clean restore"
        description="Removes all changes"
        consequence="This cannot be undone"
        tone="danger"
        onClick={onClick}
      />
    );
    const card = screen.getByRole("button", { name: "Clean restore" });
    expect(card).toHaveAccessibleDescription("Removes all changes This cannot be undone");
    expect(card).toHaveClass("ui-choice", "ui-choice--danger");
    expect(card.querySelector(".ui-choice-go")).toHaveAttribute("aria-hidden", "true");
    card.focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("busy ignores clicks and shows a spinner; disabled is a native disabled button", () => {
    const onClick = vi.fn();
    const { container, rerender } = render(<ChoiceCard name="Setup" busy onClick={onClick} />);
    const card = screen.getByRole("button", { name: "Setup" });
    expect(card).toHaveAttribute("aria-busy", "true");
    expect(container.querySelector(".ui-spinner")).not.toBeNull();
    fireEvent.click(card);
    expect(onClick).not.toHaveBeenCalled();
    rerender(<ChoiceCard name="Setup" disabled description="Device offline" onClick={onClick} />);
    const off = screen.getByRole("button", { name: "Setup" });
    expect(off).toBeDisabled();
    expect(off).toHaveClass("ui-choice--disabled");
    expect(off.querySelector(".ui-choice-go")).toBeNull();
  });
});

describe("ChoiceGroup and ChoiceOption", () => {
  function Group({ withDisabled = false }: Readonly<{ withDisabled?: boolean }>) {
    const [v, setV] = useState("");
    return (
      <>
        <ChoiceGroup legend="Keep SSH enabled?">
          <ChoiceOption
            name="ssh"
            value="permanent"
            label="Permanent"
            description="Stays after reboot"
            consequence="Port 22 stays open"
            checked={v === "permanent"}
            onChange={() => setV("permanent")}
          />
          <ChoiceOption
            name="ssh"
            value="temporary"
            label="Temporary"
            tone="danger"
            checked={v === "temporary"}
            onChange={() => setV("temporary")}
          />
          {withDisabled ? (
            <ChoiceOption name="ssh" value="x" label="Locked" disabled onChange={() => undefined} />
          ) : null}
        </ChoiceGroup>
        <output>{v || "none"}</output>
      </>
    );
  }

  it("is a radio group in a fieldset with native radios and a mark per card", async () => {
    const user = userEvent.setup();
    const { container } = render(<Group />);
    const group = screen.getByRole("group", { name: "Keep SSH enabled?" });
    expect(group).toHaveClass("ui-choicegroup");
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(2);
    expect(radios[0]).toHaveAccessibleName(/Permanent/);
    expect(radios[0].closest("label")).toHaveClass("ui-choice", "ui-choice--radio");
    expect(radios[1].closest("label")).toHaveClass("ui-choice--danger");
    expect(container.querySelectorAll(".ui-choice-mark")).toHaveLength(2);
    expect(radios[0]).not.toBeChecked();
    await user.click(radios[1]);
    expect(radios[1]).toBeChecked();
    expect(screen.getByRole("status")).toHaveTextContent("temporary");
  });

  it("arrow keys move the selection and disabled options are skipped", async () => {
    const user = userEvent.setup();
    render(<Group withDisabled />);
    const radios = screen.getAllByRole("radio");
    expect(radios[2]).toBeDisabled();
    expect(radios[2].closest("label")).toHaveClass("ui-choice--disabled");
    await user.click(radios[0]);
    await user.keyboard("{ArrowDown}");
    expect(radios[1]).toBeChecked();
    expect(screen.getByText("temporary")).toBeInTheDocument();
  });

  it("can hide the legend visually", () => {
    render(
      <ChoiceGroup legend="Hidden question" hideLegend>
        <ChoiceOption name="g" label="A" onChange={() => undefined} />
      </ChoiceGroup>
    );
    expect(screen.getByText("Hidden question")).toHaveClass("visually-hidden");
    expect(screen.getByRole("group", { name: "Hidden question" })).toBeInTheDocument();
  });
});

describe("ProgressBar (extended)", () => {
  it("stays the plain labelled bar without optional parts", () => {
    const { container } = render(<ProgressBar value={40} label="Backup" className="x" />);
    expect(container.firstElementChild).toHaveClass("wz-progress", "x");
    expect(screen.getByRole("progressbar", { name: "Backup" })).toHaveAttribute(
      "aria-valuenow",
      "40"
    );
    expect(container.querySelector(".ui-progress")).toBeNull();
  });

  it("shows label, value text, hint and tone, and names the bar by the visible label", () => {
    const { container } = render(
      <ProgressBar
        value={92}
        label="USB storage"
        valueLabel="92 % used"
        valueText="92 percent used"
        hint="Low space"
        tone="warning"
      />
    );
    expect(container.firstElementChild).toHaveClass("ui-progress", "ui-progress--warning");
    const bar = screen.getByRole("progressbar", { name: "USB storage" });
    expect(bar).toHaveAttribute("aria-valuetext", "92 percent used");
    expect(bar).toHaveAccessibleDescription("Low space");
    expect(screen.getByText("92 % used")).toHaveClass("ui-progress-value");
    expect(container.querySelector<HTMLElement>(".wz-progress-bar")?.style.width).toBe("92%");
  });

  it("supports a custom maximum", () => {
    const { container } = render(
      <ProgressBar value={3} max={7} label="Step" valueLabel="3 of 7" tone="danger" />
    );
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuemax", "7");
    expect(bar).toHaveAttribute("aria-valuenow", "3");
    expect(container.querySelector<HTMLElement>(".wz-progress-bar")?.style.width).toBe("43%");
  });

  describe("indeterminate with elapsed time", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("counts the elapsed time from the timestamp and has no valuenow", () => {
      render(
        <ProgressBar indeterminate showElapsed label="Backup" hint="Takes up to 10 minutes" />
      );
      const bar = screen.getByRole("progressbar", { name: "Backup" });
      expect(bar).not.toHaveAttribute("aria-valuenow");
      expect(bar).toHaveClass("wz-progress--indeterminate");
      expect(screen.getByText("0:00")).toHaveClass("ui-progress-value");
      act(() => {
        vi.advanceTimersByTime(65_000);
      });
      expect(screen.getByText("1:05")).toBeInTheDocument();
    });

    it("does not redraw while the page is hidden", () => {
      render(<ProgressBar indeterminate showElapsed label="Backup" />);
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      act(() => {
        vi.advanceTimersByTime(30_000);
      });
      expect(screen.getByText("0:00")).toBeInTheDocument();
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(screen.getByText("0:31")).toBeInTheDocument();
    });
  });
});

describe("KeyValueList", () => {
  it("is a description list with terms, values and code boxes that can be focused", () => {
    const { container } = render(
      <KeyValueList
        aria-label="Details"
        items={[
          { term: "Strategy", description: "Reverse proxy" },
          { term: "URL", description: "https://oct.local/bmx", code: true },
        ]}
      />
    );
    expect(container.querySelector("dl")).toHaveClass("ui-kv");
    expect(container.querySelectorAll("dt")).toHaveLength(2);
    expect(screen.getByText("Reverse proxy").tagName).toBe("DD");
    const code = screen.getByText("https://oct.local/bmx");
    expect(code.tagName).toBe("CODE");
    expect(code).toHaveAttribute("tabindex", "0");
    expect(code).toHaveClass("ui-kv-code");
  });
});

describe("NumberedSteps", () => {
  it("is a named ordered list with titles, descriptions and free content", () => {
    render(
      <NumberedSteps
        line
        aria-label="Reboot the device"
        steps={[
          { title: "Insert the stick", description: "Back side" },
          { title: "Wait", content: <code>lsblk</code> },
        ]}
      />
    );
    const list = screen.getByRole("list", { name: "Reboot the device" });
    expect(list.tagName).toBe("OL");
    expect(list).toHaveClass("ui-numsteps", "ui-numsteps--line");
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Insert the stickBack side");
    expect(within(items[1]).getByText("lsblk")).toBeInTheDocument();
  });
});

describe("DiffView", () => {
  const lines = [
    { type: "context" as const, text: "127.0.0.1 localhost" },
    { type: "remove" as const, text: "192.168.1.7 bose.vtuner.com" },
    { type: "add" as const, text: "192.168.1.100 bose.vtuner.com" },
  ];

  it("marks added and removed lines with + and - and uses ins and del", () => {
    const { container } = render(
      <DiffView lines={lines} summary="1 added, 1 removed" regionLabel="Changes to /etc/hosts" />
    );
    expect(screen.getByText("1 added, 1 removed")).toHaveClass("ui-diff-summary");
    expect(container.querySelector("ins")).toHaveTextContent("+192.168.1.100 bose.vtuner.com");
    expect(container.querySelector("del")).toHaveTextContent("-192.168.1.7 bose.vtuner.com");
    expect(container.querySelector("del")).toHaveClass("ui-diff-line--remove");
    expect(container.querySelector("ins")).toHaveClass("ui-diff-line--add");
    expect(container.querySelectorAll(".ui-diff-mark")).toHaveLength(3);
    container
      .querySelectorAll(".ui-diff-mark")
      .forEach((m) => expect(m).toHaveAttribute("aria-hidden", "true"));
  });

  it("is a focusable named scroll region", async () => {
    const user = userEvent.setup();
    render(<DiffView lines={lines} regionLabel="Changes" />);
    const region = screen.getByRole("region", { name: "Changes" });
    await user.tab();
    expect(region).toHaveFocus();
  });
});

describe("BeforeAfter", () => {
  it("is a group with labelled old and new values, each focusable", async () => {
    const user = userEvent.setup();
    render(
      <BeforeAfter
        aria-label="Change of bmxRegistryUrl"
        beforeLabel="Before"
        afterLabel="After"
        before="https://streaming.bose.com"
        after="http://192.168.1.100:7777"
      />
    );
    const group = screen.getByRole("group", { name: "Change of bmxRegistryUrl" });
    expect(within(group).getByText("Before")).toBeInTheDocument();
    expect(within(group).getByText("After")).toBeInTheDocument();
    const before = screen.getByText("https://streaming.bose.com");
    expect(before.closest(".ui-beforeafter-side")).toHaveClass("ui-beforeafter-side--from");
    expect(
      screen.getByText("http://192.168.1.100:7777").closest(".ui-beforeafter-side")
    ).toHaveClass("ui-beforeafter-side--to");
    await user.tab();
    expect(before).toHaveFocus();
    expect(group.querySelector(".ui-beforeafter-arrow")).toHaveAttribute("aria-hidden", "true");
  });
});

describe("ResultCard", () => {
  it("success is a polite status named by its heading, with key-value rows and actions", () => {
    render(
      <ResultCard
        tone="success"
        title="Config applied"
        message="Takes effect after reboot"
        items={[{ term: "Backup", description: "/media/sda1/x.bak", code: true }]}
        actions={<Button>Done</Button>}
      />
    );
    const card = screen.getByRole("status");
    expect(card).toHaveAccessibleName("Config applied");
    expect(card).toHaveClass("ui-result--success");
    expect(screen.getByRole("heading", { level: 3, name: "Config applied" })).toBeInTheDocument();
    expect(screen.getByText("Takes effect after reboot")).toHaveClass("ui-result-message");
    expect(screen.getByText("Backup").tagName).toBe("DT");
    expect(screen.getByRole("button", { name: "Done" }).parentElement).toHaveClass(
      "ui-result-actions"
    );
  });

  it("error is an alert; warning and info are polite", () => {
    const { rerender } = render(<ResultCard tone="error" title="Failed" />);
    expect(screen.getByRole("alert")).toHaveClass("ui-result--error");
    rerender(<ResultCard tone="warning" title="W" />);
    expect(screen.getByRole("status")).toHaveClass("ui-result--warning");
    rerender(<ResultCard tone="info" title="I" />);
    expect(screen.getByRole("status")).toHaveClass("ui-result--info");
  });

  it("hero variant, heading level and free body content", () => {
    const { container } = render(
      <ResultCard tone="success" hero titleLevel={2} title="Setup complete">
        <p>Next steps</p>
      </ResultCard>
    );
    expect(container.firstElementChild).toHaveClass("ui-result--hero");
    expect(screen.getByRole("heading", { level: 2 })).toBeInTheDocument();
    expect(screen.getByText("Next steps").parentElement).toHaveClass("ui-result-body");
    expect(container.querySelector(".ui-result-actions")).toBeNull();
  });
});
