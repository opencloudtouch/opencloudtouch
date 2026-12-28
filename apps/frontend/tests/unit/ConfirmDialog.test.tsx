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
      const { container } = render(<ConfirmDialog {...defaultProps} open={false} />);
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
        />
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

    it("calls onCancel once on Escape (the browser sends `cancel` to the top dialog)", () => {
      render(<ConfirmDialog {...defaultProps} />);
      fireEvent(screen.getByRole("alertdialog"), new Event("cancel", { cancelable: true }));
      expect(defaultProps.onCancel).toHaveBeenCalledTimes(1);
    });

    it("leaves the key itself to the browser, so a dialog behind it stays open (UA-050)", () => {
      render(<ConfirmDialog {...defaultProps} />);
      fireEvent.keyDown(document, { key: "Escape" });
      expect(defaultProps.onCancel).not.toHaveBeenCalled();
    });

    it("does not call onCancel on non-Escape key on overlay", () => {
      render(<ConfirmDialog {...defaultProps} />);
      const overlay = screen.getByTestId("confirm-dialog-overlay");
      fireEvent.keyDown(overlay, { key: "Enter" });
      expect(defaultProps.onCancel).not.toHaveBeenCalled();
    });
  });

  it("shows and focuses only OK for informational dialogs", () => {
    render(<ConfirmDialog {...defaultProps} showCancelButton={false} confirmLabel="OK" />);
    expect(screen.queryByTestId("confirm-dialog-cancel")).not.toBeInTheDocument();
    const ok = screen.getByRole("button", { name: "OK" });
    expect(ok).toHaveFocus();
    fireEvent.click(ok);
    expect(defaultProps.onConfirm).toHaveBeenCalledTimes(1);
  });

  describe("While the confirmed action runs (UA-048)", () => {
    it("shows the progress in the button and ignores further clicks, and Cancel becomes Close (UA-048)", () => {
      render(<ConfirmDialog {...defaultProps} cancelLabel="Cancel" busy busyLabel="Removing …" />);
      const confirm = screen.getByRole("button", { name: "Removing …" });
      expect(confirm).toHaveAttribute("aria-busy", "true");
      expect(confirm).toHaveAttribute("aria-disabled", "true");
      expect(confirm).toBeEnabled(); // it must keep the focus
      expect(confirm.querySelector(".spinner-small")).not.toBeNull();
      fireEvent.click(confirm);
      fireEvent.click(confirm);
      expect(defaultProps.onConfirm).not.toHaveBeenCalled();
      // it cannot stop the action any more: it only closes the dialog
      expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      expect(defaultProps.onCancel).toHaveBeenCalledTimes(1);
    });

    it("shows an error as an alert and keeps the dialog usable", () => {
      render(<ConfirmDialog {...defaultProps} error="Could not be removed." />);
      expect(screen.getByRole("alert")).toHaveTextContent("Could not be removed.");
      fireEvent.click(screen.getByTestId("confirm-dialog-confirm"));
      expect(defaultProps.onConfirm).toHaveBeenCalledTimes(1);
    });
  });

  describe("Accessibility", () => {
    it("has correct ARIA attributes", () => {
      render(<ConfirmDialog {...defaultProps} />);
      const dialog = screen.getByRole("alertdialog");
      expect(dialog.tagName).toBe("DIALOG");
      expect(dialog).toHaveAttribute("open");
      expect(dialog).not.toHaveAttribute("aria-modal");
      expect(dialog).toHaveAttribute("aria-labelledby", "confirm-dialog-title");
      expect(dialog).toHaveAttribute("aria-describedby", "confirm-dialog-message");
    });

    it("focuses cancel button on open (safe default)", () => {
      render(<ConfirmDialog {...defaultProps} />);
      expect(screen.getByTestId("confirm-dialog-cancel")).toHaveFocus();
    });
  });
});
