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

  it("options are focusable (tabIndex=0)", () => {
    render(<LanguageSelector />);
    fireEvent.click(screen.getByRole("button", { name: /language|select language/i }));
    const options = screen.getAllByRole("option");
    for (const option of options) {
      expect(option).toHaveAttribute("tabindex", "0");
    }
  });
});
