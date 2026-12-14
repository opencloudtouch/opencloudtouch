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

describe("LanguageSelector", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders flag and 2-letter code of current language", () => {
    render(<LanguageSelector />);
    // The button should contain the flag and code
    expect(screen.getByRole("button", { name: /language|select language/i })).toBeInTheDocument();
    // EN code or flag visible
    const button = screen.getByRole("button", { name: /language|select language/i });
    expect(button.textContent).toMatch(/EN|🇬🇧/);
  });

  it("opens dropdown on click", () => {
    render(<LanguageSelector />);
    const button = screen.getByRole("button", { name: /language|select language/i });

    // Dropdown not visible initially
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    fireEvent.click(button);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });

  it("shows all supported locales in dropdown", () => {
    render(<LanguageSelector />);
    fireEvent.click(screen.getByRole("button", { name: /language|select language/i }));

    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(10); // en, de, fr, it, es, nl, pt-BR, ja, pl, sv
  });

  it("shows checkmark on active locale option", () => {
    render(<LanguageSelector />);
    fireEvent.click(screen.getByRole("button", { name: /language|select language/i }));

    const options = screen.getAllByRole("option");
    // Every option has an aria-selected attribute
    for (const option of options) {
      expect(option).toHaveAttribute("aria-selected");
    }

    // The "en" option specifically (the mocked i18n.language) should be
    // marked active and show the checkmark — not just some option.
    const enOption = options.find(
      (o) => o.textContent?.includes("English") || o.textContent?.includes("EN")
    );
    expect(enOption).toBeDefined();
    expect(enOption).toHaveAttribute("aria-selected", "true");
    expect(enOption?.querySelector(".lang-option-check")).not.toBeNull();
    expect(enOption?.querySelector(".lang-option-check svg")).not.toBeNull();

    // No other option should be marked active or show the checkmark.
    const otherOptions = options.filter((o) => o !== enOption);
    for (const option of otherOptions) {
      expect(option).toHaveAttribute("aria-selected", "false");
      expect(option.querySelector(".lang-option-check svg")).toBeNull();
    }
  });

  it("calls changeLanguage and closes dropdown on locale select", () => {
    render(<LanguageSelector />);
    fireEvent.click(screen.getByRole("button", { name: /language|select language/i }));

    const options = screen.getAllByRole("option");
    const frOption = options.find(
      (o) => o.textContent?.includes("FR") || o.textContent?.includes("Français")
    );
    expect(frOption).toBeDefined();
    fireEvent.click(frOption!);

    expect(i18nModule.changeLanguage).toHaveBeenCalledWith("fr");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("closes dropdown on Escape key", () => {
    render(<LanguageSelector />);
    fireEvent.click(screen.getByRole("button", { name: /language|select language/i }));
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("closes dropdown on outside click", () => {
    render(
      <div>
        <LanguageSelector />
        <div data-testid="outside">outside</div>
      </div>
    );
    fireEvent.click(screen.getByRole("button", { name: /language|select language/i }));
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByTestId("outside"));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("sets aria-expanded on toggle button", () => {
    render(<LanguageSelector />);
    const button = screen.getByRole("button", { name: /language|select language/i });
    expect(button).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
  });

  it("selects locale on Enter key press and closes dropdown", () => {
    render(<LanguageSelector />);
    fireEvent.click(screen.getByRole("button", { name: /language|select language/i }));

    const options = screen.getAllByRole("option");
    const deOption = options.find(
      (o) => o.textContent?.includes("DE") || o.textContent?.includes("Deutsch")
    );
    expect(deOption).toBeDefined();
    fireEvent.keyDown(deOption!, { key: "Enter" });

    expect(i18nModule.changeLanguage).toHaveBeenCalledWith("de");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("selects locale on Space key press and closes dropdown", () => {
    render(<LanguageSelector />);
    fireEvent.click(screen.getByRole("button", { name: /language|select language/i }));

    const options = screen.getAllByRole("option");
    const frOption = options.find(
      (o) => o.textContent?.includes("FR") || o.textContent?.includes("Français")
    );
    expect(frOption).toBeDefined();
    fireEvent.keyDown(frOption!, { key: " " });

    expect(i18nModule.changeLanguage).toHaveBeenCalledWith("fr");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("has one tab stop: only the selected option is in the tab order (roving tabindex)", () => {
    render(<LanguageSelector />);
    fireEvent.click(screen.getByRole("button", { name: /language|select language/i }));
    const options = screen.getAllByRole("option");
    const tabbable = options.filter((o) => o.getAttribute("tabindex") === "0");
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]).toHaveAttribute("aria-selected", "true");
    for (const option of options.filter((o) => o !== tabbable[0])) {
      expect(option).toHaveAttribute("tabindex", "-1");
    }
    expect(document.activeElement).toBe(tabbable[0]);
  });

  it("moves focus and the tab stop with the arrow keys, Home and End", () => {
    render(<LanguageSelector />);
    fireEvent.click(screen.getByRole("button", { name: /language|select language/i }));
    const options = screen.getAllByRole("option");
    // en is first and selected
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(options[1]);
    expect(options[1]).toHaveAttribute("tabindex", "0");
    expect(options[0]).toHaveAttribute("tabindex", "-1");

    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement).toBe(options[options.length - 1]);
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(options[0]);
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(options[options.length - 1]);
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(document.activeElement).toBe(options[0]);
  });

  it("jumps to an option by typing its first letter", () => {
    render(<LanguageSelector />);
    fireEvent.click(screen.getByRole("button", { name: /language|select language/i }));
    fireEvent.keyDown(document.activeElement!, { key: "p" });
    expect(document.activeElement).toHaveTextContent("Português (BR)");
    fireEvent.keyDown(document.activeElement!, { key: "p" });
    expect(document.activeElement).toHaveTextContent("Polski");
  });

  it("closes when focus leaves the selector", () => {
    render(
      <div>
        <LanguageSelector />
        <button type="button">after</button>
      </div>
    );
    fireEvent.click(screen.getByRole("button", { name: /language|select language/i }));
    const active = document.activeElement as HTMLElement;
    const after = screen.getByRole("button", { name: "after" });
    fireEvent.blur(active, { relatedTarget: after });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("closes on Shift+Tab and returns focus to the button", () => {
    render(<LanguageSelector />);
    const button = screen.getByRole("button", { name: /language|select language/i });
    fireEvent.click(button);
    fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey: true });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(button);
  });

  it("opens with ArrowDown on the button and focuses the selected option", () => {
    render(<LanguageSelector />);
    const button = screen.getByRole("button", { name: /language|select language/i });
    fireEvent.keyDown(button, { key: "ArrowDown" });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(document.activeElement).toHaveAttribute("aria-selected", "true");
  });

  it("names the button with its visible code first and the current language (WCAG 2.5.3)", () => {
    render(<LanguageSelector />);
    const button = screen.getByRole("button", { name: /^EN\b.*English/ });
    expect(button).not.toHaveAttribute("aria-label");
    expect(button).toHaveAccessibleName(/a11y\.languageCurrent/);
  });

  it("marks every native language name with its language", () => {
    render(<LanguageSelector />);
    // The current language in the button
    expect(screen.getByText("English").closest("[lang]")).toHaveAttribute("lang", "en");
    fireEvent.click(screen.getByRole("button", { name: /language|select language/i }));
    expect(screen.getByText("Français")).toHaveAttribute("lang", "fr");
    expect(screen.getByText("日本語")).toHaveAttribute("lang", "ja");
    expect(screen.getByText("Português (BR)")).toHaveAttribute("lang", "pt-BR");
  });

  it("names each option by its native name only (code is decorative)", () => {
    render(<LanguageSelector />);
    fireEvent.click(screen.getByRole("button", { name: /language|select language/i }));
    expect(screen.getByRole("option", { name: "Deutsch" })).toBeInTheDocument();
  });
});
