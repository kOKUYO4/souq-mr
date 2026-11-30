/**
 * GET /api/health — diagnostic de configuration sans fuite de secrets.
 *
 * Ne renvoie que des booléens et des codes HTTP : jamais d'URL, de préfixe
 * ou de longueur de clé. Remplace l'ancien /api/debug.
 */
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

type Check = { ok: boolean; status?: number; error?: string };

async function probe(url: string, apikey: string): Promise<Check> {
  try {
    const res = await fetch(url, {
      headers: { apikey, Authorization: `Bearer ${apikey}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    return { ok: res.ok, status: res.status };
  } catch (e) {
    const name = e instanceof Error ? e.name : "Error";
    // Nom d'erreur uniquement (TimeoutError, TypeError…) : pas de message brut.
    return { ok: false, error: name };
  }
}

export async function GET() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const anon = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();
  const service = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();

  const env = {
    supabaseUrlSet: url.length > 0,
    supabaseUrlValid: /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url),
    anonKeySet: anon.length > 0,
    serviceKeySet: service.length > 0,
    // Un espace ou un retour à la ligne collé dans Vercel est une cause fréquente d'échec.
    hasStrayWhitespace:
      (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "") !== url ||
      (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "") !== anon ||
      (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "") !== service,
  };

  const checks: Record<string, Check> = {};
  if (env.supabaseUrlValid && env.anonKeySet) {
    // /auth/v1/health ne dépend d'aucune table ni règle RLS.
    checks.auth = await probe(`${url}/auth/v1/health`, anon);
    checks.rest = await probe(`${url}/rest/v1/`, anon);
  }

  const healthy =
    env.supabaseUrlValid && env.anonKeySet && env.serviceKeySet &&
    !env.hasStrayWhitespace && Object.values(checks).every((c) => c.ok);

  return NextResponse.json(
    { healthy, env, checks },
    { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
