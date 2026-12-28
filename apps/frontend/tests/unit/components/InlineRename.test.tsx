/**
 * InlineRename: keyboard, focus, error and marquee behaviour (UA-046, UA-016).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import InlineRename from "../../../src/components/InlineRename";
import { ApiError } from "../../../src/api/types";
import { i18next } from "../../../src/i18n";

const ok = () => vi.fn((name: string) => Promise.resolve({ name }));

function setup(onSave = ok() as (name: string) => Promise<{ name: string }>, name = "Living room") {
  const user = userEvent.setup();
  const view = (current: string) => (
    <>
      <InlineRename
        name={current}
        onSave={onSave}
        maxLength={40}
        label="Zone name"
        hint="Click to rename"
        headingLevel={3}
      />
      <button>elsewhere</button>
    </>
  );
  const { rerender } = render(view(name));
  return { user, onSave, rename: (next: string) => rerender(view(next)) };
}

const nameButton = () => screen.getByRole("button", { name: /Click to rename/ });
const input = () => screen.getByRole("textbox", { name: "Zone name" });

describe("InlineRename", () => {
  it("sits in a heading of the given level", () => {
    setup();
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent("Living room");
  });

  it("Space opens the field and does not replace the name", async () => {
    const { user } = setup();
    nameButton().focus();
    await user.keyboard(" ");
    expect(input()).toHaveFocus();
    expect(input()).toHaveValue("Living room");
  });

  it("a held Enter opens the field and leaves it open", () => {
    setup();
    fireEvent.click(nameButton());
    fireEvent.keyDown(input(), { key: "Enter", repeat: true });
    expect(input()).toBeInTheDocument();
  });

  it("Esc and Enter give the focus back to the name", async () => {
    const { user } = setup();
    await user.click(nameButton());
    await user.keyboard("{Escape}");
    expect(nameButton()).toHaveFocus();

    await user.keyboard("{Enter}");
    await user.clear(input());
    await user.keyboard("Kitchen{Enter}");
    await waitFor(() => expect(nameButton()).toHaveFocus());
  });

  it("leaving the field with the pointer saves and keeps the focus where the user went", async () => {
    const { user, onSave } = setup();
    await user.click(nameButton());
    await user.clear(input());
    await user.keyboard("Kitchen");
    const elsewhere = screen.getByRole("button", { name: "elsewhere" });
    await user.click(elsewhere);
    await waitFor(() => expect(screen.queryByRole("textbox")).not.toBeInTheDocument());
    expect(onSave).toHaveBeenCalledExactlyOnceWith("Kitchen");
    expect(elsewhere).toHaveFocus();
  });

  it("shows the answered name at once and follows the list afterwards", async () => {
    const { user, rename } = setup(() => Promise.resolve({ name: "Kitchen 1" }));
    await user.click(nameButton());
    await user.clear(input());
    await user.keyboard("Kitchen{Enter}");
    expect(await screen.findByText("Kitchen 1")).toBeInTheDocument();
    rename("Kitchen 1");
    expect(screen.getByText("Kitchen 1")).toBeInTheDocument();
    rename("Living room");
    expect(screen.getByText("Living room")).toBeInTheDocument();
  });

  it("an error keeps text and caret; leaving the field does not send it again", async () => {
    const onSave = vi.fn(() =>
      Promise.reject(new ApiError("x", { status: 503, code: "device_unreachable" }))
    );
    const { user } = setup(onSave);
    await user.click(nameButton());
    await user.keyboard("Kitchen{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      i18next.t("errors.api.device_unreachable")
    );
    expect(input()).toHaveFocus();
    expect(input()).toHaveValue("Kitchen");
    await user.click(screen.getByRole("button", { name: "elsewhere" }));
    expect(onSave).toHaveBeenCalledTimes(1);

    // A changed text is a new attempt
    await user.type(input(), "2");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "elsewhere" }));
    expect(onSave).toHaveBeenLastCalledWith("Kitchen2");
  });

  it("an emptied field changes nothing, except where a default name stands behind it", async () => {
    const plain = setup();
    await plain.user.click(nameButton());
    await plain.user.clear(input());
    await plain.user.keyboard("{Enter}");
    expect(plain.onSave).not.toHaveBeenCalled();
    expect(nameButton()).toHaveTextContent("Living room");
    cleanup();

    const onSave = vi.fn(() => Promise.resolve({ name: "Kitchen zone" }));
    const user = userEvent.setup();
    render(
      <InlineRename
        name="Living room"
        emptyName="Kitchen zone"
        onSave={onSave}
        maxLength={40}
        label="Zone name"
        hint="Click to rename"
      />
    );
    await user.click(nameButton());
    await user.clear(input());
    expect(input()).toHaveAttribute("placeholder", "Kitchen zone");
    await user.keyboard("{Enter}");
    expect(onSave).toHaveBeenCalledExactlyOnceWith("");
    await waitFor(() => expect(nameButton()).toHaveTextContent("Kitchen zone"));
  });

  it("names its own limit when the text is too long", async () => {
    const { user } = setup();
    await user.click(nameButton());
    fireEvent.change(input(), { target: { value: "A".repeat(41) } });
    await user.keyboard("{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("40");
  });

  describe("a name that does not fit", () => {
    afterEach(() => vi.restoreAllMocks());

    it("scrolls out and back once, rests, and runs again on focus", () => {
      vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(300);
      vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(200);
      setup();
      const text = screen.getByText("Living room");
      expect(text).toHaveClass("dne-text--scrolling");
      // React listens for the prefixed name because jsdom has no AnimationEvent
      fireEvent(text, new Event("webkitAnimationEnd", { bubbles: true }));
      expect(text).not.toHaveClass("dne-text--scrolling");
      act(() => nameButton().focus());
      expect(text).toHaveClass("dne-text--scrolling");
    });
  });
});
