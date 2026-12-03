import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import CopyableCommand from "../../src/components/wizard/CopyableCommand";

const CHECK_PATH = 'path[d="M20 6 9 17l-5-5"]';
const COPY_BUTTON = { name: /^Copy$/ };

describe("CopyableCommand", () => {
  const originalClipboard = navigator.clipboard;
  const originalIsSecureContext = window.isSecureContext;
  const originalExecCommand = document.execCommand;

  afterEach(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: originalClipboard,
      configurable: true,
    });
    Object.defineProperty(window, "isSecureContext", {
      value: originalIsSecureContext,
      configurable: true,
    });
    document.execCommand = originalExecCommand;
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("renders the command text and the default (uncopied) button state", () => {
    render(<CopyableCommand command="ssh user@host" />);

    expect(screen.getByText("ssh user@host")).toBeInTheDocument();
    const button = screen.getByRole("button", COPY_BUTTON);
    expect(button.querySelector(CHECK_PATH)).toBeNull();
    expect(button.querySelector("svg")).not.toBeNull();
    expect(button).toHaveAttribute("data-copy-state", "idle");
  });

  it("copies via navigator.clipboard.writeText when in a secure context with the API present, then resets after 2s", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });

    render(<CopyableCommand command="ssh user@host" />);
    const button = screen.getByRole("button", COPY_BUTTON);

    fireEvent.click(button);
    // Flush the writeText() promise's .then() microtask under fake timers.
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(writeText).toHaveBeenCalledWith("ssh user@host");
    expect(button.querySelector(CHECK_PATH)).not.toBeNull();
    expect(button).toHaveAttribute("data-copy-state", "copied");

    await act(() => vi.advanceTimersByTimeAsync(2000));

    expect(button.querySelector(CHECK_PATH)).toBeNull();
    expect(button.querySelector("svg")).not.toBeNull();
    expect(button).toHaveAttribute("data-copy-state", "idle");
  });

  it("falls back to document.execCommand when the Clipboard API is absent, and cleans up the helper textarea", async () => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    const execCommand = vi.fn().mockReturnValue(true);
    document.execCommand = execCommand;

    render(<CopyableCommand command="ssh user@host" />);
    const button = screen.getByRole("button", COPY_BUTTON);

    fireEvent.click(button);

    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(button.querySelector(CHECK_PATH)).not.toBeNull();
    expect(button).toHaveAttribute("data-copy-state", "copied");
    // The finally block must have removed the temporary textarea from the DOM.
    expect(document.querySelector("textarea")).toBeNull();

    await act(() => vi.advanceTimersByTimeAsync(2000));

    expect(button.querySelector(CHECK_PATH)).toBeNull();
    expect(button.querySelector("svg")).not.toBeNull();
    expect(button).toHaveAttribute("data-copy-state", "idle");
  });

  it("falls back to document.execCommand when the Clipboard API rejects (for example in a non-secure context)", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("not allowed"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const execCommand = vi.fn().mockReturnValue(true);
    document.execCommand = execCommand;

    render(<CopyableCommand command="ssh user@host" />);
    const button = screen.getByRole("button", COPY_BUTTON);

    await act(async () => {
      fireEvent.click(button);
    });

    expect(writeText).toHaveBeenCalledWith("ssh user@host");
    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(button).toHaveAttribute("data-copy-state", "copied");
  });

  it("tells that copying failed and offers a retry when neither way works", async () => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    document.execCommand = vi.fn().mockReturnValue(false);

    render(<CopyableCommand command="ssh user@host" />);
    fireEvent.click(screen.getByRole("button", COPY_BUTTON));

    expect(screen.getByRole("button", { name: "Try again" })).toHaveAttribute(
      "data-copy-state",
      "failed"
    );
    expect(screen.getByText(/Copying failed/)).toBeInTheDocument();
  });

  it("offers a compact variant with an icon-only button named after the command", () => {
    render(<CopyableCommand compact command="/mnt/nv/backup" />);

    expect(screen.getByRole("button", { name: "Copy command" })).toBeInTheDocument();
    expect(screen.getByText("/mnt/nv/backup")).toBeInTheDocument();
  });
});
