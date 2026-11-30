"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LOCALE_COOKIE, localizePath, type Locale } from "@/i18n/config";

type Props = {
  target: Locale;
  label: string;
  ariaLabel: string;
};

const ONE_YEAR = 60 * 60 * 24 * 365;

/** Bascule vers la même page dans l'autre langue et mémorise le choix. */
export function LanguageSwitcher({ target, label, ariaLabel }: Props) {
  const pathname = usePathname() ?? "/";

  return (
    <Link
      href={localizePath(pathname, target)}
      hrefLang={target}
      lang={target}
      aria-label={ariaLabel}
      onClick={() => {
        document.cookie = `${LOCALE_COOKIE}=${target}; Path=/; Max-Age=${ONE_YEAR}; SameSite=Lax`;
      }}
      className="rounded-full border border-border px-3 py-1.5 text-sm font-medium hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      {label}
    </Link>
  );
}
