import { describe, expect, it } from "vitest";
import fr from "@/i18n/dictionaries/fr";
import ar from "@/i18n/dictionaries/ar";

/** Liste les chemins de toutes les feuilles : "home.title", "nav.home"… */
function leafPaths(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    leafPaths(child, prefix ? `${prefix}.${key}` : key),
  );
}

function leafValues(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value !== "object" || value === null) return [];
  return Object.values(value).flatMap(leafValues);
}

describe("dictionnaires", () => {
  it("ont exactement les mêmes clés en français et en arabe", () => {
    // `satisfies` vérifie les clés manquantes à la compilation ; ce test attrape aussi les clés en trop.
    expect(leafPaths(ar).sort()).toEqual(leafPaths(fr).sort());
  });

  it("n'ont aucune traduction vide", () => {
    for (const text of [...leafValues(fr), ...leafValues(ar)]) {
      expect(text.trim()).not.toBe("");
    }
  });

  it("contiennent bien de l'arabe dans le dictionnaire arabe", () => {
    expect(ar.home.title).toMatch(/[؀-ۿ]/);
  });
});
