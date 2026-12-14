import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import Modal from "../../src/components/Modal";

function renderModal(props: Partial<React.ComponentProps<typeof Modal>> = {}) {
  return render(
    <Modal open onClose={vi.fn()} labelledBy="m-title" {...props}>
      <h2 id="m-title">Title</h2>
    </Modal>
  );
}

describe("Modal", () => {
  it("relies on the native dialog semantics (no redundant role or aria-modal)", () => {
    renderModal();
    const dialog = document.querySelector("dialog")!;
    expect(dialog).toHaveAttribute("open");
    expect(dialog).not.toHaveAttribute("role");
    expect(dialog).not.toHaveAttribute("aria-modal");
    expect(dialog).toHaveAttribute("aria-labelledby", "m-title");
    expect(screen.getByRole("dialog")).toBe(dialog);
  });

  it("keeps an explicit alertdialog role", () => {
    renderModal({ role: "alertdialog" });
    expect(screen.getByRole("alertdialog")).toBe(document.querySelector("dialog"));
  });

  it("renders nothing while closed", () => {
    renderModal({ open: false });
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("closes only the inner dialog on Esc in a nested dialog", () => {
    const outer = vi.fn();
    const inner = vi.fn();
    render(
      <Modal open onClose={outer} labelledBy="m-outer">
        <h2 id="m-outer">Outer</h2>
        <Modal open onClose={inner} labelledBy="m-inner">
          <h3 id="m-inner">Inner</h3>
        </Modal>
      </Modal>
    );

    screen
      .getByRole("dialog", { name: "Inner" })
      .dispatchEvent(new Event("cancel", { cancelable: true }));

    expect(inner).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
  });
  describe("backdrop click (FOUND-12)", () => {
    function setup(props: Partial<React.ComponentProps<typeof Modal>> = {}) {
      const onClose = vi.fn();
      render(
        <Modal open onClose={onClose} labelledBy="m-title" {...props}>
          <h2 id="m-title">Title</h2>
          <input aria-label="Name" />
        </Modal>
      );
      const overlay = document.querySelector(".dlg-overlay") as HTMLElement;
      const field = screen.getByRole("textbox", { name: "Name" });
      return { onClose, overlay, field };
    }

    it("closes when the press goes down and up on the backdrop", () => {
      const { onClose, overlay } = setup();
      fireEvent.pointerDown(overlay);
      fireEvent.pointerUp(overlay);
      fireEvent.click(overlay);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("stays open when the press starts in the panel and ends on the backdrop", () => {
      const { onClose, overlay, field } = setup();
      fireEvent.pointerDown(field);
      fireEvent.pointerUp(overlay);
      fireEvent.click(overlay); // the browser fires click on the common ancestor: the overlay
      expect(onClose).not.toHaveBeenCalled();
    });

    it("stays open when the press starts on the backdrop and ends in the panel", () => {
      const { onClose, overlay, field } = setup();
      fireEvent.pointerDown(overlay);
      fireEvent.pointerUp(field);
      fireEvent.click(overlay);
      expect(onClose).not.toHaveBeenCalled();
    });

    it("a stray press does not leak into the next backdrop click", () => {
      const { onClose, overlay, field } = setup();
      fireEvent.pointerDown(field);
      fireEvent.pointerUp(overlay);
      fireEvent.click(overlay);
      fireEvent.pointerDown(overlay);
      fireEvent.pointerUp(overlay);
      fireEvent.click(overlay);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("ignores clicks inside the panel and respects closeOnBackdrop=false", () => {
      const { onClose, overlay, field } = setup({ closeOnBackdrop: false });
      fireEvent.click(field);
      fireEvent.pointerDown(overlay);
      fireEvent.pointerUp(overlay);
      fireEvent.click(overlay);
      expect(onClose).not.toHaveBeenCalled();
    });
  });
});
