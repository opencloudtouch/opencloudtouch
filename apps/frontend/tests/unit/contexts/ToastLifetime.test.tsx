/**
 * Toasts that follow each other, with the real Toast component (UA-004).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ToastProvider, useToast } from "../../../src/contexts/ToastContext";

const retry = vi.fn();

function Buttons() {
  const { show } = useToast();
  return (
    <>
      <button onClick={() => show("first", "error")}>show first</button>
      <button onClick={() => show("second", "error")}>show second</button>
      <button
        onClick={() => show("failed", "error", { action: { label: "Retry", onClick: retry } })}
      >
        show action
      </button>
    </>
  );
}

const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("a toast that replaces another one", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Buttons />
      </ToastProvider>
    );
  });
  afterEach(() => vi.useRealTimers());

  it("lives its full time when it comes after 4 s", () => {
    click("show first");
    tick(4000);
    click("show second");
    tick(4999);
    expect(screen.getByText("second")).toBeInTheDocument();
    tick(1);
    expect(screen.queryByText("second")).not.toBeInTheDocument();
  });

  it("is visible when it comes during the 300 ms fade, and is not cleared by the old one", () => {
    click("show first");
    tick(5000);
    expect(screen.queryByText("first")).not.toBeInTheDocument();
    tick(100);
    click("show second");
    expect(screen.getByText("second")).toBeInTheDocument();
    tick(1000);
    expect(screen.getByText("second")).toBeInTheDocument();
  });

  it("stays without a time limit when it has an action, until it is answered (UA-036)", () => {
    click("show action");
    tick(600_000);
    expect(screen.getByText("failed")).toBeInTheDocument();
    click("Close");
    expect(screen.queryByText("failed")).not.toBeInTheDocument();
  });

  it("one with an action gives way to the next one, which keeps its 5 s", () => {
    click("show action");
    tick(60_000);
    click("show first");
    expect(screen.queryByText("failed")).not.toBeInTheDocument();
    tick(5000);
    expect(screen.queryByText("first")).not.toBeInTheDocument();
  });

  it("is visible when it comes right after the old one was closed by hand", () => {
    click("show first");
    click("Close");
    click("show second");
    tick(1000);
    expect(screen.getByText("second")).toBeInTheDocument();
  });
});
