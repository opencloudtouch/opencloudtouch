import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import {
  AnnouncerProvider,
  useAnnounce,
  type Announce,
} from "../../../src/contexts/AnnouncerContext";
import Modal from "../../../src/components/Modal";

let announce: Announce;
function Capture() {
  announce = useAnnounce();
  return null;
}

describe("a message while a modal dialog is open", () => {
  const view = (open: boolean) => (
    <AnnouncerProvider>
      <Capture />
      <Modal open={open} onClose={vi.fn()} labelledBy="t">
        <h2 id="t">Dialog</h2>
      </Modal>
    </AnnouncerProvider>
  );
  const inDialog = (tone: string) =>
    within(screen.getByRole("dialog")).getByTestId(`dialog-announcer-${tone}`);
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("is also in the dialog, because the page behind it is inert", () => {
    const { rerender } = render(view(false));
    act(() => announce("Old"));
    rerender(view(true));
    expect(inDialog("polite")).toBeEmptyDOMElement();
    act(() => announce("Not saved", "assertive"));
    expect(inDialog("assertive")).toHaveTextContent("Not saved");
  });

  it("is read by the page when the dialog closes with it, but not when it is older", () => {
    const { rerender } = render(view(true));
    const page = () => screen.getByTestId("announcer-polite").firstElementChild;
    act(() => announce("Removed"));
    const unheard = page();
    rerender(view(false));
    expect(page()).toHaveTextContent("Removed");
    expect(page()).not.toBe(unheard);

    rerender(view(true));
    act(() => announce("Saved"));
    const heard = page();
    act(() => void vi.advanceTimersByTime(2000));
    rerender(view(false));
    expect(page()).toBe(heard);
  });
});

describe("AnnouncerProvider", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    render(
      <AnnouncerProvider>
        <Capture />
      </AnnouncerProvider>
    );
  });
  afterEach(() => vi.useRealTimers());

  it("has both regions in the page before anything is said", () => {
    expect(screen.getByTestId("announcer-polite")).toBeEmptyDOMElement();
    expect(screen.getByTestId("announcer-assertive")).toBeEmptyDOMElement();
  });

  it("puts each text into the region of its tone", () => {
    act(() => announce("Saved"));
    expect(screen.getByTestId("announcer-polite")).toHaveTextContent("Saved");
    expect(screen.getByTestId("announcer-assertive")).toBeEmptyDOMElement();
    act(() => announce("Lost", "assertive"));
    expect(screen.getByTestId("announcer-assertive")).toHaveTextContent("Lost");
    expect(screen.getByTestId("announcer-polite")).toBeEmptyDOMElement();
  });

  it("inserts a new node for the same text, so it is read again", () => {
    act(() => announce("Saved"));
    const first = screen.getByText("Saved");
    act(() => announce("Saved"));
    expect(screen.getByText("Saved")).not.toBe(first);
  });

  it("empties the region after a while", () => {
    act(() => announce("Saved"));
    act(() => void vi.advanceTimersByTime(5000));
    expect(screen.getByTestId("announcer-polite")).toBeEmptyDOMElement();
  });
});
