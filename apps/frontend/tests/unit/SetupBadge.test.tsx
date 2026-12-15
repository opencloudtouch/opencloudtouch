/**
 * FOUND-09: StatusBadge (Diagnostics) and SetupBadge (device cards) speak one status vocabulary:
 * the same status draws the same icon in both, and no icon stands for two statuses.
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import SetupBadge from "../../src/components/SetupBadge";
import StatusBadge from "../../src/components/StatusBadge";
import type { SetupStatus } from "../../src/api/setup";

const ALL: SetupStatus[] = [
  "unconfigured",
  "pending",
  "configured",
  "failed",
  "outdated",
  "offline",
  "unknown",
];

// the shape (inner paths) is compared; the badges draw it at different sizes
const setupIcon = (status: string | undefined) => {
  const { container, unmount } = render(<SetupBadge deviceId="D1" setupStatus={status} />);
  const svg = container.querySelector("svg")?.innerHTML ?? "";
  const cls = container.querySelector("button")?.className ?? "";
  unmount();
  return { svg, cls };
};

const statusIcon = (status: SetupStatus) => {
  const { container, unmount } = render(<StatusBadge status={status} />);
  const svg = container.querySelector("svg")?.innerHTML ?? "";
  const cls = (container.firstChild as HTMLElement).className;
  unmount();
  return { svg, cls };
};

describe("SetupBadge and StatusBadge share one status vocabulary", () => {
  it.each(ALL)("'%s' draws the same icon and colour variant in both badges", (status) => {
    const setup = setupIcon(status);
    const badge = statusIcon(status);
    expect(setup.svg).not.toBe("");
    expect(setup.svg).toBe(badge.svg);
    const variant = /ui-badge--(success|warning|danger|info|neutral)/.exec(badge.cls)?.[1];
    expect(setup.cls).toContain(`sb--${variant}`);
  });

  it("never uses one icon for two statuses", () => {
    const icons = ALL.map((s) => setupIcon(s).svg);
    expect(new Set(icons).size).toBe(ALL.length);
  });

  it("shows an unknown raw status as 'unknown'", () => {
    expect(setupIcon("bogus").svg).toBe(setupIcon("unknown").svg);
    expect(setupIcon(undefined).cls).toContain("sb--unknown");
  });

  it("keeps its action name and the per-status class", () => {
    render(<SetupBadge deviceId="D1" setupStatus="outdated" />);
    const button = screen.getByRole("button", { name: /old OCT instance/i });
    expect(button).toHaveClass("sb", "sb--outdated", "sb--warning");
    expect(button).toHaveAttribute("data-test", "setup-button");
  });
});
