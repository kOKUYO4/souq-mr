import "server-only";
import { z } from "zod";
import { parsePublicEnv, type PublicEnv } from "./public";

/**
 * Secrets serveur. `server-only` fait échouer le build si ce module est importé
 * depuis un composant client : la clé service ne peut pas fuiter vers le navigateur.
 */
export const serverEnvSchema = z.object({
  // Clé service_role (JWT) ou nouvelle clé secrète (« sb_secret_… »). Contourne la RLS :
  // réservée au webhook de paiement et aux tâches d'administration.
  SUPABASE_SERVICE_ROLE_KEY: z.string().trim().min(20),
});

export type ServerEnv = z.infer<typeof serverEnvSchema> & PublicEnv;

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((i) => String(i.path[0])))].join(", ");
    throw new Error(`Variables d'environnement serveur invalides ou manquantes : ${names}`);
  }
  return { ...parsePublicEnv(source), ...result.data };
}

let cached: ServerEnv | undefined;

/** Validation paresseuse : le build des pages statiques n'exige pas les secrets. */
export function getServerEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}
