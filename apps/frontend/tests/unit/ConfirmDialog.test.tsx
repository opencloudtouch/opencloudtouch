import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import ConfirmDialog from "../../src/components/ConfirmDialog";

describe("ConfirmDialog", () => {
  const defaultProps = {
    open: true,
    message: "Möchten Sie dieses Preset wirklich löschen?",
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
  };

  beforeEach(() => {
    defaultProps.onConfirm.mockClear();
    defaultProps.onCancel.mockClear();
  });

  describe("Visibility", () => {
    it("renders nothing when closed", () => {
      const { container } = render(
        <ConfirmDialog {...defaultProps} open={false} />,
      );
      expect(container.firstChild).toBeNull();
    });

    it("renders dialog when open", () => {
      render(<ConfirmDialog {...defaultProps} />);
      expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    });
  });

  describe("Content", () => {
    it("shows default title and button labels", () => {
      render(<ConfirmDialog {...defaultProps} />);
      expect(screen.getByText("Confirm", { selector: "h2" })).toBeInTheDocument();
      expect(screen.getByTestId("confirm-dialog-confirm")).toHaveTextContent("Confirm");
      expect(screen.getByTestId("confirm-dialog-cancel")).toHaveTextContent("Cancel");
      expect(screen.getByText(defaultProps.message)).toBeInTheDocument();
    });

    it("uses custom title and button labels", () => {
      render(
        <ConfirmDialog
          {...defaultProps}
          title="Löschen"
          confirmLabel="Ja, löschen"
          cancelLabel="Nein"
        />,
      );
      expect(screen.getByText("Löschen")).toBeInTheDocument();
      expect(screen.getByText("Ja, löschen")).toBeInTheDocument();
      expect(screen.getByText("Nein")).toBeInTheDocument();
    });
  });

  describe("User Interactions", () => {
    it("calls onConfirm when confirm button is clicked", () => {
      render(<ConfirmDialog {...defaultProps} />);
      fireEvent.click(screen.getByTestId("confirm-dialog-confirm"));
      expect(defaultProps.onConfirm).toHaveBeenCalledTimes(1);
      expect(defaultProps.onCancel).not.toHaveBeenCalled();
    });

    it("calls onCancel when cancel button is clicked", () => {
      render(<ConfirmDialog {...defaultProps} />);
      fireEvent.click(screen.getByTestId("confirm-dialog-cancel"));
      expect(defaultProps.onCancel).toHaveBeenCalledTimes(1);
      expect(defaultProps.onConfirm).not.toHaveBeenCalled();
    });

    it("calls onCancel when overlay is clicked", () => {
      render(<ConfirmDialog {...defaultProps} />);
      fireEvent.click(screen.getByTestId("confirm-dialog-overlay"));
      expect(defaultProps.onCancel).toHaveBeenCalledTimes(1);
    });

    it("does NOT call onCancel when dialog body is clicked (stopPropagation)", () => {
      render(<ConfirmDialog {...defaultProps} />);
      fireEvent.click(screen.getByRole("alertdialog"));
      expect(defaultProps.onCancel).not.toHaveBeenCalled();
    });

    it("calls onCancel once when the native dialog is cancelled (Escape)", () => {
      render(<ConfirmDialog {...defaultProps} />);
      const cancel = new Event("cancel", { cancelable: true });
      screen.getByRole("alertdialog").dispatchEvent(cancel);
      expect(cancel.defaultPrevented).toBe(true); // React state stays the single source of truth
      expect(defaultProps.onCancel).toHaveBeenCalledTimes(1);
    });

    it("calls onCancel when the close button of the header is clicked", () => {
      render(<ConfirmDialog {...defaultProps} />);
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      expect(defaultProps.onCancel).toHaveBeenCalledTimes(1);
      expect(defaultProps.onConfirm).not.toHaveBeenCalled();
    });

    it("does not call onCancel on non-Escape key on overlay", () => {
      render(<ConfirmDialog {...defaultProps} />);
      const overlay = screen.getByTestId("confirm-dialog-overlay");
      fireEvent.keyDown(overlay, { key: "Enter" });
      expect(defaultProps.onCancel).not.toHaveBeenCalled();
    });
  });

  it("shows and focuses only OK for informational dialogs", () => {
    render(
      <ConfirmDialog
        {...defaultProps}
        showCancelButton={false}
        confirmLabel="OK"
      />,
    );
    expect(screen.queryByTestId("confirm-dialog-cancel")).not.toBeInTheDocument();
    const ok = screen.getByRole("button", { name: "OK" });
    expect(ok).toHaveFocus();
    fireEvent.click(ok);
    expect(defaultProps.onConfirm).toHaveBeenCalledTimes(1);
  });

  describe("Accessibility", () => {
    it("has correct ARIA attributes", () => {
      render(<ConfirmDialog {...defaultProps} />);
      const dialog = screen.getByRole("alertdialog");
      expect(dialog.tagName).toBe("DIALOG");
      expect(dialog).toHaveAttribute("open");
      expect(dialog).not.toHaveAttribute("aria-modal");
      const titleId = dialog.getAttribute("aria-labelledby")!;
      const messageId = dialog.getAttribute("aria-describedby")!;
      expect(document.getElementById(titleId)).toHaveTextContent("Confirm");
      expect(document.getElementById(messageId)).toHaveTextContent(defaultProps.message);
    });

    it("gives two dialogs on a page different ids", () => {
      render(
        <>
          <ConfirmDialog {...defaultProps} title="One" />
          <ConfirmDialog {...defaultProps} title="Two" />
        </>,
      );
      const [first, second] = screen.getAllByRole("alertdialog");
      expect(first!.getAttribute("aria-labelledby")).not.toBe(second!.getAttribute("aria-labelledby"));
    });

    it("a destructive confirmation carries an icon in the header, not only a red button", () => {
      const { container } = render(<ConfirmDialog {...defaultProps} destructive />);
      expect(container.querySelector(".dlg-icon--danger svg")).toBeInTheDocument();
      expect(screen.getByTestId("confirm-dialog-confirm")).toHaveClass("btn-danger");
      expect(screen.getByTestId("confirm-dialog-cancel")).toHaveFocus();
    });

    it("focuses cancel button on open (safe default)", () => {
      render(<ConfirmDialog {...defaultProps} />);
      expect(screen.getByTestId("confirm-dialog-cancel")).toHaveFocus();
    });
  });
});
