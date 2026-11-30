import type { Metadata } from "next";
import Link from "next/link";
import fr from "@/i18n/dictionaries/fr";
import ar from "@/i18n/dictionaries/ar";
import "./globals.css";

/**
 * 404 pour toute URL qui ne correspond à aucune route (statut HTTP 404, pas de « soft 404 »).
 * Rendu hors du layout [lang] : la langue est inconnue, on affiche donc les deux.
 */
export const metadata: Metadata = {
  title: `${fr.notFound.title} · ${fr.meta.siteName}`,
  robots: { index: false },
};

export default function GlobalNotFound() {
  return (
    <html lang="fr" className="h-full antialiased">
      <body className="flex min-h-full items-center justify-center bg-surface p-6 text-foreground">
        <main className="grid max-w-3xl gap-10 text-center sm:grid-cols-2">
          <section lang="fr" dir="ltr">
            <h1 className="text-2xl font-bold">{fr.notFound.title}</h1>
            <p className="mt-3 text-foreground-muted">{fr.notFound.body}</p>
            <Link href="/fr" className="mt-6 inline-block font-medium text-primary underline">
              {fr.notFound.backHome}
            </Link>
          </section>
          <section lang="ar" dir="rtl">
            <h2 className="text-2xl font-bold">{ar.notFound.title}</h2>
            <p className="mt-3 text-foreground-muted">{ar.notFound.body}</p>
            <Link href="/ar" className="mt-6 inline-block font-medium text-primary underline">
              {ar.notFound.backHome}
            </Link>
          </section>
        </main>
      </body>
    </html>
  );
}
