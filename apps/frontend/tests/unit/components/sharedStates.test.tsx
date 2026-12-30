/**
 * Shared building blocks: loading, empty and error state, switch, setting row, back link, busy props.
 */
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import Loading from "../../../src/components/Loading";
import EmptyNotice from "../../../src/components/EmptyNotice";
import LoadError from "../../../src/components/LoadError";
import Switch from "../../../src/components/Switch";
import SettingRow from "../../../src/components/SettingRow";
import BackLink from "../../../src/components/BackLink";
import { Icon } from "../../../src/components/Icon";
import { busyProps } from "../../../src/utils/busy";

vi.mock("react-router", async () => await vi.importActual("react-router"));

describe("Loading", () => {
  it.each(["page", "line"] as const)("%s: a status with its label and exactly one spinner", (v) => {
    render(<Loading label="Loading alarms" variant={v} />);
    const status = screen.getByRole("status");
    expect(status.tagName).toBe("OUTPUT");
    expect(status).toHaveTextContent("Loading alarms");
    expect(status.querySelectorAll(".spinner, .wz-spinner")).toHaveLength(1);
  });
});

describe("EmptyNotice", () => {
  it("shows an icon, the sentence and the action; plain drops the frame", () => {
    const { container, rerender } = render(
      <EmptyNotice icon={Icon.Bell(32)} text="No alarms yet." action={<button>New alarm</button>} />
    );
    expect(screen.getByText("No alarms yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New alarm" })).toBeInTheDocument();
    expect(container.querySelector(".ui-state-icon svg")).not.toBeNull();
    expect(container.firstChild).not.toHaveClass("ui-state--plain");
    rerender(<EmptyNotice icon={Icon.Bell(32)} text="No alarms yet." plain />);
    expect(container.firstChild).toHaveClass("ui-state", "ui-state--plain");
  });
});

describe("LoadError", () => {
  it("shows an optional title as a heading", () => {
    render(
      <LoadError title="Error loading" headingLevel={1} message="Try again." onRetry={vi.fn()} />
    );
    expect(screen.getByRole("heading", { level: 1, name: "Error loading" })).toBeInTheDocument();
  });

  it.each(["page", "inline"] as const)("%s: Retry is an outline button", (variant) => {
    render(<LoadError message="Failed." onRetry={vi.fn()} variant={variant} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Failed.");
    expect(screen.getByRole("button", { name: "Retry" })).toHaveClass("btn-outline");
  });

  it("holds the focus while Retry runs (UA-066)", () => {
    const onRetry = vi.fn(() => expect(screen.getByRole("alert")).toHaveFocus());
    render(<LoadError message="Failed." onRetry={onRetry} />);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("hands the focus to the page when Retry swaps it for a loading view", () => {
    const view = (failed: boolean) => (
      <main id="main-content" tabIndex={-1}>
        {failed ? <LoadError message="Failed." onRetry={vi.fn()} /> : <Loading label="Loading" />}
      </main>
    );
    const { rerender } = render(view(true));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    rerender(view(false));
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("stays in the section it belongs to", () => {
    const view = (failed: boolean) => (
      <main id="main-content" tabIndex={-1}>
        <section aria-label="Recently played">
          <div>{failed && <LoadError variant="inline" message="Failed." onRetry={vi.fn()} />}</div>
        </section>
      </main>
    );
    const { rerender } = render(view(true));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    rerender(view(false));
    expect(screen.getByRole("region", { name: "Recently played" })).toHaveFocus();
  });

  it("stays in the dialog it is shown in", () => {
    const view = (failed: boolean) => (
      <div className="dlg-panel" data-testid="panel">
        {failed && <LoadError variant="inline" message="Failed." onRetry={vi.fn()} />}
      </div>
    );
    const { rerender } = render(view(true));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    rerender(view(false));
    expect(screen.getByTestId("panel")).toHaveFocus();
  });
});

describe("busyProps", () => {
  it("marks a running control without disabling it", () => {
    expect(busyProps(true)).toEqual({ "aria-disabled": true, "aria-busy": true });
    expect(busyProps(false)).toEqual({});
  });
});

describe("Switch", () => {
  const row = (props: Partial<React.ComponentProps<typeof Switch>> = {}) => {
    const onToggle = vi.fn();
    render(
      <SettingRow label="Auto standby" labelId="s" hint="Switches off after 20 minutes.">
        <Switch checked={false} labelledBy="s" onToggle={onToggle} {...props} />
      </SettingRow>
    );
    return { onToggle, control: screen.getByRole("switch", { name: "Auto standby" }) };
  };

  it("is named by its label, tells its state in a word and toggles", () => {
    const { onToggle, control } = row();
    expect(control).toHaveAttribute("aria-checked", "false");
    expect(control).toHaveTextContent("Off");
    fireEvent.click(control);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("keeps the focus while busy and sends nothing twice (UA-009)", () => {
    const { onToggle, control } = row({ checked: true, busy: true });
    expect(control).toBeEnabled();
    expect(control).toHaveAttribute("aria-busy", "true");
    expect(control.querySelector(".ui-spin")).not.toBeNull();
    act(() => control.focus());
    fireEvent.click(control);
    expect(onToggle).not.toHaveBeenCalled();
    expect(control).toHaveFocus();
  });

  it("is described by the hint of its row and by further reasons", () => {
    const { control } = row({ describedBy: "s-hint" });
    expect(control).toHaveAccessibleDescription("Switches off after 20 minutes.");
  });

  it("is natively disabled when the setting is not available", () => {
    expect(row({ disabled: true }).control).toBeDisabled();
  });
});

describe("SettingRow", () => {
  it("shows the result: saved, or the error with Retry", () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <SettingRow label="Bass" saved>
        <button>+</button>
      </SettingRow>
    );
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
    rerender(
      <SettingRow label="Bass" error="Not changed." onRetry={onRetry}>
        <button>+</button>
      </SettingRow>
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Not changed.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe("SettingRow: Retry goes away with its error (UA-066)", () => {
  const view = (failed: boolean, control: React.ReactNode) => (
    <section aria-label="Sound">
      <SettingRow label="Bass" error={failed ? "Not changed." : null} onRetry={vi.fn()}>
        {control}
      </SettingRow>
    </section>
  );
  const retryThen = (control: React.ReactNode) => {
    const { rerender } = render(view(true, control));
    act(() => screen.getByRole("button", { name: "Retry" }).focus());
    rerender(view(false, control));
  };

  it("the first usable control of the row takes the focus", () => {
    retryThen(
      <>
        <button aria-disabled="true">-</button>
        <button>+</button>
      </>
    );
    expect(screen.getByRole("button", { name: "+" })).toHaveFocus();
  });

  it("without a control the section takes it", () => {
    retryThen("…");
    expect(screen.getByRole("region", { name: "Sound" })).toHaveFocus();
  });

  it("a focus elsewhere stays", () => {
    const { rerender } = render(view(true, <button>+</button>));
    rerender(view(false, <button>+</button>));
    expect(document.body).toHaveFocus();
  });
});

describe("BackLink", () => {
  it("is a visible link with the name of its target", () => {
    render(
      <MemoryRouter>
        <BackLink to="/diagnostics" label="Diagnostics" />
      </MemoryRouter>
    );
    const link = screen.getByRole("link", { name: "Diagnostics" });
    expect(link).toHaveAttribute("href", "/diagnostics");
    expect(link).toHaveClass("ui-link", "pg-back");
  });
});
