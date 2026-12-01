/**
 * Component catalog, round 2: form choices, navigation and layout building blocks.
 * Behaviour under test: native semantics, keyboard operation, accessible names and the shared class hooks.
 */
import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  Checkbox,
  Code,
  Disclosure,
  Divider,
  IconButton,
  Link,
  RadioGroup,
  Slider,
  Stack,
  StateBox,
  Switch,
  Table,
  Tabs,
  VisuallyHidden,
} from "../../src/ui";

describe("Checkbox", () => {
  it("is a native checkbox with its label and reports changes", () => {
    const onChange = vi.fn();
    render(<Checkbox label="Remember me" checked={false} onChange={onChange} />);
    const box = screen.getByRole("checkbox", { name: "Remember me" });
    fireEvent.click(box);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(box.closest("label")).toHaveClass("ui-check");
  });

  it("can carry a hint and a disabled state", () => {
    render(<Checkbox label="Backup" hint="Needs a USB stick" disabled defaultChecked />);
    const box = screen.getByRole("checkbox", { name: /Backup/ });
    expect(box).toBeDisabled();
    expect(box).toBeChecked();
    expect(box).toHaveAccessibleDescription("Needs a USB stick");
  });
});

describe("Switch", () => {
  it("is a checkbox with the switch role and toggles", () => {
    function Demo() {
      const [on, setOn] = useState(false);
      return <Switch label="Night mode" checked={on} onChange={(e) => setOn(e.target.checked)} />;
    }
    render(<Demo />);
    const sw = screen.getByRole("switch", { name: "Night mode" });
    expect(sw).not.toBeChecked();
    fireEvent.click(sw);
    expect(sw).toBeChecked();
  });
});

describe("RadioGroup", () => {
  const options = [
    { value: "a", label: "Option A" },
    { value: "b", label: "Option B", hint: "Slower" },
  ];

  it("is a named radio group with one selected option", () => {
    render(
      <RadioGroup
        legend="Mode"
        name="mode"
        value="a"
        options={options}
        onChange={() => undefined}
      />
    );
    expect(screen.getByRole("radiogroup", { name: "Mode" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Option A" })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Option B/ })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: /Option B/ })).toHaveAccessibleDescription("Slower");
  });

  it("calls onChange with the new value", () => {
    const onChange = vi.fn();
    render(
      <RadioGroup legend="Mode" name="mode" value="a" options={options} onChange={onChange} />
    );
    fireEvent.click(screen.getByRole("radio", { name: /Option B/ }));
    expect(onChange).toHaveBeenCalledWith("b");
  });
});

describe("Slider", () => {
  it("is a labelled range input that shows its value", () => {
    const onChange = vi.fn();
    render(<Slider label="Volume" min={0} max={100} value={40} onChange={onChange} />);
    const s = screen.getByRole("slider", { name: "Volume" });
    expect(s).toHaveValue("40");
    expect(screen.getByText("40")).toBeInTheDocument();
    fireEvent.change(s, { target: { value: "55" } });
    expect(onChange).toHaveBeenCalledWith(55);
  });
});

describe("Tabs", () => {
  const tabs = [
    { id: "one", label: "One", panel: <p>First panel</p> },
    { id: "two", label: "Two", panel: <p>Second panel</p> },
    { id: "three", label: "Three", panel: <p>Third panel</p> },
  ];

  it("follows the tab pattern: selected tab, panel, roving tabindex", () => {
    render(<Tabs label="Sections" tabs={tabs} value="one" onChange={() => undefined} />);
    expect(screen.getByRole("tablist", { name: "Sections" })).toBeInTheDocument();
    const one = screen.getByRole("tab", { name: "One" });
    const two = screen.getByRole("tab", { name: "Two" });
    expect(one).toHaveAttribute("aria-selected", "true");
    expect(one).toHaveAttribute("tabindex", "0");
    expect(two).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("First panel");
    expect(one).toHaveAttribute("aria-controls", screen.getByRole("tabpanel").id);
  });

  it("arrow keys, Home and End move the selection", () => {
    const onChange = vi.fn();
    render(<Tabs label="Sections" tabs={tabs} value="one" onChange={onChange} />);
    const one = screen.getByRole("tab", { name: "One" });
    fireEvent.keyDown(one, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("two");
    fireEvent.keyDown(one, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith("three");
    fireEvent.keyDown(one, { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith("three");
    fireEvent.keyDown(one, { key: "Home" });
    expect(onChange).toHaveBeenLastCalledWith("one");
  });

  it("clicking a tab selects it", () => {
    const onChange = vi.fn();
    render(<Tabs label="Sections" tabs={tabs} value="one" onChange={onChange} />);
    fireEvent.click(screen.getByRole("tab", { name: "Three" }));
    expect(onChange).toHaveBeenCalledWith("three");
  });
});

describe("Disclosure", () => {
  it("is a native details element with its summary and can start open", () => {
    const { container } = render(
      <Disclosure summary="No devices found?" defaultOpen>
        <p>Check the network.</p>
      </Disclosure>
    );
    const d = container.querySelector("details");
    expect(d).toHaveClass("ui-disclosure");
    expect(d).toHaveAttribute("open");
    expect(screen.getByText("No devices found?").closest("summary")).not.toBeNull();
  });
});

describe("Layout helpers", () => {
  it("Stack maps direction and gap to tokens", () => {
    render(
      <Stack direction="row" gap="md" wrap data-testid="s">
        <span>a</span>
      </Stack>
    );
    const s = screen.getByTestId("s");
    expect(s).toHaveStyle({
      display: "flex",
      flexDirection: "row",
      flexWrap: "wrap",
      gap: "var(--space-md)",
    });
  });

  it("Divider is a separator", () => {
    render(<Divider />);
    expect(screen.getByRole("separator")).toHaveClass("ui-divider");
  });

  it("VisuallyHidden keeps text for screen readers", () => {
    render(<VisuallyHidden>only for screen readers</VisuallyHidden>);
    expect(screen.getByText("only for screen readers")).toHaveClass("visually-hidden");
  });

  it("Code renders inline monospace text", () => {
    render(<Code>192.168.1.20</Code>);
    expect(screen.getByText("192.168.1.20").tagName).toBe("CODE");
  });
});

describe("Link", () => {
  it("an internal link is a plain anchor", () => {
    render(<Link href="/about">About</Link>);
    const a = screen.getByRole("link", { name: "About" });
    expect(a).toHaveClass("ui-link");
    expect(a).not.toHaveAttribute("target");
  });

  it("an external link opens in a new tab safely and says so", () => {
    render(
      <Link href="https://example.com" external externalLabel="opens in a new tab">
        Docs
      </Link>
    );
    const a = screen.getByRole("link", { name: "Docs (opens in a new tab)" });
    expect(a).toHaveAttribute("target", "_blank");
    expect(a).toHaveAttribute("rel", "noopener noreferrer");
  });
});

describe("IconButton", () => {
  it("is an icon-only button that needs its label", () => {
    const onClick = vi.fn();
    render(<IconButton label="Delete" icon={<svg />} onClick={onClick} />);
    const b = screen.getByRole("button", { name: "Delete" });
    expect(b).toHaveClass("btn", "btn-icon", "btn-ghost");
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalled();
  });
});

describe("Table", () => {
  it("renders a captioned table inside a keyboard-scrollable region", () => {
    render(
      <Table caption="Devices">
        <thead>
          <tr>
            <th scope="col">Name</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Kitchen</td>
          </tr>
        </tbody>
      </Table>
    );
    const region = screen.getByRole("region", { name: "Devices" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("table", { name: "Devices" })).toHaveClass("ui-table");
    expect(screen.getByRole("columnheader", { name: "Name" })).toBeInTheDocument();
  });
});

describe("StateBox", () => {
  it("shows icon, title, text and actions; error variant uses role alert", () => {
    const { rerender } = render(
      <StateBox title="No devices" actions={<button type="button">Search</button>}>
        Turn on your speakers.
      </StateBox>
    );
    expect(screen.getByRole("heading", { name: "No devices" })).toBeInTheDocument();
    expect(screen.getByText("Turn on your speakers.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(
      <StateBox variant="error" title="Failed">
        x
      </StateBox>
    );
    expect(screen.getByRole("alert")).toHaveClass("ui-state--error");
  });
});
