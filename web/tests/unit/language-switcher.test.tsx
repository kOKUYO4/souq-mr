import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LanguageSwitcher } from "@/components/language-switcher";

vi.mock("next/navigation", () => ({ usePathname: () => "/fr/annonces/42" }));

afterEach(() => {
  cleanup();
  document.cookie = "NUQTA_LOCALE=; Max-Age=0; Path=/";
});

describe("LanguageSwitcher", () => {
  it("pointe vers la même page dans l'autre langue, avec les attributs de langue", () => {
    render(<LanguageSwitcher target="ar" label="العربية" ariaLabel="Afficher le site en arabe" />);
    const link = screen.getByRole("link", { name: "Afficher le site en arabe" });
    expect(link.getAttribute("href")).toBe("/ar/annonces/42");
    expect(link.getAttribute("lang")).toBe("ar");
    expect(link.getAttribute("hreflang")).toBe("ar");
  });

  it("mémorise le choix dans un cookie", () => {
    render(<LanguageSwitcher target="ar" label="العربية" ariaLabel="Afficher le site en arabe" />);
    const link = screen.getByRole("link");
    // jsdom ne sait pas naviguer : on bloque la navigation, seul l'effet de bord nous intéresse.
    link.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(link);
    expect(document.cookie).toContain("NUQTA_LOCALE=ar");
  });
});
