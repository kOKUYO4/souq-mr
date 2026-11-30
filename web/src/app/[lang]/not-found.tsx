import Link from "next/link";
import { getDictionary, getLocale } from "@/i18n/dictionaries";

/** Affiché quand une page appelle notFound() (ex. annonce supprimée). Statut HTTP 404. */
export default async function NotFound() {
  const locale = await getLocale();
  const dict = await getDictionary(locale);

  return (
    <section className="mx-auto max-w-xl py-16 text-center">
      <h1 className="text-2xl font-bold">{dict.notFound.title}</h1>
      <p className="mt-3 text-foreground-muted">{dict.notFound.body}</p>
      <Link
        href={`/${locale}`}
        className="mt-8 inline-block rounded-lg bg-primary px-5 py-2.5 font-medium text-primary-foreground"
      >
        {dict.notFound.backHome}
      </Link>
    </section>
  );
}
