import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
    // marked active (tint and edge, no check mark) — not just some option.
    const enOption = options.find(
      (o) => o.textContent?.includes("English") || o.textContent?.includes("EN")
    );
    expect(enOption).toBeDefined();
    expect(enOption).toHaveAttribute("aria-selected", "true");
    expect(enOption).toHaveClass("lang-option--active");
    expect(enOption?.querySelector("svg")).toBeNull();

    // No other option should be marked active.
    const otherOptions = options.filter((o) => o !== enOption);
    for (const option of otherOptions) {
      expect(option).toHaveAttribute("aria-selected", "false");
      expect(option).not.toHaveClass("lang-option--active");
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

  describe("keyboard and screen reader (UA-047)", () => {
    const button = () => screen.getByRole("button", { name: /selectLanguage/ });

    it("the button starts with its visible code and names the current language", () => {
      render(<LanguageSelector />);
      expect(button()).toHaveAccessibleName("EN, English, a11y.selectLanguage");
    });

    it.each(["ArrowDown", "ArrowUp"])("%s opens the list on the active language", (key) => {
      render(<LanguageSelector />);
      fireEvent.keyDown(button(), { key });
      expect(screen.getByRole("option", { name: "English" })).toHaveFocus();
    });

    it("the options are no tab stops; Tab closes the list and goes on from the button", async () => {
      const user = userEvent.setup();
      render(
        <>
          <LanguageSelector />
          <button>next</button>
        </>
      );
      await user.click(button());
      for (const option of screen.getAllByRole("option"))
        expect(option).toHaveAttribute("tabindex", "-1");
      await user.keyboard("{ArrowDown}{Tab}");
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "next" })).toHaveFocus();
    });

    it("closes when the focus goes elsewhere", () => {
      render(
        <>
          <LanguageSelector />
          <button>next</button>
        </>
      );
      fireEvent.click(button());
      act(() => screen.getByRole("button", { name: "next" }).focus());
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    });

    it("each language is read in its own voice, without the code", () => {
      render(<LanguageSelector />);
      fireEvent.click(button());
      const japanese = screen.getByRole("option", { name: "日本語" });
      expect(japanese.querySelector('[lang="ja"]')).toHaveTextContent("日本語");
    });
  });
});
