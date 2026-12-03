import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import LanguageSelector from "../../src/components/LanguageSelector";
import * as i18nModule from "../../src/i18n";

vi.mock("../../src/i18n", async (importOriginal) => {
  const actual = await importOriginal<typeof i18nModule>();
  return {
    ...actual,
    changeLanguage: vi.fn(),
  };
});

// Mock i18next instance used by useTranslation
vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string) => key,
      i18n: { language: "en" },
    }),
  };
});

// the mocked t() returns the key, so the name is "a11y.selectLanguage: English (EN)"
const triggerName = /language/i;

describe("LanguageSelector", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders flag and 2-letter code of current language", () => {
    render(<LanguageSelector />);
    const button = screen.getByRole("button", { name: triggerName });
    expect(button).toBeInTheDocument();
    expect(button.textContent).toMatch(/EN/);
    expect(button.querySelector(".fi")).not.toBeNull();
    // the accessible name carries the current value
    expect(button).toHaveAccessibleName(/English \(EN\)/);
  });

  it("opens the list on click", () => {
    render(<LanguageSelector />);
    const button = screen.getByRole("button", { name: triggerName });

    // list not visible initially
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    fireEvent.click(button);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });

  it("shows all supported locales in the list", () => {
    render(<LanguageSelector />);
    fireEvent.click(screen.getByRole("button", { name: triggerName }));

    const options = screen.getAllByRole("option");
    expect(options.length).toBe(10); // en, de, fr, it, es, nl, pt-BR, ja, pl, sv
    // every option shows a flag
    for (const option of options) expect(option.querySelector(".fi")).not.toBeNull();
  });

  it("marks only the active locale as selected (the check mark is drawn for it, not colour alone)", () => {
    render(<LanguageSelector />);
    fireEvent.click(screen.getByRole("button", { name: triggerName }));

    const options = screen.getAllByRole("option");
    const enOption = options.find((o) => o.textContent?.includes("English"));
    expect(enOption).toBeDefined();
    expect(enOption).toHaveAttribute("aria-selected", "true");
    expect(enOption?.querySelector(".ui-menu-check svg")).not.toBeNull();

    for (const option of options.filter((o) => o !== enOption)) {
      expect(option).toHaveAttribute("aria-selected", "false");
    }
  });

  it("calls changeLanguage and closes the list on locale select", () => {
    render(<LanguageSelector />);
    fireEvent.click(screen.getByRole("button", { name: triggerName }));

    const frOption = screen.getAllByRole("option").find((o) => o.textContent?.includes("Français"));
    expect(frOption).toBeDefined();
    fireEvent.click(frOption!);

    expect(i18nModule.changeLanguage).toHaveBeenCalledWith("fr");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("closes the list on Escape and gives focus back to the trigger", () => {
    render(<LanguageSelector />);
    const button = screen.getByRole("button", { name: triggerName });
    fireEvent.click(button);
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    fireEvent.keyDown(screen.getAllByRole("option")[0]!, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it("closes the list on outside click", () => {
    render(
      <div>
        <LanguageSelector />
        <div data-testid="outside">outside</div>
      </div>
    );
    fireEvent.click(screen.getByRole("button", { name: triggerName }));
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("outside"));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("sets aria-expanded on the trigger", () => {
    render(<LanguageSelector />);
    const button = screen.getByRole("button", { name: triggerName });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveAttribute("aria-haspopup", "listbox");

    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
  });

  it("selects a locale with Enter on the focused option", () => {
    render(<LanguageSelector />);
    fireEvent.click(screen.getByRole("button", { name: triggerName }));

    const deOption = screen.getAllByRole("option").find((o) => o.textContent?.includes("Deutsch"));
    expect(deOption).toBeDefined();
    deOption!.focus();
    fireEvent.keyDown(deOption!, { key: "Enter" });

    expect(i18nModule.changeLanguage).toHaveBeenCalledWith("de");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("options are not extra tab stops (roving focus: at most the active one is tabbable)", () => {
    render(<LanguageSelector />);
    fireEvent.click(screen.getByRole("button", { name: triggerName }));
    const tabbable = screen
      .getAllByRole("option")
      .filter((option) => option.getAttribute("tabindex") === "0");
    expect(tabbable.length).toBeLessThanOrEqual(1);
  });
});
