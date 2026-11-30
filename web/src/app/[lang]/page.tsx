import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/i18n/dictionaries";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  return {
    // La canonical et les hreflang sont définis par page : dans le layout, ils seraient hérités à tort.
    alternates: {
      canonical: `/${locale}`,
      languages: { fr: "/fr", ar: "/ar", "x-default": "/fr" },
    },
  };
}

export default async function HomePage() {
  const dict = await getDictionary();

  return (
    <section className="mx-auto max-w-2xl py-12 text-center">
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{dict.home.title}</h1>
      <p className="mt-4 text-lg text-foreground-muted">{dict.home.subtitle}</p>
      <p className="mt-10 rounded-lg bg-surface-muted px-4 py-3 text-sm">{dict.home.comingSoon}</p>
    </section>
  );
}
