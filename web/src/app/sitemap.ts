import type { MetadataRoute } from "next";
import { locales } from "@/i18n/config";
import { getSiteUrl } from "@/lib/site";

/** Pages statiques uniquement pour l'instant ; les annonces et catégories seront ajoutées avec leurs modules. */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = getSiteUrl();
  const languages = Object.fromEntries(
    locales.map((l) => [l, new URL(`/${l}`, base).toString()]),
  );
  return locales.map((locale) => ({
    url: new URL(`/${locale}`, base).toString(),
    changeFrequency: "daily",
    priority: 1,
    alternates: { languages },
  }));
}
