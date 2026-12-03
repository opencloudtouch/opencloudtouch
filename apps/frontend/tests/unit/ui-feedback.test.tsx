/**
 * Group A, part 1: static and stateful building blocks (spinner, button, banner, state box, page, links, lists, dialogs, header).
 * The library hard-codes no language: every text below is passed in by the test.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, within, act } from "@testing-library/react";
import {
  Alert,
  AppHeader,
  AppHeaderBrand,
  BackLink,
  Banner,
  Button,
  DescriptionList,
  DialogActions,
  DialogHeader,
  ExternalLink,
  LinkButton,
  LinkRow,
  LinkRowList,
  Modal,
  Nav,
  Page,
  PageHeader,
  SkipLink,
  Spinner,
  StateBox,
} from "../../src/ui/index-feedback";

afterEach(() => vi.restoreAllMocks());

describe("Spinner", () => {
  it("maps the sizes to the ui-spinner classes and the current colour", () => {
    const { container, rerender } = render(<Spinner size="sm" current />);
    expect(container.firstElementChild).toHaveClass(
      "ui-spinner",
      "ui-spinner--sm",
      "ui-spinner--current"
    );
    rerender(<Spinner />);
    expect(container.firstElementChild).toHaveClass("ui-spinner");
    expect(container.firstElementChild).not.toHaveClass("ui-spinner--sm", "ui-spinner--lg");
    rerender(<Spinner size="lg" />);
    expect(container.firstElementChild).toHaveClass("ui-spinner--lg");
  });

  it("is decoration without a label and a named status with one", () => {
    const { container, rerender } = render(<Spinner />);
    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
    rerender(<Spinner label="Loading" size="lg" />);
    expect(screen.getByRole("status", { name: "Loading" })).toHaveClass("ui-spinner--lg");
  });
});

describe("Button busy state", () => {
  it("is aria-busy, stays focusable and ignores clicks and keyboard activation", () => {
    const onClick = vi.fn();
    render(
      <Button busy onClick={onClick}>
        Save
      </Button>
    );
    const b = screen.getByRole("button", { name: "Save" });
    expect(b).toHaveAttribute("aria-busy", "true");
    expect(b).not.toBeDisabled();
    b.focus();
    expect(b).toHaveFocus();
    fireEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("reserves the slot while idle and keeps the same label", () => {
    const onClick = vi.fn();
    const { container, rerender } = render(
      <Button busy={false} onClick={onClick}>
        Save
      </Button>
    );
    const b = screen.getByRole("button", { name: "Save" });
    expect(b).not.toHaveAttribute("aria-busy");
    expect(b).toHaveClass("ui-btn--edge");
    expect(container.querySelector(".ui-btn-slot.ui-btn-slot--edge .ui-spinner")).not.toBeNull();
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(
      <Button busy onClick={onClick}>
        Save
      </Button>
    );
    expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-busy", "true");
  });

  it("puts the spinner into the icon slot when there is an icon", () => {
    const { container } = render(
      <Button busy icon={<svg data-testid="ic" />}>
        Go
      </Button>
    );
    const slot = container.querySelector(".ui-btn-slot");
    expect(slot).not.toHaveClass("ui-btn-slot--edge");
    expect(within(slot as HTMLElement).getByTestId("ic")).toBeInTheDocument();
    expect(slot?.querySelector(".ui-spinner")).not.toBeNull();
    expect(screen.getByRole("button")).not.toHaveClass("ui-btn--edge");
  });

  it("does not submit a form while busy", () => {
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit" busy>
          Send
        </Button>
      </form>
    );
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("keeps the legacy loading prop (disabled, spinner-small) working", () => {
    const { container } = render(<Button loading>Old</Button>);
    const b = screen.getByRole("button", { name: "Old" });
    expect(b).toBeDisabled();
    expect(b).toHaveAttribute("aria-busy", "true");
    expect(container.querySelector(".spinner-small")).not.toBeNull();
  });

  it("forwards a ref to the button", () => {
    const ref = { current: null as HTMLButtonElement | null };
    render(<Button ref={ref}>x</Button>);
    expect(ref.current).toBe(screen.getByRole("button"));
  });
});

describe("Alert / Banner", () => {
  it("applies emphasis, size and bar classes on top of the variant", () => {
    render(
      <Alert variant="warning" emphasis="loud" size="sm" bar title="T">
        text
      </Alert>
    );
    const el = screen.getByRole("status");
    expect(el).toHaveClass("wz-status", "wz-status--warning", "ui-banner", "ui-banner--loud");
    expect(el).toHaveClass("ui-banner--sm", "ui-banner--bar");
  });

  it("renders list content, actions and a trailing slot", () => {
    render(
      <Alert
        variant="error"
        title="Three devices"
        items={["Kitchen", "Office"]}
        actions={<button type="button">Retry</button>}
        trailing={<button type="button">Side</button>}
      />
    );
    const alert = screen.getByRole("alert");
    expect(within(alert).getAllByRole("listitem")).toHaveLength(2);
    expect(
      within(alert).getByRole("button", { name: "Retry" }).closest(".ui-banner-actions")
    ).not.toBeNull();
    expect(within(alert).getByRole("button", { name: "Side" })).toBeInTheDocument();
  });

  it("uses the btn classes for the close button", () => {
    render(<Alert onClose={() => {}} closeLabel="Close" />);
    expect(screen.getByRole("button", { name: "Close" })).toHaveClass(
      "btn",
      "btn-ghost",
      "btn-icon",
      "ui-alert-close"
    );
  });

  it("returns focus to the given element after dismiss", async () => {
    function Demo() {
      const [shown, setShown] = useState(true);
      const [target, setTarget] = useState<HTMLElement | null>(null);
      return (
        <div>
          {shown ? (
            <Alert onClose={() => setShown(false)} closeLabel="Close" returnFocusTo={() => target}>
              hi
            </Alert>
          ) : null}
          <button type="button" ref={setTarget}>
            Restore
          </button>
        </div>
      );
    }
    render(<Demo />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await act(async () => {});
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("button", { name: "Restore" })).toHaveFocus();
  });

  it("falls back to the next heading when nothing is given", async () => {
    function Demo() {
      const [shown, setShown] = useState(true);
      return (
        <main>
          {shown ? (
            <Alert onClose={() => setShown(false)} closeLabel="Close">
              hi
            </Alert>
          ) : null}
          <h2>Next section</h2>
        </main>
      );
    }
    render(<Demo />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await act(async () => {});
    expect(screen.getByRole("heading", { name: "Next section" })).toHaveFocus();
  });

  it("Banner is the same component", () => {
    expect(Banner).toBe(Alert);
  });
});

describe("StateBox", () => {
  it("loading is a busy status with a default spinner and the title as the announced text", () => {
    const { container } = render(<StateBox variant="loading" title="Searching" />);
    const box = screen.getByRole("status");
    expect(box).toHaveClass("ui-state", "ui-state--loading");
    expect(box).toHaveAttribute("aria-busy", "true");
    expect(container.querySelector(".ui-state-icon .ui-spinner--lg")).not.toBeNull();
    expect(screen.getByRole("heading", { name: "Searching" })).toHaveClass("ui-state-title");
  });

  it.each([
    ["error", "alert"],
    ["success", undefined],
    ["warning", undefined],
    ["empty", undefined],
  ] as const)("variant %s sets class and role", (variant, role) => {
    const { container } = render(<StateBox variant={variant} title="T" />);
    expect(container.firstElementChild).toHaveClass(`ui-state--${variant}`);
    if (role) expect(screen.getByRole(role)).toBeInTheDocument();
    else expect(screen.queryByRole("alert")).toBeNull();
  });

  it("renders text, detail, actions, inline and compact", () => {
    const { container } = render(
      <StateBox
        title="Failed"
        inline
        compact
        detail="timeout 192.168.1.20"
        actions={<button type="button">Retry</button>}
      >
        Not reachable.
      </StateBox>
    );
    expect(container.firstElementChild).toHaveClass("ui-state--inline", "ui-state--compact");
    expect(screen.getByText("Not reachable.")).toHaveClass("ui-state-text");
    expect(screen.getByText("timeout 192.168.1.20")).toHaveClass("ui-state-detail");
    expect(screen.getByRole("button", { name: "Retry" }).parentElement).toHaveClass(
      "ui-state-actions"
    );
  });

  it("supports another heading level and no tile", () => {
    const { container } = render(
      <StateBox title="Hi" variant="error" icon={null} headingLevel={3} />
    );
    expect(screen.getByRole("heading", { level: 3 })).toBeInTheDocument();
    expect(container.querySelector(".ui-state-icon")).toBeNull();
  });

  it("keeps the previous default look (no variant class, no live role)", () => {
    const { container } = render(<StateBox title="Empty" icon={<svg />} />);
    expect(container.firstElementChild?.className).toBe("ui-state");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("Page and PageHeader", () => {
  it("renders main with the focus target attributes, header, back link, sub and actions", () => {
    render(
      <Page
        narrow
        title="Living room"
        sub="SoundTouch 30"
        backLink={<BackLink href="/devices">Back to devices</BackLink>}
        actions={<button type="button">Rename</button>}
      >
        <p>content</p>
      </Page>
    );
    const main = screen.getByRole("main");
    expect(main).toHaveClass("ui-page", "ui-page--narrow");
    expect(main).toHaveAttribute("id", "main-content");
    expect(main).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("heading", { level: 1, name: "Living room" })).toHaveClass(
      "ui-page-title"
    );
    expect(screen.getByText("SoundTouch 30")).toHaveClass("ui-page-sub");
    expect(screen.getByRole("link", { name: "Back to devices" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rename" }).parentElement).toHaveClass(
      "ui-page-actions"
    );
  });

  it("omits the optional parts and can be a plain div", () => {
    const { container } = render(
      <Page as="div" id="x">
        body
      </Page>
    );
    expect(container.querySelector(".ui-page-header")).toBeNull();
    expect(container.firstElementChild?.tagName).toBe("DIV");
    expect(container.firstElementChild).not.toHaveAttribute("tabindex");
  });

  it("PageHeader works on its own", () => {
    const { container } = render(<PageHeader title="Settings" titleId="t" />);
    expect(screen.getByRole("heading", { name: "Settings" })).toHaveAttribute("id", "t");
    expect(container.querySelector(".ui-page-actions")).toBeNull();
  });
});

describe("Links", () => {
  it("LinkRow is one link with a name from its title and decorative parts hidden", () => {
    render(
      <LinkRow
        href="/licenses"
        icon={<svg data-testid="i" />}
        title="Licences"
        text="Libraries and licence texts"
      />
    );
    const link = screen.getByRole("link", { name: /Licences/ });
    expect(link).toHaveClass("ui-linkrow");
    expect(link).toHaveAttribute("href", "/licenses");
    expect(link.querySelector(".ui-source")).toHaveAttribute("aria-hidden", "true");
    expect(link.querySelector(".ui-linkrow-end > svg.ui-linkrow-chevron")).not.toBeNull();
    expect(link.querySelector(".ui-linkrow-end .ui-spinner")).not.toBeNull();
  });

  it("an external LinkRow opens in a new tab and says so in its name", () => {
    render(
      <LinkRow
        href="https://example.org"
        external
        externalLabel="opens in a new tab"
        title="Source code"
      />
    );
    const link = screen.getByRole("link", { name: "Source code (opens in a new tab)" });
    expect(link).toHaveClass("ui-linkrow--external");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("a busy or disabled LinkRow ignores clicks; disabled leaves the tab order", () => {
    const onClick = vi.fn();
    const { rerender } = render(<LinkRow href="/x" title="Row" busy onClick={onClick} />);
    const busy = screen.getByRole("link", { name: "Row" });
    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(fireEvent.click(busy)).toBe(false); // default prevented
    expect(onClick).not.toHaveBeenCalled();
    rerender(<LinkRow href="/x" title="Row" disabled onClick={onClick} />);
    const disabled = screen.getByRole("link", { name: "Row" });
    expect(disabled).toHaveAttribute("aria-disabled", "true");
    expect(disabled).toHaveAttribute("tabindex", "-1");
    fireEvent.click(disabled);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("LinkRow can render with another element (router link)", () => {
    function Fake({ to, children, ...rest }: { to: string; children?: React.ReactNode }) {
      return (
        <a data-fake href={`#${to}`} {...rest}>
          {children}
        </a>
      );
    }
    render(<LinkRow as={Fake} linkProps={{ to: "/devices" }} title="Devices" />);
    expect(screen.getByRole("link", { name: "Devices" })).toHaveAttribute("href", "#/devices");
  });

  it("LinkRowList wraps rows in list items", () => {
    render(
      <LinkRowList>
        <LinkRow href="/a" title="A" />
        <LinkRow href="/b" title="B" />
      </LinkRowList>
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("ExternalLink announces the new tab and is usable inline", () => {
    render(
      <p>
        See the{" "}
        <ExternalLink href="https://example.org/docs" externalLabel="opens in a new tab" inline>
          documentation
        </ExternalLink>
        .
      </p>
    );
    const link = screen.getByRole("link", { name: "documentation (opens in a new tab)" });
    expect(link).toHaveClass("ui-link", "ui-extlink", "ui-extlink--inline");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("BackLink shows an arrow and the given target name", () => {
    render(<BackLink href="/info">Back to Info</BackLink>);
    const link = screen.getByRole("link", { name: "Back to Info" });
    expect(link).toHaveClass("ui-backlink");
    expect(link.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("LinkButton is a type=button that fires, and ignores clicks while busy", () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <LinkButton busy={false} onClick={onClick}>
        Try again
      </LinkButton>
    );
    const b = screen.getByRole("button", { name: "Try again" });
    expect(b).toHaveAttribute("type", "button");
    expect(b).toHaveClass("ui-linkbtn");
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(
      <LinkButton busy onClick={onClick} inline>
        Try again
      </LinkButton>
    );
    const busy = screen.getByRole("button", { name: "Try again" });
    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(busy).toHaveClass("ui-linkbtn--inline");
    expect(busy).not.toBeDisabled();
    fireEvent.click(busy);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("LinkButton without busy renders no spinner and can be disabled", () => {
    const { container } = render(<LinkButton disabled>Go</LinkButton>);
    expect(container.querySelector(".ui-spinner")).toBeNull();
    expect(screen.getByRole("button", { name: "Go" })).toBeDisabled();
  });
});

describe("DescriptionList", () => {
  it("renders a real description list with terms and values", () => {
    const { container } = render(
      <DescriptionList
        compact
        plain
        emptyLabel="not available"
        items={[
          { label: "Model", value: "SoundTouch 30" },
          { label: "IP", value: "192.168.1.20", mono: true },
          { label: "Zone", value: null },
        ]}
      />
    );
    const dl = container.querySelector("dl");
    expect(dl).toHaveClass("ui-dl", "ui-dl--compact", "ui-dl--plain");
    expect(container.querySelectorAll("dt.ui-dl-key")).toHaveLength(3);
    expect(screen.getByText("192.168.1.20")).toHaveClass("ui-dl-value--mono");
    const empty = screen.getByText("not available");
    expect(empty).toHaveClass("visually-hidden");
    expect(empty.parentElement).toHaveClass("ui-dl-value--empty");
    expect(empty.previousElementSibling).toHaveAttribute("aria-hidden", "true");
  });
});

describe("Modal busy and sheet", () => {
  function Confirm({ busy, onClose }: { busy: boolean; onClose: () => void }) {
    return (
      <Modal open onClose={onClose} labelledBy="t" sheet busy={busy} size="sm" role="alertdialog">
        <DialogHeader
          titleId="t"
          title="Remove device?"
          onClose={onClose}
          closeLabel="Close"
          busy={busy}
        />
        <div className="dlg-body">
          <p>text</p>
        </div>
        <DialogActions
          busy={busy}
          cancel={<Button variant="secondary">Cancel</Button>}
          primary={<Button variant="danger">Remove</Button>}
        />
      </Modal>
    );
  }

  it("adds the sheet class and the busy marker", () => {
    render(<Confirm busy={false} onClose={() => {}} />);
    const dialog = document.querySelector("dialog");
    expect(dialog).toHaveClass("dlg", "dlg--sm", "dlg--sheet");
    expect(dialog).toHaveAttribute("data-busy-state", "false");
  });

  it("closes on Esc and backdrop while idle, ignores both while busy", () => {
    const onClose = vi.fn();
    const { rerender } = render(<Confirm busy={false} onClose={onClose} />);
    const dialog = document.querySelector("dialog") as HTMLDialogElement;
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(document.querySelector(".dlg-overlay") as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(2);

    rerender(<Confirm busy onClose={onClose} />);
    const cancelEvent = new Event("cancel", { cancelable: true });
    fireEvent(document.querySelector("dialog") as HTMLElement, cancelEvent);
    expect(cancelEvent.defaultPrevented).toBe(true);
    fireEvent.click(document.querySelector(".dlg-overlay") as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(document.querySelector("dialog")).toHaveAttribute("data-busy-state", "true");
  });

  it("marks the primary button busy and disables Cancel and Close while busy", () => {
    const { rerender } = render(<Confirm busy={false} onClose={() => {}} />);
    expect(screen.getByRole("button", { name: "Remove" })).not.toHaveAttribute("aria-busy");
    expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
    rerender(<Confirm busy onClose={() => {}} />);
    const primary = screen.getByRole("button", { name: "Remove" });
    expect(primary).toHaveAttribute("aria-busy", "true");
    expect(primary).toBeEnabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Close" })).toBeDisabled();
  });
});

describe("DialogActions and DialogHeader", () => {
  it("builds the footer variants and keeps DOM order start, cancel, primary", () => {
    const { container } = render(
      <DialogActions
        divided
        start={<Button variant="danger-outline">Dissolve</Button>}
        cancel={<Button variant="secondary">Cancel</Button>}
        primary={<Button>Save</Button>}
      />
    );
    const footer = container.firstElementChild as HTMLElement;
    expect(footer).toHaveClass(
      "dlg-actions",
      "dlg-actions--divided",
      "dlg-actions--split",
      "dlg-actions--stack"
    );
    const names = within(footer)
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(names).toEqual(["Dissolve", "Cancel", "Save"]);
    expect(within(footer).getByRole("button", { name: "Dissolve" })).toHaveClass(
      "dlg-actions-start"
    );
  });

  it("stack can be switched off and plain DOM children are left alone", () => {
    const { container } = render(
      <DialogActions stack={false} primary={<button type="button">Plain</button>}>
        <span>extra</span>
      </DialogActions>
    );
    expect(container.firstElementChild).not.toHaveClass("dlg-actions--stack");
    expect(container.firstElementChild).not.toHaveClass("dlg-actions--split");
    expect(screen.getByRole("button", { name: "Plain" })).not.toHaveAttribute("busy");
    expect(screen.getByText("extra")).toBeInTheDocument();
  });

  it("DialogHeader renders title, icon tile and close button", () => {
    const onClose = vi.fn();
    const { container } = render(
      <DialogHeader
        titleId="h"
        title="Remove?"
        icon={<svg />}
        danger
        divided
        onClose={onClose}
        closeLabel="Close"
      />
    );
    expect(container.querySelector(".dlg-head")).toHaveClass("dlg-head--divided");
    expect(container.querySelector(".dlg-head-main .dlg-icon")).toHaveClass("dlg-icon--danger");
    expect(screen.getByRole("heading", { name: "Remove?" })).toHaveAttribute("id", "h");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("DialogHeader without onClose or icon is just the title", () => {
    const { container } = render(<DialogHeader titleId="h" title="Only" />);
    expect(container.querySelector("button")).toBeNull();
    expect(container.querySelector(".dlg-head-main")).toBeNull();
  });
});

describe("AppHeader, Nav and SkipLink", () => {
  const items = [
    { key: "devices", label: "Devices", href: "/", icon: <svg /> },
    { key: "multiroom", label: "Multiroom", href: "/multiroom", icon: <svg />, current: true },
  ];

  it("renders the landmarks, the current page and the brand", () => {
    const onNavigate = vi.fn((_k: string, e: { preventDefault: () => void }) => e.preventDefault());
    render(
      <AppHeader
        compact
        sticky
        brand={<AppHeaderBrand href="/" mark={<svg />} name="OpenCloudTouch" />}
        nav={<Nav label="Main navigation" items={items} inline onNavigate={onNavigate} />}
        end={<span>end</span>}
      />
    );
    expect(screen.getByRole("banner")).toHaveClass(
      "ui-appheader",
      "ui-appheader--compact",
      "ui-appheader--sticky"
    );
    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    expect(nav).toHaveClass("ui-nav", "ui-nav--inline");
    expect(within(nav).getByRole("link", { name: "Multiroom" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    expect(within(nav).getByRole("link", { name: "Devices" })).not.toHaveAttribute("aria-current");
    fireEvent.click(within(nav).getByRole("link", { name: "Devices" }));
    expect(onNavigate).toHaveBeenCalledWith("devices", expect.anything());
    expect(screen.getByRole("link", { name: "OpenCloudTouch" })).toHaveClass("ui-appheader-brand");
    expect(screen.getByText("end").parentElement).toHaveClass("ui-appheader-end");
  });

  it("works without navigation and end slot", () => {
    const { container } = render(<AppHeader brand={<AppHeaderBrand href="/" name="Brand" />} />);
    expect(container.querySelector("nav")).toBeNull();
    expect(container.querySelector(".ui-appheader-end")).toBeNull();
  });

  it("SkipLink focuses the main region instead of only changing the hash", () => {
    render(
      <>
        <SkipLink>Skip to content</SkipLink>
        <Page title="Title">x</Page>
      </>
    );
    const link = screen.getByRole("link", { name: "Skip to content" });
    expect(link).toHaveClass("ui-skip");
    expect(link).toHaveAttribute("href", "#main-content");
    fireEvent.click(link);
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("SkipLink falls back to the native jump when the target is missing", () => {
    render(<SkipLink targetId="nope">Skip</SkipLink>);
    expect(fireEvent.click(screen.getByRole("link", { name: "Skip" }))).toBe(true);
  });
});
