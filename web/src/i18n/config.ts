/**
 * Configuration des langues. Module pur (aucun import Next.js) : utilisable
 * dans le proxy, les composants serveur, les composants client et les tests.
 */
export const locales = ["fr", "ar"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "fr";

export const localeDirection: Record<Locale, "ltr" | "rtl"> = {
  fr: "ltr",
  ar: "rtl",
};

export const LOCALE_COOKIE = "NUQTA_LOCALE";

export function hasLocale(value: string | undefined | null): value is Locale {
  return value != null && (locales as readonly string[]).includes(value);
}

/**
 * Choisit la langue à partir d'un en-tête Accept-Language
 * (ex. "ar-MR,ar;q=0.9,fr;q=0.8"). Ne retient que la langue principale
 * ("ar-MR" → "ar"), respecte les poids q et ignore les entrées invalides.
 */
export function negotiateLocale(acceptLanguage: string | null | undefined): Locale {
  if (!acceptLanguage) return defaultLocale;

  const ranked = acceptLanguage
    .split(",")
    .map((part, index) => {
      const [tag = "", ...params] = part.trim().split(";");
      const qParam = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const q = qParam ? Number(qParam.slice(2)) : 1;
      return {
        lang: tag.trim().toLowerCase().split("-")[0],
        q: Number.isFinite(q) && q >= 0 && q <= 1 ? q : 0,
        index,
      };
    })
    .filter((entry) => entry.q > 0)
    // Tri stable : à poids égal, l'ordre de l'en-tête prime.
    .sort((a, b) => b.q - a.q || a.index - b.index);

  return ranked.find((entry) => hasLocale(entry.lang))?.lang as Locale | undefined
    ?? defaultLocale;
}

/** Retire le préfixe de langue d'un chemin : "/ar/annonces" → "/annonces". */
export function stripLocale(pathname: string): string {
  const [, first, ...rest] = pathname.split("/");
  if (!hasLocale(first)) return pathname;
  return "/" + rest.join("/");
}

/** Construit l'URL d'un même contenu dans une autre langue. */
export function localizePath(pathname: string, locale: Locale): string {
  const bare = stripLocale(pathname);
  return bare === "/" ? `/${locale}` : `/${locale}${bare}`;
}
