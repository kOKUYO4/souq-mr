import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("les en-têtes de sécurité sont présents", async ({ request }) => {
  const response = await request.get("/fr");
  const headers = response.headers();
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["content-security-policy"]).toContain("object-src 'none'");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["strict-transport-security"]).toContain("max-age=");
  expect(headers["x-powered-by"]).toBeUndefined();
});

test("robots.txt et sitemap.xml sont servis", async ({ request }) => {
  expect((await request.get("/robots.txt")).status()).toBe(200);
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  const xml = await sitemap.text();
  expect(xml).toContain("/fr</loc>");
  expect(xml).toContain("/ar</loc>");
});

for (const locale of ["fr", "ar"] as const) {
  test(`aucune violation d'accessibilité détectable automatiquement (${locale})`, async ({ page }) => {
    await page.goto(`/${locale}`);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
}

test("le lien d'évitement mène au contenu principal", async ({ page, isMobile }) => {
  test.skip(isMobile, "navigation clavier : test desktop uniquement");
  await page.goto("/fr");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Aller au contenu" });
  await expect(skip).toBeFocused();
  await skip.press("Enter");
  await expect(page).toHaveURL(/#contenu$/);
});
