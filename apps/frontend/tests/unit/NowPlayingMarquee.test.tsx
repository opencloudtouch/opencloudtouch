/**
 * The track / artist marquee (WCAG 2.2.2): an overflowing line scrolls once, then rests
 * ellipsized with its full text still available. It never loops.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import NowPlaying from "../../src/components/NowPlaying";

const realResizeObserver = globalThis.ResizeObserver;

/** Like a browser, every observed element reports after the effects ran; spans are wider than their wrappers. */
class OverflowingResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe() {
    setTimeout(() => act(() => this.callback([], this as unknown as ResizeObserver)), 0);
  }
  unobserve() {}
  disconnect() {}
}

/** jsdom has no AnimationEvent, so React listens to the prefixed name there: send both. */
const endAnimation = (el: Element) => {
  fireEvent.animationEnd(el);
  fireEvent(el, new Event("webkitAnimationEnd", { bubbles: true }));
};

describe("NowPlaying marquee", () => {
  beforeEach(() => {
    globalThis.ResizeObserver = OverflowingResizeObserver as unknown as typeof ResizeObserver;
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
      configurable: true,
      get() {
        return this.tagName === "SPAN" ? 600 : 200;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get() {
        return 200;
      },
    });
  });
  afterEach(() => {
    globalThis.ResizeObserver = realResizeObserver;
    delete (HTMLElement.prototype as { scrollWidth?: number }).scrollWidth;
    delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
  });

  const long = "A very long track title that does not fit into the card at all";

  it("scrolls an overflowing title once, then rests ellipsized with the full text in its title", async () => {
    render(<NowPlaying nowPlaying={{ station: "S", track: long, play_status: "PLAY_STATE" }} />);
    const inner = screen.getByText(long);
    await waitFor(() => expect(inner).toHaveClass("np-marquee-inner--scrolling"));
    expect(inner.parentElement).toHaveAttribute("title", long);

    endAnimation(inner);
    expect(inner).not.toHaveClass("np-marquee-inner--scrolling");
    expect(inner).toHaveClass("np-marquee-inner");
    expect(inner.parentElement).toHaveAttribute("title", long);
  });

  it("scrolls track, then artist, each once, and stops", async () => {
    const artist = "An artist name that is also far too long for the card";
    render(
      <NowPlaying nowPlaying={{ station: "S", track: long, artist, play_status: "PLAY_STATE" }} />
    );
    const track = screen.getByText(long);
    const artistEl = screen.getByText(artist);
    await waitFor(() => expect(track).toHaveClass("np-marquee-inner--scrolling"));
    expect(artistEl).not.toHaveClass("np-marquee-inner--scrolling");

    endAnimation(track);
    expect(track).not.toHaveClass("np-marquee-inner--scrolling");
    expect(artistEl).toHaveClass("np-marquee-inner--scrolling");

    endAnimation(artistEl);
    expect(track).not.toHaveClass("np-marquee-inner--scrolling");
    expect(artistEl).not.toHaveClass("np-marquee-inner--scrolling");
  });

  it("scrolls a new title once again", async () => {
    const { rerender } = render(
      <NowPlaying nowPlaying={{ station: "S", track: long, play_status: "PLAY_STATE" }} />
    );
    await waitFor(() => expect(screen.getByText(long)).toHaveClass("np-marquee-inner--scrolling"));
    endAnimation(screen.getByText(long));
    expect(screen.getByText(long)).not.toHaveClass("np-marquee-inner--scrolling");
    const next = `${long} (part two)`;
    rerender(<NowPlaying nowPlaying={{ station: "S", track: next, play_status: "PLAY_STATE" }} />);
    await waitFor(() => expect(screen.getByText(next)).toHaveClass("np-marquee-inner--scrolling"));
  });
});
