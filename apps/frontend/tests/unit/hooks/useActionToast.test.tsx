/**
 * Toasts with an action belong to one speaker and go away with it (UA-036), with the real toast.
 */
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ToastProvider, useToast } from "../../../src/contexts/ToastContext";
import { useActionToast } from "../../../src/hooks/useActionToast";

const retry = vi.fn();
let failLate: () => void;

function Speaker({ id }: { id: string }) {
  const toast = useActionToast(id);
  const { show } = useToast();
  const fail = () =>
    toast.show(`${id} failed`, "error", { action: { label: "Retry", onClick: retry } });
  return (
    <>
      <button onClick={fail}>fail</button>
      <button onClick={() => (failLate = fail)}>start</button>
      <button onClick={() => show("Saved", "success")}>save</button>
      <button onClick={toast.close}>again</button>
    </>
  );
}
const page = (id: string | null) => <ToastProvider>{id && <Speaker id={id} />}</ToastProvider>;
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("useActionToast", () => {
  it.each([
    ["another speaker is shown", "B"],
    ["the page is left", null],
  ])("takes the toast away when %s", (_case, next) => {
    const { rerender } = render(page("A"));
    click("fail");
    expect(screen.getByText("A failed")).toBeInTheDocument();
    rerender(page(next));
    expect(screen.queryByText("A failed")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("shows a failure that arrives after the change without the action", () => {
    const { rerender } = render(page("A"));
    click("start");
    rerender(page("B"));
    act(() => failLate());
    expect(screen.getByText("A failed")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("a new attempt takes away only its own message", () => {
    render(page("A"));
    click("fail");
    click("again");
    expect(screen.queryByText("A failed")).not.toBeInTheDocument();
    click("fail");
    click("save");
    click("again");
    expect(screen.getByText("Saved")).toBeInTheDocument();
  });
});
