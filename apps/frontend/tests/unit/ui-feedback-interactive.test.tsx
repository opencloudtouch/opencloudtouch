/**
 * Group A, part 2: interactive behaviour (toast queue, menu and listbox, search field, result list).
 * Keyboard via fireEvent (deterministic), timers via fake timers, no console errors allowed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, act, within } from "@testing-library/react";
import {
  Listbox,
  Menu,
  ResultList,
  SearchField,
  Toast,
  ToastRegion,
  useToastQueue,
  type ListboxOption,
  type ResultItem,
  type ToastInput,
  type ToastQueue,
} from "../../src/ui/index-feedback";

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  expect(errorSpy).not.toHaveBeenCalled();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const key = (el: Element, k: string) => fireEvent.keyDown(el, { key: k });

/* ------------------------------------------------------------------ toast */

describe("useToastQueue and ToastRegion", () => {
  let queue: ToastQueue;
  function Harness({ max }: { max?: number }) {
    queue = useToastQueue({ max });
    return <ToastRegion queue={queue} label="Notifications" closeLabel="Close" />;
  }
  const push = (t: ToastInput) => {
    let id = "";
    act(() => {
      id = queue.push(t);
    });
    return id;
  };
  const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("renders a named region that exists before any toast", () => {
    render(<Harness />);
    expect(screen.getByRole("region", { name: "Notifications" })).toHaveClass("ui-toast-region");
  });

  it("uses role alert for errors and role status for the rest, with the type classes", () => {
    render(<Harness />);
    push({ type: "error", message: "broken" });
    push({ message: "info text" });
    push({ type: "success", message: "saved" });
    expect(screen.getByRole("alert")).toHaveClass("wz-status", "wz-status--error", "ui-toast");
    const statuses = screen.getAllByRole("status");
    expect(statuses).toHaveLength(2);
    expect(statuses[0]).not.toHaveClass("wz-status--info");
    expect(statuses[1]).toHaveClass("wz-status--success");
  });

  it("shows title, multi-line message and a named close button", () => {
    render(<Harness />);
    push({ type: "warning", title: "Heads up", message: "line 1\nline 2" });
    expect(screen.getByText("Heads up")).toHaveClass("wz-status-title");
    expect(screen.getByText(/line 1/)).toHaveClass("ui-toast-msg");
    expect(screen.getByRole("button", { name: "Close" })).toHaveClass("ui-toast-close");
  });

  it("shows at most 3 toasts, queues the rest, and promotes the next after a close", () => {
    render(<Harness />);
    for (let i = 1; i <= 5; i++) push({ message: `msg ${i}`, persistent: true });
    expect(screen.getAllByRole("status")).toHaveLength(3);
    expect(queue.queued).toBe(2);
    expect(screen.queryByText("msg 4")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
    tick(220);
    expect(screen.queryByText("msg 1")).toBeNull();
    expect(screen.getByText("msg 4")).toBeInTheDocument();
    expect(queue.queued).toBe(1);
  });

  it("closes info and success after 5 s, warning and error after 8 s", () => {
    render(<Harness max={4} />);
    push({ type: "info", message: "i" });
    push({ type: "success", message: "s" });
    push({ type: "warning", message: "w" });
    push({ type: "error", message: "e" });
    tick(4999);
    expect(screen.getByText("i")).toBeInTheDocument();
    tick(1);
    expect(screen.getByText("i").closest(".ui-toast")).toHaveClass("ui-toast--leaving");
    tick(220);
    expect(screen.queryByText("i")).toBeNull();
    expect(screen.queryByText("s")).toBeNull();
    expect(screen.getByText("w")).toBeInTheDocument();
    tick(2779);
    expect(screen.getByText("e").closest(".ui-toast")).not.toHaveClass("ui-toast--leaving");
    tick(1);
    expect(screen.getByText("e").closest(".ui-toast")).toHaveClass("ui-toast--leaving");
    tick(220);
    expect(screen.queryByText("w")).toBeNull();
    expect(screen.queryByText("e")).toBeNull();
  });

  it("a queued toast starts its timer only when it becomes visible", () => {
    render(<Harness max={1} />);
    push({ message: "first" });
    push({ message: "second" });
    tick(5220);
    expect(screen.queryByText("first")).toBeNull();
    expect(screen.getByText("second")).toBeInTheDocument();
    tick(4999);
    expect(screen.getByText("second")).toBeInTheDocument();
    tick(221);
    expect(screen.queryByText("second")).toBeNull();
  });

  it("persistent toasts never close on their own", () => {
    render(<Harness />);
    push({ type: "error", message: "stay", persistent: true });
    tick(60_000);
    expect(screen.getByText("stay")).toBeInTheDocument();
  });

  it("pauses while the pointer is over the toast and restarts when it leaves", () => {
    render(<Harness />);
    push({ message: "hover me" });
    const toast = screen.getByText("hover me").closest(".ui-toast") as HTMLElement;
    tick(2000);
    fireEvent.mouseEnter(toast);
    tick(20_000);
    expect(screen.getByText("hover me")).toBeInTheDocument();
    fireEvent.mouseLeave(toast);
    tick(2999);
    expect(screen.getByText("hover me")).toBeInTheDocument();
    tick(1 + 220);
    expect(screen.queryByText("hover me")).toBeNull();
  });

  it("keeps at least 1.2 s after a late pause ends", () => {
    render(<Harness />);
    push({ message: "late" });
    const toast = screen.getByText("late").closest(".ui-toast") as HTMLElement;
    tick(4900);
    fireEvent.mouseEnter(toast);
    fireEvent.mouseLeave(toast);
    tick(1100);
    expect(screen.getByText("late")).toBeInTheDocument();
    tick(100 + 220);
    expect(screen.queryByText("late")).toBeNull();
  });

  it("pauses while focus is inside and resumes when focus leaves", () => {
    render(<Harness />);
    render(<button type="button">Outside</button>);
    push({ message: "focus me" });
    const close = screen.getByRole("button", { name: "Close" });
    act(() => close.focus());
    tick(30_000);
    expect(screen.getByText("focus me")).toBeInTheDocument();
    act(() => screen.getByRole("button", { name: "Outside" }).focus());
    tick(5000 + 220);
    expect(screen.queryByText("focus me")).toBeNull();
  });

  it("Esc closes the focused toast and returns focus to where it was", () => {
    render(<Harness />);
    render(<button type="button">Opener</button>);
    const opener = screen.getByRole("button", { name: "Opener" });
    act(() => opener.focus());
    push({ message: "esc", persistent: true });
    const close = screen.getByRole("button", { name: "Close" });
    act(() => close.focus());
    expect(close).toHaveFocus();
    key(close, "Escape");
    expect(opener).toHaveFocus();
    tick(220);
    expect(screen.queryByText("esc")).toBeNull();
  });

  it("the close button gives focus back too", () => {
    render(<Harness />);
    render(<button type="button">Opener</button>);
    const opener = screen.getByRole("button", { name: "Opener" });
    act(() => opener.focus());
    push({ message: "x", persistent: true });
    const close = screen.getByRole("button", { name: "Close" });
    act(() => close.focus());
    fireEvent.click(close);
    expect(opener).toHaveFocus();
  });

  it("the action runs, then the toast closes", () => {
    const onAction = vi.fn();
    render(<Harness />);
    push({
      type: "error",
      message: "offline",
      persistent: true,
      action: { label: "Retry", onAction },
    });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onAction).toHaveBeenCalledTimes(1);
    tick(220);
    expect(screen.queryByText("offline")).toBeNull();
  });

  it("dismiss and clear work from the queue API", () => {
    render(<Harness />);
    const id = push({ message: "a", persistent: true });
    push({ message: "b", persistent: true });
    act(() => queue.dismiss(id));
    tick(220);
    expect(screen.queryByText("a")).toBeNull();
    act(() => queue.clear());
    expect(screen.queryByText("b")).toBeNull();
  });

  it("clears its timers on unmount", () => {
    const { unmount } = render(<Harness />);
    push({ message: "bye" });
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("honours custom durations and no leave move with leaveMs 0", () => {
    function Custom() {
      queue = useToastQueue({ durations: { info: 1000 }, leaveMs: 0 });
      return <ToastRegion queue={queue} label="N" closeLabel="Close" />;
    }
    render(<Custom />);
    push({ message: "quick" });
    push({ message: "custom", duration: 2000 });
    tick(1001); // fake timers turn a 0 ms timer set during a tick into 1 ms
    expect(screen.queryByText("quick")).toBeNull();
    expect(screen.getByText("custom")).toBeInTheDocument();
    tick(1000);
    expect(screen.queryByText("custom")).toBeNull();
  });

  it("Toast stands alone: static, leaving and callbacks", () => {
    const onClose = vi.fn();
    const onPause = vi.fn();
    const onResume = vi.fn();
    render(
      <Toast
        message="m"
        closeLabel="Close"
        static
        leaving
        onClose={onClose}
        onPause={onPause}
        onResume={onResume}
      />
    );
    const el = screen.getByRole("status");
    expect(el).toHaveClass("ui-toast--static", "ui-toast--leaving");
    fireEvent.mouseEnter(el);
    expect(onPause).toHaveBeenCalledWith("hover");
    fireEvent.mouseLeave(el);
    expect(onResume).toHaveBeenCalledWith("hover");
    key(el, "Escape");
    expect(onClose).toHaveBeenCalledWith(true);
  });
});

/* ------------------------------------------------------- menu and listbox */

const LANGS: ListboxOption[] = [
  { value: "de", label: "Deutsch", meta: "DE" },
  { value: "en", label: "English", meta: "EN" },
  { value: "es", label: "Espanol", meta: "ES" },
  { value: "fr", label: "Francais", meta: "FR", disabled: true },
  { value: "it", label: "Italiano", meta: "IT" },
];

function LangBox({ onChange }: { onChange?: (v: string) => void }) {
  const [value, setValue] = useState("de");
  return (
    <>
      <button type="button">Before</button>
      <Listbox
        label="Language: Deutsch"
        listLabel="Language"
        value={value}
        options={LANGS}
        icon={<svg data-testid="globe" />}
        onChange={(v) => {
          setValue(v);
          onChange?.(v);
        }}
      />
      <button type="button">After</button>
    </>
  );
}

describe("Listbox", () => {
  const trigger = () => screen.getByRole("button", { name: "Language: Deutsch" });

  it("exposes the trigger and list semantics", () => {
    render(<LangBox />);
    const t = trigger();
    expect(t).toHaveAttribute("aria-haspopup", "listbox");
    expect(t).toHaveAttribute("aria-expanded", "false");
    const list = screen.getByRole("listbox", { hidden: true });
    expect(list).toHaveAttribute("aria-label", "Language");
    expect(t).toHaveAttribute("aria-controls", list.id);
    expect(list).toBeInTheDocument();
    expect(list).toHaveAttribute("hidden");
    expect(t.querySelector(".ui-menu-trigger-code")).toHaveTextContent("DE");
  });

  it("opens on click with focus on the current option and shows its check state", () => {
    render(<LangBox />);
    fireEvent.click(trigger());
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(5);
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    expect(options[1]).toHaveAttribute("aria-selected", "false");
    expect(options[0]).toHaveFocus();
    expect(options[0].querySelector(".ui-menu-check svg")).not.toBeNull();
    expect(options.map((o) => o.tabIndex)).toEqual([0, -1, -1, -1, -1]);
  });

  it("moves with the arrow keys (wrapping), Home and End, with roving tabindex", () => {
    render(<LangBox />);
    fireEvent.click(trigger());
    const options = screen.getAllByRole("option");
    key(options[0], "ArrowDown");
    expect(options[1]).toHaveFocus();
    expect(options[1].tabIndex).toBe(0);
    expect(options[0].tabIndex).toBe(-1);
    key(options[1], "End");
    expect(options[4]).toHaveFocus();
    key(options[4], "ArrowDown");
    expect(options[0]).toHaveFocus();
    key(options[0], "ArrowUp");
    expect(options[4]).toHaveFocus();
    key(options[4], "Home");
    expect(options[0]).toHaveFocus();
  });

  it("jumps to an option by typing, continuing a typed prefix and resetting after a pause", () => {
    vi.useFakeTimers();
    render(<LangBox />);
    fireEvent.click(trigger());
    const options = screen.getAllByRole("option");
    key(options[0], "e");
    expect(options[1]).toHaveFocus();
    key(options[1], "s"); // "es" continues from the current option
    expect(options[2]).toHaveFocus();
    act(() => void vi.advanceTimersByTime(800));
    key(options[2], "i"); // the buffer was reset: a single letter searches from the next option
    expect(options[4]).toHaveFocus();
  });

  it("Enter chooses, closes and returns focus to the trigger; the name follows the caller", () => {
    const onChange = vi.fn();
    render(<LangBox onChange={onChange} />);
    fireEvent.click(trigger());
    const options = screen.getAllByRole("option");
    key(options[0], "ArrowDown");
    key(options[1], "Enter");
    expect(onChange).toHaveBeenCalledWith("en");
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
    expect(trigger()).toHaveFocus();
    expect(trigger().querySelector(".ui-menu-trigger-code")).toHaveTextContent("EN");
    expect(screen.getByRole("listbox", { hidden: true })).toHaveAttribute("hidden");
  });

  it("Space and a click choose as well", () => {
    const onChange = vi.fn();
    render(<LangBox onChange={onChange} />);
    fireEvent.click(trigger());
    const options = screen.getAllByRole("option");
    key(options[0], "ArrowDown");
    key(options[1], " ");
    expect(onChange).toHaveBeenLastCalledWith("en");
    fireEvent.click(trigger());
    fireEvent.click(screen.getAllByRole("option")[4]);
    expect(onChange).toHaveBeenLastCalledWith("it");
  });

  it("a disabled option stays focusable but cannot be chosen", () => {
    const onChange = vi.fn();
    render(<LangBox onChange={onChange} />);
    fireEvent.click(trigger());
    const options = screen.getAllByRole("option");
    expect(options[3]).toHaveAttribute("aria-disabled", "true");
    act(() => options[3].focus());
    key(options[3], "Enter");
    fireEvent.click(options[3]);
    expect(onChange).not.toHaveBeenCalled();
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
  });

  it("Esc closes and returns focus to the trigger", () => {
    render(<LangBox />);
    fireEvent.click(trigger());
    key(screen.getAllByRole("option")[0], "Escape");
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
    expect(trigger()).toHaveFocus();
  });

  it("Tab closes without stealing focus; an outside click closes", () => {
    render(<LangBox />);
    fireEvent.click(trigger());
    key(screen.getAllByRole("option")[0], "Tab");
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
    expect(trigger()).not.toHaveFocus();
    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole("button", { name: "After" }));
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
  });

  it("opens with ArrowDown on the current option and with ArrowUp on the last", () => {
    render(<LangBox />);
    act(() => trigger().focus());
    key(trigger(), "ArrowUp");
    expect(screen.getAllByRole("option")[4]).toHaveFocus();
    key(screen.getAllByRole("option")[4], "Escape");
    key(trigger(), "ArrowDown");
    expect(screen.getAllByRole("option")[0]).toHaveFocus();
  });

  it("a busy trigger does not open and shows a spinner instead of the chevron", () => {
    const { container } = render(
      <Listbox label="L" listLabel="List" value="de" options={LANGS} onChange={() => {}} busy />
    );
    const t = screen.getByRole("button", { name: "L" });
    expect(t).toHaveAttribute("aria-busy", "true");
    expect(container.querySelector(".ui-menu-chevron")).toBeNull();
    expect(t.querySelector(".ui-spinner--current")).not.toBeNull();
    fireEvent.click(t);
    expect(t).toHaveAttribute("aria-expanded", "false");
    key(t, "ArrowDown");
    expect(t).toHaveAttribute("aria-expanded", "false");
  });

  it("a disabled trigger cannot be used", () => {
    render(
      <Listbox label="L" listLabel="List" value="de" options={LANGS} onChange={() => {}} disabled />
    );
    const t = screen.getByRole("button", { name: "L" });
    expect(t).toBeDisabled();
    key(t, "ArrowDown");
    expect(t).toHaveAttribute("aria-expanded", "false");
  });

  it("places the popover inside the viewport and flips upwards when there is no room below", () => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(180);
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(200);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
      top: 550,
      bottom: 590,
      left: 260,
      right: 300,
      width: 40,
      height: 40,
      x: 260,
      y: 550,
      toJSON: () => ({}),
    });
    Object.defineProperty(window, "innerHeight", { value: 600, configurable: true });
    render(<LangBox />);
    fireEvent.click(trigger());
    const pop = screen.getByRole("listbox");
    expect(pop).toHaveAttribute("data-placed");
    expect(pop.style.getPropertyValue("--ui-menu-y")).toBe("344px");
    expect(pop.style.getPropertyValue("--ui-menu-x")).toBe("120px");
    expect(pop.style.getPropertyValue("--ui-menu-maxh")).toBe("202px");
    fireEvent.click(trigger());
    expect(pop).not.toHaveAttribute("data-placed");
  });

  it("repositions on resize while open", () => {
    render(<LangBox />);
    fireEvent.click(trigger());
    const pop = screen.getByRole("listbox");
    pop.removeAttribute("data-placed");
    fireEvent(window, new Event("resize"));
    expect(pop).toHaveAttribute("data-placed");
  });
});

describe("Menu", () => {
  const onRename = vi.fn();
  const onRemove = vi.fn();
  const onRadio = vi.fn();
  function Actions() {
    return (
      <Menu
        label="Actions for Living room"
        iconOnly
        icon={<svg data-testid="dots" />}
        items={[
          { type: "heading", key: "h", label: "Device" },
          { key: "rename", label: "Rename", lead: <svg />, onSelect: onRename },
          { key: "restart", label: "Restart", disabled: true, onSelect: vi.fn() },
          { key: "mode", label: "Stereo", checked: true, onSelect: onRadio },
          { type: "separator" },
          { key: "remove", label: "Remove", danger: true, onSelect: onRemove },
        ]}
      />
    );
  }
  const trigger = () => screen.getByRole("button", { name: "Actions for Living room" });

  it("is an icon trigger with menu semantics", () => {
    render(<Actions />);
    expect(trigger()).toHaveClass("ui-menu-trigger", "ui-menu-trigger--icon");
    expect(trigger()).toHaveAttribute("aria-haspopup", "menu");
    const menu = screen.getByRole("menu", { hidden: true });
    expect(menu).toHaveAttribute("aria-labelledby", trigger().id);
    fireEvent.click(trigger());
    expect(screen.getAllByRole("menuitem")).toHaveLength(3);
    const radio = screen.getByRole("menuitemradio");
    expect(radio).toHaveAttribute("aria-checked", "true");
    expect(radio.querySelector(".ui-menu-check")).not.toBeNull();
    expect(screen.getByRole("separator")).toHaveClass("ui-menu-sep");
    expect(screen.getByText("Device")).toHaveClass("ui-menu-heading");
    expect(screen.getByRole("menuitem", { name: "Remove" })).toHaveClass("ui-menu-item--danger");
  });

  it("opens on the checked item, skips headings and runs onSelect with Enter, then returns focus", () => {
    render(<Actions />);
    fireEvent.click(trigger());
    expect(screen.getByRole("menuitemradio")).toHaveFocus();
    const rename = screen.getByRole("menuitem", { name: "Rename" });
    key(screen.getByRole("menuitemradio"), "Home");
    expect(rename).toHaveFocus();
    key(rename, "Enter");
    expect(onRename).toHaveBeenCalledTimes(1);
    expect(trigger()).toHaveFocus();
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
  });

  it("a disabled item is focusable and does nothing; the danger item runs", () => {
    render(<Actions />);
    fireEvent.click(trigger());
    const items = screen.getAllByRole("menuitem");
    key(screen.getByRole("menuitemradio"), "Home");
    key(items[0], "ArrowDown");
    expect(items[1]).toHaveFocus();
    expect(items[1]).toHaveAttribute("aria-disabled", "true");
    key(items[1], "Enter");
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
    key(items[1], "End");
    key(screen.getByRole("menuitem", { name: "Remove" }), "Enter");
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("a menuitemradio reports its choice", () => {
    render(<Actions />);
    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole("menuitemradio"));
    expect(onRadio).toHaveBeenCalledTimes(1);
  });

  it("a text trigger shows its text and a chevron", () => {
    const { container } = render(
      <Menu label="More" triggerText="More" items={[{ key: "a", label: "A" }]} />
    );
    expect(container.querySelector(".ui-menu-trigger-code")).toHaveTextContent("More");
    expect(container.querySelector(".ui-menu-chevron")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    key(screen.getByRole("menuitem"), "Enter"); // no onSelect: must not throw
    expect(screen.getByRole("button", { name: "More" })).toHaveFocus();
  });

  it("an empty menu does not open", () => {
    render(<Menu label="Empty" items={[]} iconOnly icon={<svg />} />);
    fireEvent.click(screen.getByRole("button", { name: "Empty" }));
    expect(screen.getByRole("button", { name: "Empty" })).toHaveAttribute("aria-expanded", "false");
  });
});

/* ------------------------------------------------------------ search field */

describe("SearchField", () => {
  const base = { label: "Search stations", clearLabel: "Clear search" };

  function Controlled(props: Partial<React.ComponentProps<typeof SearchField>>) {
    const [v, setV] = useState("");
    return <SearchField {...base} value={v} onChange={setV} {...props} />;
  }

  it("is a labelled search landmark with a type=search input and a live count region", () => {
    render(<SearchField {...base} hint="Enter a name" resultCount="3 results" />);
    expect(screen.getByRole("search", { name: "Search stations" })).toHaveClass("ui-search");
    const input = screen.getByRole("searchbox", { name: "Search stations" });
    expect(input).toHaveClass("ui-input", "ui-search-input");
    expect(input).toHaveAttribute("autocomplete", "off");
    expect(input).toHaveAccessibleDescription("Enter a name 3 results");
    const count = screen.getByText("3 results");
    expect(count).toHaveAttribute("role", "status");
    expect(count).toHaveAttribute("aria-live", "polite");
  });

  it("the clear button only appears with text", () => {
    render(<Controlled />);
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ra" } });
    expect(screen.getByRole("button", { name: "Clear search" })).toBeVisible();
  });

  it("debounces onSearch, trims the query and restarts the pause while typing", () => {
    vi.useFakeTimers();
    const onSearch = vi.fn();
    render(<Controlled onSearch={onSearch} debounceMs={300} />);
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "rad" } });
    act(() => void vi.advanceTimersByTime(200));
    fireEvent.change(input, { target: { value: "radio " } });
    act(() => void vi.advanceTimersByTime(299));
    expect(onSearch).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith("radio");
  });

  it("reports an empty query below the minimum length and shows the missing characters", () => {
    vi.useFakeTimers();
    const onSearch = vi.fn();
    render(
      <Controlled
        onSearch={onSearch}
        hint="Enter a name"
        minLengthHint={(missing, min) => `${missing} more, at least ${min}`}
      />
    );
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "sw" } });
    expect(screen.getByText("1 more, at least 3")).toHaveClass("ui-field-hint");
    expect(screen.queryByText("Enter a name")).toBeNull();
    act(() => void vi.advanceTimersByTime(300));
    expect(onSearch).toHaveBeenCalledWith("");
    fireEvent.change(input, { target: { value: "swr" } });
    expect(screen.getByText("Enter a name")).toBeInTheDocument();
  });

  it("Enter searches at once and skips the pause", () => {
    vi.useFakeTimers();
    const onSearch = vi.fn();
    render(<Controlled onSearch={onSearch} />);
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "jazz" } });
    key(input, "Enter");
    expect(onSearch).toHaveBeenCalledWith("jazz");
    act(() => void vi.advanceTimersByTime(500));
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it("Esc clears the text first and keeps focus", () => {
    const onSearch = vi.fn();
    const onChange = vi.fn();
    render(<SearchField {...base} defaultValue="jazz" onSearch={onSearch} onChange={onChange} />);
    const input = screen.getByRole("searchbox") as HTMLInputElement;
    act(() => input.focus());
    key(input, "Escape");
    expect(input.value).toBe("");
    expect(input).toHaveFocus();
    expect(onChange).toHaveBeenCalledWith("");
    expect(onSearch).toHaveBeenCalledWith("");
    onSearch.mockClear();
    key(input, "Escape"); // empty: nothing to clear, the event stays for a parent dialog
    expect(onSearch).not.toHaveBeenCalled();
  });

  it("the clear button clears and returns focus to the input", () => {
    const onSearch = vi.fn();
    render(<SearchField {...base} defaultValue="abc" onSearch={onSearch} />);
    const clear = screen.getByRole("button", { name: "Clear search" });
    act(() => clear.focus());
    fireEvent.click(clear);
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.getByRole("searchbox")).toHaveFocus();
    expect(onSearch).toHaveBeenCalledWith("");
  });

  it("busy marks the box aria-busy (spinner replaces the magnifier in CSS)", () => {
    const { container } = render(<SearchField {...base} busy />);
    expect(container.querySelector(".ui-search-box")).toHaveAttribute("aria-busy", "true");
    expect(container.querySelector(".ui-search-icon .ui-spinner")).not.toBeNull();
  });

  it("an error marks the input invalid and is part of its description", () => {
    render(<SearchField {...base} error="Search failed" />);
    const input = screen.getByRole("searchbox");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription(/^Search failed/);
    expect(screen.getByText("Search failed").closest(".ui-field-error")).not.toBeNull();
  });

  it("disabled disables the input and hides the clear button", () => {
    render(<SearchField {...base} defaultValue="x" disabled />);
    expect(screen.getByRole("searchbox")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
  });

  it("works uncontrolled, forwards the input ref and calls onKeyDown first", () => {
    const ref = { current: null as HTMLInputElement | null };
    const onKeyDown = vi.fn();
    render(<SearchField {...base} inputRef={ref} onKeyDown={onKeyDown} placeholder="e.g. SWR3" />);
    const input = screen.getByPlaceholderText("e.g. SWR3");
    expect(ref.current).toBe(input);
    fireEvent.change(input, { target: { value: "abc" } });
    expect(input).toHaveValue("abc");
    key(input, "a");
    expect(onKeyDown).toHaveBeenCalled();
  });

  it("does not search after unmount", () => {
    vi.useFakeTimers();
    const onSearch = vi.fn();
    const { unmount } = render(<SearchField {...base} onSearch={onSearch} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "radio" } });
    unmount();
    act(() => void vi.advanceTimersByTime(1000));
    expect(onSearch).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------ result list */

describe("ResultList", () => {
  const items: ResultItem[] = [
    {
      key: "a",
      title: "Radio Paradise",
      sub: "Eclectic",
      avatar: "RP",
      current: true,
      meta: <span>Playing</span>,
    },
    { key: "b", title: "SWR3", sub: "Pop", avatar: "S3" },
    { key: "c", title: "Offline station", disabled: true },
    { key: "d", title: "Starting", busy: true },
    { key: "e", title: "Linked", href: "/x" },
  ];

  it("renders a named list of rows with title, sub line, avatar and decorative chevron", () => {
    render(<ResultList label="Stations" items={items} />);
    const list = screen.getByRole("list", { name: "Stations" });
    expect(list).toHaveClass("ui-hits");
    expect(within(list).getAllByRole("listitem")).toHaveLength(5);
    const row = screen.getByRole("button", { name: /SWR3/ });
    expect(row).toHaveClass("ui-hit");
    expect(row.querySelector(".ui-hit-avatar")).toHaveAttribute("aria-hidden", "true");
    expect(row.querySelector(".ui-hit-title")).toHaveTextContent("SWR3");
    expect(row.querySelector(".ui-hit-sub")).toHaveTextContent("Pop");
    expect(row.querySelector(".ui-hit-chevron svg")).not.toBeNull();
    expect(row.querySelector(".ui-hit-chevron .ui-spinner")).not.toBeNull();
    expect(screen.getByRole("link", { name: "Linked" })).toHaveAttribute("href", "/x");
  });

  it("marks current, busy and disabled rows with ARIA, and ignores clicks on busy and disabled rows", () => {
    const onSelect = vi.fn();
    const withSelect = items.map((i) => ({ ...i, onSelect: () => onSelect(i.key) }));
    render(<ResultList label="Stations" items={withSelect} />);
    expect(screen.getByRole("button", { name: /Radio Paradise/ })).toHaveAttribute(
      "aria-current",
      "true"
    );
    expect(screen.getByRole("button", { name: /Offline station/ })).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    expect(screen.getByRole("button", { name: /Starting/ })).toHaveAttribute("aria-busy", "true");
    fireEvent.click(screen.getByRole("button", { name: /Offline station/ }));
    fireEvent.click(screen.getByRole("button", { name: /Starting/ }));
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /SWR3/ }));
    expect(onSelect).toHaveBeenCalledWith("b");
  });

  it("has ONE tab stop: the current row, then the focused row", () => {
    render(<ResultList label="Stations" items={items} />);
    const tabbable = () =>
      screen
        .getAllByRole("button")
        .concat(screen.getAllByRole("link"))
        .filter((e) => e.tabIndex === 0)
        .map((e) => e.querySelector(".ui-hit-title")?.textContent);
    expect(tabbable()).toEqual(["Radio Paradise"]);
    act(() => screen.getByRole("button", { name: /SWR3/ }).focus());
    expect(tabbable()).toEqual(["SWR3"]);
  });

  it("falls back to the first row when no row is current", () => {
    render(<ResultList label="Stations" items={items.map((i) => ({ ...i, current: false }))} />);
    expect(screen.getByRole("button", { name: /Radio Paradise/ }).tabIndex).toBe(0);
  });

  it("arrow keys, Home and End move focus and stop at the ends", () => {
    render(<ResultList label="Stations" items={items} />);
    const first = screen.getByRole("button", { name: /Radio Paradise/ });
    act(() => first.focus());
    key(first, "ArrowDown");
    const second = screen.getByRole("button", { name: /SWR3/ });
    expect(second).toHaveFocus();
    key(second, "End");
    const last = screen.getByRole("link", { name: "Linked" });
    expect(last).toHaveFocus();
    key(last, "ArrowDown");
    expect(last).toHaveFocus();
    key(last, "ArrowUp");
    expect(screen.getByRole("button", { name: /Starting/ })).toHaveFocus();
    key(screen.getByRole("button", { name: /Starting/ }), "Home");
    expect(first).toHaveFocus();
    key(first, "ArrowUp");
    expect(first).toHaveFocus();
    expect(fireEvent.keyDown(first, { key: "x" })).toBe(true); // other keys are left alone
  });

  it("shows skeleton rows with a busy list and a status text while loading", () => {
    const { container } = render(
      <ResultList
        label="Stations"
        items={[]}
        loading
        loadingLabel="Stations are loading"
        skeletonCount={3}
      />
    );
    const list = screen.getByRole("list", { name: "Stations" });
    expect(list).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Stations are loading");
    expect(container.querySelectorAll(".ui-hit--skeleton")).toHaveLength(3);
    expect(container.querySelectorAll("li[aria-hidden='true']")).toHaveLength(3);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("load more is a normal button that goes busy and ignores clicks meanwhile", () => {
    const onLoadMore = vi.fn();
    const { rerender } = render(
      <ResultList
        label="Stations"
        items={items}
        onLoadMore={onLoadMore}
        loadMoreLabel="Load more"
        status="5 of 14 shown"
      />
    );
    const more = screen.getByRole("button", { name: "Load more" });
    expect(more.closest("li")).toHaveClass("ui-hits-more");
    fireEvent.click(more);
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    rerender(
      <ResultList
        label="Stations"
        items={items}
        onLoadMore={onLoadMore}
        loadMoreLabel="Load more"
        loadingMore
        status="9 of 14 shown"
      />
    );
    const busy = screen.getByRole("button", { name: "Load more" });
    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(busy).not.toBeDisabled();
    fireEvent.click(busy);
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    expect(screen.getByText("9 of 14 shown")).toHaveAttribute("role", "status");
  });

  it("keeps focus on the same row when rows are added", () => {
    const { rerender } = render(<ResultList label="Stations" items={items.slice(0, 2)} />);
    const second = screen.getByRole("button", { name: /SWR3/ });
    act(() => second.focus());
    rerender(<ResultList label="Stations" items={items} />);
    expect(screen.getByRole("button", { name: /SWR3/ })).toHaveFocus();
    expect(screen.getByRole("button", { name: /SWR3/ }).tabIndex).toBe(0);
  });
});
