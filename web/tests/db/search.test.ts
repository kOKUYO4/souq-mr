import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { TestDb } from "./harness";

let db: TestDb;

beforeAll(async () => {
  db = await TestDb.connect();
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.begin();
});
afterEach(async () => {
  await db.rollback();
});

async function normalize(text: string): Promise<string> {
  const { rows } = await db.query<{ n: string }>("select public.normalize_search($1) as n", [text]);
  return rows[0]!.n;
}

describe("normalize_search", () => {
  it.each([
    ["أحمد", "احمد"], // hamza sur alif
    ["إسلام", "اسلام"], // hamza sous alif
    ["آمنة", "امنه"], // alif madda + ta marbuta
    ["مُحَمَّد", "محمد"], // voyelles courtes (tashkil)
    ["مـــرسيدس", "مرسيدس"], // tatweel
    ["مستشفى", "مستشفي"], // alif maqsura
    ["Kaédi", "kaedi"], // accents latins
    ["ZOUÉRATE", "zouerate"],
  ])("%s → %s", async (input, expected) => {
    expect(await normalize(input)).toBe(expected);
  });
});

describe("recherche plein texte", () => {
  async function search(query: string): Promise<string[]> {
    await db.asAnon();
    const { rows } = await db.query<{ title: string }>(
      `select title from public.listings
       where search_tsv @@ plainto_tsquery('simple', public.normalize_search($1))
       order by ts_rank(search_tsv, plainto_tsquery('simple', public.normalize_search($1))) desc`,
      [query],
    );
    return rows.map((r) => r.title);
  }

  it("trouve une annonce arabe quelle que soit l'orthographe de la requête", async () => {
    const seller = await db.createUser("Vendeur");
    await db.createListing(seller, { title: "سيارة تويوتا للبيع في نواكشوط", description: "حالة ممتازة" });
    await db.createListing(seller, { title: "Réfrigérateur Samsung", description: "Très bon état" });

    expect(await search("سياره")).toEqual(["سيارة تويوتا للبيع في نواكشوط"]);
    expect(await search("refrigerateur")).toEqual(["Réfrigérateur Samsung"]);
  });

  it("classe le titre avant la description", async () => {
    const seller = await db.createUser("Vendeur");
    await db.createListing(seller, { title: "Table en bois massif", description: "Avec 4 chaises iphone" });
    await db.createListing(seller, { title: "iPhone 12 Pro", description: "Débloqué" });
    expect(await search("iphone")).toEqual(["iPhone 12 Pro", "Table en bois massif"]);
  });

  it("n'expose jamais un brouillon dans les résultats", async () => {
    const seller = await db.createUser("Vendeur");
    await db.createListing(seller, { title: "Télévision LG brouillon", status: "draft" });
    expect(await search("television")).toEqual([]);
  });
});
