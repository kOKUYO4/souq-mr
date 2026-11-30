import { expect, test } from "@playwright/test";

test.describe("routage par langue", () => {
  test("la racine redirige vers le français par défaut", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/fr$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  });

  test("un navigateur arabophone arrive sur la version arabe, en RTL", async ({ browser }) => {
    const context = await browser.newContext({ locale: "ar-MR" });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page).toHaveURL(/\/ar$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("اشترِ وبِع بالقرب منك");
    await context.close();
  });

  test("le choix de langue est mémorisé pour les visites suivantes", async ({ page }) => {
    await page.goto("/fr");
    await page.getByRole("link", { name: "Afficher le site en arabe" }).click();
    await expect(page).toHaveURL(/\/ar$/);

    await page.goto("/");
    await expect(page).toHaveURL(/\/ar$/);
  });

  test("chaque page déclare sa canonical et ses versions linguistiques", async ({ page }) => {
    await page.goto("/ar");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/ar$/);
    await expect(page.locator('link[rel="alternate"][hreflang="fr"]')).toHaveAttribute("href", /\/fr$/);
    await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveCount(1);
  });
});

test.describe("pages introuvables", () => {
  test("une URL inconnue renvoie un vrai 404 (pas de soft 404)", async ({ page }) => {
    const response = await page.goto("/fr/cette-page-nexiste-pas");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Page introuvable" })).toBeVisible();
  });

  test("une route API inconnue renvoie 404", async ({ request }) => {
    const response = await request.get("/api/inexistant");
    expect(response.status()).toBe(404);
  });
});
