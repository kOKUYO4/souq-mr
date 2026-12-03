/**
 * Stockage des codes OTP.
 *
 * - Production : table Supabase `otp_codes` via les fonctions atomiques `otp_issue` /
 *   `otp_consume` (voir supabase/otp-codes.sql). Partagé entre toutes les instances Vercel.
 * - Développement et tests : mémoire locale, même comportement.
 *
 * Seuls des HMAC transitent ici, jamais les codes en clair.
 */
import { getSupabaseAdmin } from "@/lib/supabase";

export const OTP_TTL_SECONDS = 10 * 60;
export const OTP_MAX_SENDS = 3;
export const OTP_SEND_WINDOW_SECONDS = 10 * 60;
export const OTP_MAX_VERIFY_ATTEMPTS = 5;

export interface RateLimitResult {
  allowed: boolean;
  waitSeconds?: number;
}

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: "invalid" | "expired" | "max_attempts" };

export interface OtpStore {
  /** Enregistre un nouveau code si le débit d'envoi le permet. */
  issue(phone: string, codeHash: string): Promise<RateLimitResult>;
  /** Vérifie un code et l'invalide en cas de succès (usage unique). */
  consume(phone: string, codeHash: string): Promise<VerifyResult>;
}

/* ── Mémoire locale (dev / tests) ─────────────────────────────────────────── */

interface MemoryRecord {
  codeHash: string | null;
  expiresAt: number;
  sendCount: number;
  windowStartedAt: number;
  verifyAttempts: number;
}

export function createMemoryOtpStore(now: () => number = Date.now): OtpStore {
  const records = new Map<string, MemoryRecord>();

  return {
    async issue(phone, codeHash) {
      const t = now();
      const existing = records.get(phone);
      const windowOpen = !!existing && existing.windowStartedAt > t - OTP_SEND_WINDOW_SECONDS * 1000;

      if (windowOpen && existing.sendCount >= OTP_MAX_SENDS) {
        const waitMs = existing.windowStartedAt + OTP_SEND_WINDOW_SECONDS * 1000 - t;
        return { allowed: false, waitSeconds: Math.max(1, Math.ceil(waitMs / 1000)) };
      }

      records.set(phone, {
        codeHash,
        expiresAt: t + OTP_TTL_SECONDS * 1000,
        sendCount: windowOpen ? existing.sendCount + 1 : 1,
        windowStartedAt: windowOpen ? existing.windowStartedAt : t,
        verifyAttempts: 0,
      });
      return { allowed: true };
    },

    async consume(phone, codeHash) {
      const record = records.get(phone);
      if (!record || record.codeHash === null) return { ok: false, reason: "invalid" };

      if (record.expiresAt < now()) {
        record.codeHash = null;
        return { ok: false, reason: "expired" };
      }
      if (record.verifyAttempts >= OTP_MAX_VERIFY_ATTEMPTS) {
        record.codeHash = null;
        return { ok: false, reason: "max_attempts" };
      }
      if (record.codeHash !== codeHash) {
        record.verifyAttempts += 1;
        return { ok: false, reason: "invalid" };
      }

      record.codeHash = null; // la fenêtre d'envoi est conservée
      return { ok: true };
    },
  };
}

/* ── Supabase (production) ────────────────────────────────────────────────── */

type SupabaseRpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{
  data: unknown;
  error: { message: string } | null;
}>;

export function createSupabaseOtpStore(rpc: SupabaseRpc): OtpStore {
  return {
    async issue(phone, codeHash) {
      const { data, error } = await rpc("otp_issue", {
        p_phone: phone,
        p_code_hash: codeHash,
        p_ttl_seconds: OTP_TTL_SECONDS,
        p_max_sends: OTP_MAX_SENDS,
        p_window_seconds: OTP_SEND_WINDOW_SECONDS,
      });
      if (error) throw new Error(`otp_issue: ${error.message}`);
      const row = (Array.isArray(data) ? data[0] : data) as
        | { allowed: boolean; wait_seconds: number }
        | undefined;
      if (!row) throw new Error("otp_issue: réponse vide");
      return row.allowed ? { allowed: true } : { allowed: false, waitSeconds: row.wait_seconds };
    },

    async consume(phone, codeHash) {
      const { data, error } = await rpc("otp_consume", {
        p_phone: phone,
        p_code_hash: codeHash,
        p_max_attempts: OTP_MAX_VERIFY_ATTEMPTS,
      });
      if (error) throw new Error(`otp_consume: ${error.message}`);
      switch (data) {
        case "ok":
          return { ok: true };
        case "expired":
        case "max_attempts":
        case "invalid":
          return { ok: false, reason: data };
        default:
          throw new Error(`otp_consume: réponse inattendue ${JSON.stringify(data)}`);
      }
    },
  };
}

/* ── Sélection ────────────────────────────────────────────────────────────── */

let memoryStore: OtpStore | undefined;

/**
 * Production : Supabase obligatoire. On refuse de retomber sur la mémoire, qui
 * provoquerait des « code invalide » aléatoires entre instances.
 */
export function getOtpStore(): OtpStore {
  const hasSupabase =
    !!process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() && !!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (hasSupabase) {
    const admin = getSupabaseAdmin();
    return createSupabaseOtpStore((fn, args) => admin.rpc(fn, args));
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("Stockage OTP indisponible : NEXT_PUBLIC_SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY manquant");
  }
  memoryStore ??= createMemoryOtpStore();
  return memoryStore;
}
