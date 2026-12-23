import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import "../../../src/i18n";
import LoadError from "../../../src/components/LoadError";

describe("LoadError", () => {
  it("names what failed in one sentence, with an icon, and offers Retry", () => {
    const onRetry = vi.fn();
    render(<LoadError message="The backups could not be loaded." onRetry={onRetry} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("The backups could not be loaded.");
    expect(alert.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
