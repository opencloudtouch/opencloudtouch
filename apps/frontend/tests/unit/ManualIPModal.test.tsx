/**
 * Tests for ManualIPModal — dismissal (Escape, backdrop) and a11y attributes of the shared Modal.
 *
 * Covers: native dialog cancel event, overlay click, role/aria attributes.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ManualIPModal from "../../src/components/ManualIPModal";
import { ApiError } from "../../src/api/types";
import { i18next } from "../../src/i18n";

const mockMutateAsync = vi.hoisted(() => vi.fn());
const storedIps = vi.hoisted(() => ({
  current: {} as { data?: string[]; isError?: boolean; refetch?: () => Promise<unknown> },
}));

// Mock the settings hooks
vi.mock("../../src/hooks/useSettings", () => ({
  useManualIPs: () => storedIps.current,
  useSetManualIPs: () => ({ mutateAsync: mockMutateAsync, isPending: false }),
}));

describe("ManualIPModal", () => {
  const mockOnClose = vi.fn();

  beforeEach(() => {
    mockOnClose.mockClear();
    storedIps.current = { data: ["192.168.1.100"] };
    mockMutateAsync.mockReset();
    mockMutateAsync.mockResolvedValue(undefined);
  });

  it("renders nothing when closed", () => {
    const { container } = render(<ManualIPModal isOpen={false} onClose={mockOnClose} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders modal content when open", () => {
    render(<ManualIPModal isOpen={true} onClose={mockOnClose} />);
    expect(screen.getByText("Manual IP configuration")).toBeInTheDocument();
  });

  it("calls onClose when the dimmed overlay is clicked", () => {
    render(<ManualIPModal isOpen={true} onClose={mockOnClose} />);
    const overlay = document.querySelector('[data-test="modal-overlay"]')!;
    fireEvent.click(overlay);
    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });

  it("does not close when modal content is clicked", () => {
    render(<ManualIPModal isOpen={true} onClose={mockOnClose} />);
    const content = document.querySelector('[data-test="modal-content"]')!;
    fireEvent.click(content);
    expect(mockOnClose).not.toHaveBeenCalled();
  });

  it("calls onClose when the native dialog is cancelled (Escape)", () => {
    render(<ManualIPModal isOpen={true} onClose={mockOnClose} />);
    const dialog = document.querySelector("dialog")!;
    const cancel = new Event("cancel", { cancelable: true });
    dialog.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true); // React state stays the single source of truth
    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });

  it("does not close on an Enter key press on the overlay", () => {
    render(<ManualIPModal isOpen={true} onClose={mockOnClose} />);
    const overlay = document.querySelector('[data-test="modal-overlay"]')!;
    fireEvent.keyDown(overlay, { key: "Enter" });
    expect(mockOnClose).not.toHaveBeenCalled();
  });

  it("overlay is presentational for a11y", () => {
    render(<ManualIPModal isOpen={true} onClose={mockOnClose} />);
    const overlay = document.querySelector('[data-test="modal-overlay"]')!;
    expect(overlay).toHaveAttribute("role", "presentation");
  });

  it("uses a native modal dialog element labelled by its title", () => {
    render(<ManualIPModal isOpen={true} onClose={mockOnClose} />);
    const dialog = document.querySelector("dialog")!;
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute("open");
    expect(dialog).not.toHaveAttribute("role");
    expect(dialog).not.toHaveAttribute("aria-modal");
    expect(dialog).toHaveAttribute("aria-labelledby", "manual-ip-title");
    expect(document.getElementById("manual-ip-title")).toHaveTextContent("Manual IP configuration");
  });

  it("pre-fills with existing IPs on open", () => {
    render(<ManualIPModal isOpen={true} onClose={mockOnClose} />);
    const textarea = screen.getByRole("textbox");
    expect(textarea).toHaveValue("192.168.1.100");
  });

  it("shows the translated message for a coded API error on save", async () => {
    mockMutateAsync.mockRejectedValue(
      new ApiError("Device unreachable: 192.168.1.100", { status: 503, code: "device_unreachable" })
    );
    render(<ManualIPModal isOpen={true} onClose={mockOnClose} />);
    fireEvent.click(screen.getByRole("button", { name: i18next.t("manualIpModal.save") }));

    expect(await screen.findByText(i18next.t("errors.api.device_unreachable"))).toBeInTheDocument();
    expect(screen.queryByText(/Device unreachable: 192/)).not.toBeInTheDocument();
  });

  it("falls back to the fixed save error for an error without code", async () => {
    mockMutateAsync.mockRejectedValue(new Error("boom"));
    render(<ManualIPModal isOpen={true} onClose={mockOnClose} />);
    fireEvent.click(screen.getByRole("button", { name: i18next.t("manualIpModal.save") }));

    await waitFor(() =>
      expect(screen.getByText(i18next.t("manualIpModal.saveError"))).toBeInTheDocument()
    );
  });

  const field = () => screen.getByLabelText<HTMLTextAreaElement>("IP addresses");
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

  it("keeps the visible label of a filled field and names the close button for the mouse too (UA-077, UA-074)", () => {
    render(<ManualIPModal isOpen={true} onClose={mockOnClose} />);
    expect(field()).toHaveValue("192.168.1.100");
    expect(screen.getByText("IP addresses", { selector: "label" })).toBeVisible();
    const close = screen.getByRole("button", { name: "Close" });
    expect(close).toHaveAttribute("title", "Close");
  });

  it("checks the addresses when the field is left, not on every key (UA-121)", () => {
    render(<ManualIPModal isOpen={true} onClose={mockOnClose} />);
    fireEvent.change(field(), { target: { value: "19" } });
    expect(screen.queryByText(/Invalid format/)).toBeNull();
    fireEvent.blur(field());
    expect(screen.getByText("Invalid format: 19")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(field()).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(field(), { target: { value: "192" } });
    expect(screen.queryByText(/Invalid format/)).toBeNull();
  });

  it("refuses an impossible address and returns to the field (UA-121)", () => {
    render(<ManualIPModal isOpen={true} onClose={mockOnClose} />);
    fireEvent.change(field(), { target: { value: "999.1.1.1\n10.0.0.1" } });
    save();
    expect(screen.getByText("Invalid format: 999.1.1.1")).toBeInTheDocument();
    expect(field()).toHaveFocus();
    expect(mockMutateAsync).not.toHaveBeenCalled();
  });

  it("closes at once after saving and tells the page (UA-121)", async () => {
    const onSaved = vi.fn();
    render(<ManualIPModal isOpen={true} onClose={mockOnClose} onSaved={onSaved} />);
    save();
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });

  it("cannot erase a stored list that did not load (UA-122)", () => {
    const refetch = vi.fn(async () => undefined);
    storedIps.current = { isError: true, refetch };
    render(<ManualIPModal isOpen={true} onClose={mockOnClose} />);
    expect(screen.getByRole("alert")).toHaveTextContent("The saved addresses could not be loaded");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("fills the untouched field when the stored list arrives late (UA-122)", () => {
    storedIps.current = {};
    const { rerender } = render(<ManualIPModal isOpen={true} onClose={mockOnClose} />);
    expect(field()).toHaveAttribute("readonly");
    expect(screen.getByText("Loading saved addresses …")).toBeInTheDocument();
    storedIps.current = { data: ["10.0.0.7"] };
    rerender(<ManualIPModal isOpen={true} onClose={mockOnClose} />);
    expect(field()).toHaveValue("10.0.0.7");
    expect(field()).not.toHaveAttribute("readonly");
  });
});
