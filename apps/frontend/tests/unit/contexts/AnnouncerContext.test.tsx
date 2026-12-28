import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import {
  AnnouncerProvider,
  useAnnounce,
  type Announce,
} from "../../../src/contexts/AnnouncerContext";

let announce: Announce;
function Capture() {
  announce = useAnnounce();
  return null;
}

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
