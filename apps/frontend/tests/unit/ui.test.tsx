/**
 * Component catalog (src/ui): one reusable implementation per pattern, built on the shared ui-base.css classes.
 * Behaviour under test: variants map to the shared classes, accessible names, states (busy, invalid, pressed, disabled).
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  Alert,
  Badge,
  Button,
  Card,
  Chip,
  ChipGroup,
  Field,
  Heading,
  ProgressBar,
  Select,
  Spinner,
  Text,
  TextArea,
  TextInput,
} from "../../src/ui";

describe("Button", () => {
  it("renders a real button of type button with the primary variant by default", () => {
    render(<Button>Save</Button>);
    const b = screen.getByRole("button", { name: "Save" });
    expect(b).toHaveAttribute("type", "button");
    expect(b).toHaveClass("btn", "btn-primary");
  });

  it.each([
    ["secondary", "btn-secondary"],
    ["outline", "btn-outline"],
    ["ghost", "btn-ghost"],
    ["danger", "btn-danger"],
    ["danger-outline", "btn-danger-outline"],
  ] as const)("maps variant %s to %s", (variant, cls) => {
    render(<Button variant={variant}>x</Button>);
    expect(screen.getByRole("button")).toHaveClass(cls);
  });

  it("small size and block-on-phone add their modifiers", () => {
    render(
      <Button size="sm" blockOnPhone>
        x
      </Button>
    );
    expect(screen.getByRole("button")).toHaveClass("btn-sm", "btn-block-phone");
  });

  it("large size and block add their modifiers", () => {
    render(
      <Button size="lg" block>
        x
      </Button>
    );
    expect(screen.getByRole("button")).toHaveClass("btn-lg", "btn-block");
  });

  it("loading sets aria-busy, disables the button and shows a spinner", () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Save
      </Button>
    );
    const b = screen.getByRole("button", { name: /Save/ });
    expect(b).toHaveAttribute("aria-busy", "true");
    expect(b).toBeDisabled();
    expect(b.querySelector(".spinner-small")).not.toBeNull();
    fireEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("an icon-only button needs and uses an accessible name", () => {
    render(<Button iconOnly aria-label="Delete" icon={<svg data-testid="i" />} />);
    const b = screen.getByRole("button", { name: "Delete" });
    expect(b).toHaveClass("btn-icon");
    expect(screen.getByTestId("i")).toBeInTheDocument();
  });

  it("calls onClick and forwards the native type", () => {
    const onClick = vi.fn();
    render(
      <Button type="submit" onClick={onClick}>
        Go
      </Button>
    );
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button")).toHaveAttribute("type", "submit");
  });
});

describe("Spinner", () => {
  it("is hidden from assistive tech unless given a label", () => {
    const { container, rerender } = render(<Spinner />);
    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
    rerender(<Spinner label="Loading" />);
    expect(screen.getByRole("status", { name: "Loading" })).toBeInTheDocument();
  });
});

describe("Card, Heading and Text", () => {
  it("Card renders the shared surface and can change its element", () => {
    render(
      <Card as="section" aria-label="Info">
        body
      </Card>
    );
    const c = screen.getByLabelText("Info");
    expect(c.tagName).toBe("SECTION");
    expect(c).toHaveClass("ui-card");
  });

  it("Heading level sets the element and the visual style independently", () => {
    render(
      <Heading level={2} look="h3">
        Title
      </Heading>
    );
    const h = screen.getByRole("heading", { level: 2, name: "Title" });
    expect(h).toHaveClass("ui-h3");
  });

  it("Text supports the small and mono looks", () => {
    render(
      <Text look="small" data-testid="t">
        hint
      </Text>
    );
    expect(screen.getByTestId("t")).toHaveClass("ui-small");
    render(
      <Text look="mono" data-testid="m">
        192.168.1.20
      </Text>
    );
    expect(screen.getByTestId("m")).toHaveClass("ui-mono");
  });
});

describe("Alert", () => {
  it("info and success use role status, warning too; error uses role alert", () => {
    const { rerender } = render(<Alert variant="info">hello</Alert>);
    expect(screen.getByRole("status")).toHaveClass("wz-status");
    rerender(<Alert variant="success">ok</Alert>);
    expect(screen.getByRole("status")).toHaveClass("wz-status--success");
    rerender(<Alert variant="warning">careful</Alert>);
    expect(screen.getByRole("status")).toHaveClass("wz-status--warning");
    rerender(<Alert variant="error">broken</Alert>);
    expect(screen.getByRole("alert")).toHaveClass("wz-status--error");
  });

  it("shows the title, the body and an icon that is hidden from assistive tech", () => {
    const { container } = render(
      <Alert variant="error" title="Connection failed">
        Check the network.
      </Alert>
    );
    expect(screen.getByText("Connection failed")).toHaveClass("wz-status-title");
    expect(screen.getByText("Check the network.")).toBeInTheDocument();
    expect(container.querySelector(".wz-icon")).toHaveAttribute("aria-hidden", "true");
  });

  it("renders a labelled close button only when onClose is given", () => {
    const onClose = vi.fn();
    const { rerender } = render(<Alert variant="info">x</Alert>);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(
      <Alert variant="info" onClose={onClose} closeLabel="Dismiss">
        x
      </Alert>
    );
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("Badge", () => {
  it("shows its text with the variant and size classes", () => {
    render(
      <Badge variant="success" size="small">
        Configured
      </Badge>
    );
    const b = screen.getByText("Configured").closest(".ui-badge");
    expect(b).toHaveClass("ui-badge--success", "ui-badge--small");
  });

  it("an icon-only badge exposes its label as an image name", () => {
    render(<Badge variant="danger" icon={<svg />} iconOnly label="Failed" />);
    expect(screen.getByRole("img", { name: "Failed" })).toBeInTheDocument();
  });
});

describe("Chip and ChipGroup", () => {
  it("a chip is a toggle button that reports its pressed state", () => {
    const onClick = vi.fn();
    render(
      <Chip pressed onClick={onClick}>
        Radio
      </Chip>
    );
    const c = screen.getByRole("button", { name: "Radio" });
    expect(c).toHaveAttribute("aria-pressed", "true");
    expect(c).toHaveClass("ui-chip");
    fireEvent.click(c);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("ChipGroup is a named group", () => {
    render(
      <ChipGroup label="Source">
        <Chip pressed={false}>A</Chip>
      </ChipGroup>
    );
    expect(screen.getByRole("group", { name: "Source" })).toHaveClass("ui-chips");
  });
});

describe("Field and controls", () => {
  it("connects label, hint and control", () => {
    render(
      <Field label="Speaker address" hint="Example: 192.168.1.20">
        <TextInput />
      </Field>
    );
    const input = screen.getByLabelText("Speaker address");
    expect(input).toHaveClass("ui-input");
    expect(input).toHaveAccessibleDescription("Example: 192.168.1.20");
  });

  it("an error marks the control invalid and is announced with the description", () => {
    render(
      <Field label="IP" error="Enter a full address">
        <TextInput />
      </Field>
    );
    const input = screen.getByLabelText("IP");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Enter a full address");
  });

  it("TextArea and Select reuse the same wiring", () => {
    render(
      <>
        <Field label="Notes">
          <TextArea />
        </Field>
        <Field label="Mode">
          <Select>
            <option value="a">A</option>
          </Select>
        </Field>
      </>
    );
    expect(screen.getByLabelText("Notes")).toHaveClass("ui-textarea");
    expect(screen.getByLabelText("Mode")).toHaveClass("ui-select");
  });

  it("a control passes its own props and value through", () => {
    const onChange = vi.fn();
    render(
      <Field label="Name">
        <TextInput value="Kitchen" onChange={onChange} disabled />
      </Field>
    );
    const input = screen.getByLabelText("Name");
    expect(input).toHaveValue("Kitchen");
    expect(input).toBeDisabled();
  });
});

describe("ProgressBar", () => {
  it("reports a determinate value", () => {
    render(<ProgressBar value={40} label="Backup" />);
    const p = screen.getByRole("progressbar", { name: "Backup" });
    expect(p).toHaveAttribute("aria-valuenow", "40");
    expect(p).toHaveAttribute("aria-valuemin", "0");
    expect(p).toHaveAttribute("aria-valuemax", "100");
  });

  it("clamps the value and has no valuenow when indeterminate", () => {
    const { rerender } = render(<ProgressBar value={150} label="x" />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    rerender(<ProgressBar indeterminate label="x" />);
    const p = screen.getByRole("progressbar");
    expect(p).not.toHaveAttribute("aria-valuenow");
    expect(p).toHaveClass("wz-progress--indeterminate");
  });
});
