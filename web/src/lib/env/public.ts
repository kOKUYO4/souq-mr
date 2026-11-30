import { z } from "zod";

/**
 * Variables publiques (exposées au navigateur). Next.js les inline au build :
 * chaque variable doit être lue littéralement (process.env.NEXT_PUBLIC_X),
 * jamais via process.env[nom]. Toute modification exige un redéploiement.
 */
/** Nettoie (espaces, retours à la ligne collés), valide, puis retire le « / » final. */
const httpUrl = z
  .string()
  .trim()
  .pipe(z.url({ protocol: /^https?$/ }))
  .transform((u) => u.replace(/\/+$/, ""));

export const publicEnvSchema = z.object({
  NEXT_PUBLIC_SITE_URL: httpUrl,
  NEXT_PUBLIC_SUPABASE_URL: httpUrl,
  // Clé anon (JWT « eyJ… ») ou nouvelle clé publiable (« sb_publishable_… »).
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().trim().min(20),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

export function parsePublicEnv(source: Record<string, string | undefined>): PublicEnv {
  const result = publicEnvSchema.safeParse(source);
  if (!result.success) {
    // On liste uniquement les noms des variables en défaut, jamais leurs valeurs.
    const names = [...new Set(result.error.issues.map((i) => String(i.path[0])))].join(", ");
    throw new Error(`Variables d'environnement publiques invalides ou manquantes : ${names}`);
  }
  return result.data;
}

let cached: PublicEnv | undefined;

export function getPublicEnv(): PublicEnv {
  cached ??= parsePublicEnv({
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  return cached;
}
