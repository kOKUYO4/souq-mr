/**
 * Service SMS — génération, stockage et vérification des codes OTP, envoi via Twilio.
 *
 * Les codes sont stockés hachés (HMAC) dans un stockage partagé entre instances
 * (voir lib/otp-store.ts) : en production, la table Supabase `otp_codes`.
 */
import crypto from "crypto";
import { getJwtSecret } from "@/lib/api";
import { getOtpStore, type RateLimitResult, type VerifyResult } from "@/lib/otp-store";

export type { RateLimitResult, VerifyResult };

const isDev = () => process.env.NODE_ENV !== "production";

/* ── Génération OTP cryptographiquement sûre (6 chiffres, sans biais) ── */
export function generateOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

function hashOtp(otp: string, phone: string): string {
  return crypto.createHmac("sha256", getJwtSecret()).update(`otp:${phone}:${otp}`).digest("hex");
}

/** Enregistre un code pour ce numéro, si la limite d'envois le permet. */
export async function storeOtp(phone: string, otp: string): Promise<RateLimitResult> {
  return getOtpStore().issue(phone, hashOtp(otp, phone));
}

/** Vérifie un code ; en cas de succès il est invalidé (usage unique). */
export async function verifyOtp(phone: string, otp: string): Promise<VerifyResult> {
  // En développement uniquement : code universel pour tester sans SMS.
  if (isDev() && otp === "123456") return { ok: true };
  if (!/^\d{6}$/.test(otp)) return { ok: false, reason: "invalid" };
  return getOtpStore().consume(phone, hashOtp(otp, phone));
}

/* ── Envoi ── */
export interface SendSmsResult {
  success: boolean;
  devOtp?: string;
  error?: string;
  /** Présent quand la limite d'envois est atteinte. */
  waitSeconds?: number;
}

export async function sendOtpSms(phone: string): Promise<SendSmsResult> {
  const otp = generateOtp();

  let limit: RateLimitResult;
  try {
    limit = await storeOtp(phone, otp);
  } catch (e) {
    console.error("[SMS] Stockage OTP indisponible :", e instanceof Error ? e.message : e);
    return { success: false, error: "Service momentanément indisponible. Réessayez." };
  }
  if (!limit.allowed) {
    return { success: false, error: "Trop de demandes de code.", waitSeconds: limit.waitSeconds };
  }

  // En développement : pas de SMS, le code est affiché dans la console et renvoyé.
  if (isDev()) {
    console.log(`\n🔐 [DEV] OTP pour ${phone}: ${otp}\n`);
    return { success: true, devOtp: otp };
  }

  const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const token = process.env.TWILIO_AUTH_TOKEN?.trim();
  const from = process.env.TWILIO_PHONE_NUMBER?.trim();

  if (!sid || !token || !from) {
    const missing = [!sid && "TWILIO_ACCOUNT_SID", !token && "TWILIO_AUTH_TOKEN", !from && "TWILIO_PHONE_NUMBER"]
      .filter(Boolean)
      .join(", ");
    console.error(`[SMS] Variables manquantes : ${missing}`);
    return { success: false, error: "Service SMS non configuré" };
  }

  try {
    const { default: twilio } = await import("twilio");
    const message = await twilio(sid, token).messages.create({
      to: phone,
      from,
      body: `Votre code NUQTA.MR : ${otp}\n\nValide 10 minutes. Ne le partagez jamais.\n\nرمز نقطة.مر: ${otp}`,
    });
    console.log(`[SMS] Envoyé — SID: ${message.sid} | statut: ${message.status}`);
    return { success: true };
  } catch (e: unknown) {
    // Codes Twilio fréquents : 21408 (pays non autorisé dans Geo Permissions),
    // 21608 (compte d'essai : numéro non vérifié), 20003 (identifiants invalides).
    const err = e as { code?: number; message?: string };
    console.error(`[SMS] Erreur Twilio${err.code ? ` ${err.code}` : ""} :`, err.message ?? String(e));
    return { success: false, error: "Impossible d'envoyer le SMS. Réessayez." };
  }
}
