import { describe, expect, it } from "vitest";
import { hasLocale, localizePath, negotiateLocale, stripLocale } from "@/i18n/config";

describe("negotiateLocale", () => {
  it.each([
    [null, "fr"],
    ["", "fr"],
    ["ar-MR,ar;q=0.9,fr;q=0.8", "ar"],
    ["fr-FR,fr;q=0.9,ar;q=0.8", "fr"],
    ["en-US,en;q=0.9", "fr"], // langue non gérée → français
    ["en-US,ar;q=0.5", "ar"], // première langue gérée
    ["fr;q=0.3,ar;q=0.7", "ar"], // le poids prime sur l'ordre
    ["ar;q=0,fr;q=0.1", "fr"], // q=0 signifie « refusé »
    ["*", "fr"],
    ["ar;q=abc", "fr"], // poids invalide ignoré
    ["AR-mr", "ar"], // insensible à la casse
  ])("Accept-Language %j → %s", (header, expected) => {
    expect(negotiateLocale(header)).toBe(expected);
  });
});

describe("hasLocale", () => {
  it("accepte uniquement les langues gérées", () => {
    expect(hasLocale("fr")).toBe(true);
    expect(hasLocale("ar")).toBe(true);
    expect(hasLocale("en")).toBe(false);
    expect(hasLocale("FR")).toBe(false);
    expect(hasLocale(undefined)).toBe(false);
  });
});

describe("stripLocale / localizePath", () => {
  it("retire le préfixe de langue", () => {
    expect(stripLocale("/ar/annonces/123")).toBe("/annonces/123");
    expect(stripLocale("/fr")).toBe("/");
    expect(stripLocale("/annonces")).toBe("/annonces");
  });

  it("construit la même page dans l'autre langue", () => {
    expect(localizePath("/fr", "ar")).toBe("/ar");
    expect(localizePath("/fr/annonces/123", "ar")).toBe("/ar/annonces/123");
    expect(localizePath("/", "fr")).toBe("/fr");
  });
});
