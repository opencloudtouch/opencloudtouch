import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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
});

describe("focus after closing (UA-012)", () => {
  const dialog = (open: boolean) => (
    <Modal open={open} onClose={vi.fn()} labelledBy="f-title">
      <h2 id="f-title">Title</h2>
      <button data-autofocus>inside</button>
    </Modal>
  );
  const page = (open: boolean, disabled = false) => (
    <main id="main-content" tabIndex={-1}>
      <button disabled={disabled}>opener</button>
      {dialog(open)}
    </main>
  );

  it("goes back to the opener", () => {
    const { rerender } = render(page(false));
    screen.getByRole("button", { name: "opener" }).focus();
    rerender(page(true));
    expect(screen.getByRole("button", { name: "inside" })).toHaveFocus();
    rerender(page(false));
    expect(screen.getByRole("button", { name: "opener" })).toHaveFocus();
  });

  it("goes back to a clicked opener that Safari gave no focus", () => {
    const { rerender } = render(page(false));
    screen.getByRole("button", { name: "opener" }).click(); // like Safari: no focus with it
    expect(document.body).toHaveFocus();
    rerender(page(true));
    rerender(page(false));
    expect(screen.getByRole("button", { name: "opener" })).toHaveFocus();
  });

  it("goes back to the focused control, not to one that was clicked before", () => {
    const { rerender } = render(
      <>
        <button>earlier</button>
        {page(false)}
      </>
    );
    screen.getByRole("button", { name: "earlier" }).click();
    screen.getByRole("button", { name: "opener" }).focus();
    rerender(
      <>
        <button>earlier</button>
        {page(true)}
      </>
    );
    rerender(
      <>
        <button>earlier</button>
        {page(false)}
      </>
    );
    expect(screen.getByRole("button", { name: "opener" })).toHaveFocus();
  });

  it("goes to the page when the opener was disabled in the meantime", () => {
    const { rerender } = render(page(false));
    screen.getByRole("button", { name: "opener" }).focus();
    rerender(page(true));
    rerender(page(false, true));
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("goes to the page when nothing was focused before", () => {
    const { rerender } = render(page(true));
    rerender(page(false));
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("stays in the outer dialog when the opener inside it is gone", () => {
    const nested = (open: boolean) => (
      <main id="main-content" tabIndex={-1}>
        <Modal open onClose={vi.fn()} labelledBy="o-title">
          <h2 id="o-title">Outer</h2>
          <button disabled={!open}>delete</button>
          {dialog(open)}
        </Modal>
      </main>
    );
    const { rerender } = render(nested(true));
    rerender(nested(false));
    const panel = screen.getByRole("dialog", { name: "Outer" }).querySelector(".dlg-panel");
    expect(panel).toHaveFocus();
  });
});
