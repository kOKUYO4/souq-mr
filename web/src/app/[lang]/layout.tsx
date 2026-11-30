import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { locales, localeDirection, type Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { LanguageSwitcher } from "@/components/language-switcher";
import { getSiteUrl, isProductionDeployment } from "@/lib/site";
import "../globals.css";

// Requis avec Cache Components : chaque langue est pré-rendue au build.
export async function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const dict = await getDictionary(locale);
  return {
    metadataBase: getSiteUrl(),
    title: { default: dict.meta.defaultTitle, template: `%s · ${dict.meta.siteName}` },
    description: dict.meta.description,
    applicationName: dict.meta.siteName,
    openGraph: {
      type: "website",
      siteName: dict.meta.siteName,
      locale: locale === "ar" ? "ar_MR" : "fr_MR",
    },
    robots: isProductionDeployment() ? undefined : { index: false, follow: false },
  };
}

export const viewport: Viewport = {
  themeColor: "#0b7a4b",
  width: "device-width",
  initialScale: 1,
};

const otherLocale: Record<Locale, Locale> = { fr: "ar", ar: "fr" };

export default async function LocaleLayout({ children }: LayoutProps<"/[lang]">) {
  const locale = await getLocale();
  const dict = await getDictionary(locale);

  return (
    <html lang={locale} dir={localeDirection[locale]} className="h-full antialiased">
      <body className="flex min-h-full flex-col bg-surface text-foreground">
        <a
          href="#contenu"
          className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-50 focus:rounded focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
        >
          {dict.nav.skipToContent}
        </a>

        <header className="border-b border-border">
          <nav
            aria-label={dict.nav.home}
            className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3"
          >
            <Link href={`/${locale}`} className="text-xl font-bold tracking-tight text-primary">
              {dict.meta.siteName}
            </Link>
            <LanguageSwitcher
              target={otherLocale[locale]}
              label={dict.nav.switchLanguage}
              ariaLabel={dict.nav.switchLanguageLabel}
            />
          </nav>
        </header>

        <main id="contenu" className="mx-auto w-full max-w-6xl flex-1 px-4 py-10">
          {children}
        </main>

        <footer className="border-t border-border">
          <p className="mx-auto max-w-6xl px-4 py-6 text-sm text-foreground-muted">
            {dict.meta.siteName} — {dict.footer.rights}
          </p>
        </footer>
      </body>
    </html>
  );
}
