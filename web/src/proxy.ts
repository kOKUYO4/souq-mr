import { NextResponse, type NextRequest } from "next/server";
import { LOCALE_COOKIE, hasLocale, negotiateLocale } from "@/i18n/config";

/**
 * Redirige toute URL sans préfixe de langue vers /fr/... ou /ar/...
 * Priorité : cookie de choix explicite > Accept-Language > français.
 *
 * Le proxy ne fait AUCUN contrôle d'accès : l'autorisation est vérifiée côté
 * serveur (Server Actions / Route Handlers) et par la RLS Postgres.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const [, firstSegment] = pathname.split("/");
  if (hasLocale(firstSegment)) return NextResponse.next();

  const cookieLocale = request.cookies.get(LOCALE_COOKIE)?.value;
  const locale = hasLocale(cookieLocale)
    ? cookieLocale
    : negotiateLocale(request.headers.get("accept-language"));

  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${pathname === "/" ? "" : pathname}`;
  url.search = search;
  // 307 : la cible dépend de la langue du visiteur, elle ne doit pas être mise en cache comme définitive.
  const response = NextResponse.redirect(url, 307);
  response.headers.set("Vary", "Accept-Language, Cookie");
  return response;
}

export const config = {
  matcher: [
    // Exclut les API, les fichiers internes Next.js, les fichiers de métadonnées et tout fichier avec extension.
    "/((?!api|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|manifest.webmanifest|.*\\..*).*)",
  ],
};
