/**
 * Service SMS sécurisé — Twilio (production) + console (développement)
 * OTP stocké dans Supabase pour compatibilité multi-instances Vercel.
 */

import crypto from "crypto";
import { getSupabaseAdmin } from "./supabase";

const isDev = process.env.NODE_ENV !== "production";

/* ── Génération OTP cryptographiquement sûre ── */
function generateOtp(): string {
  const buf = crypto.randomBytes(3);
  const num = (buf.readUIntBE(0, 3) % 900000) + 100000;
  return num.toString();
}

function hashOtp(otp: string, phone: string): string {
  const salt = process.env.JWT_SECRET ?? "nuqta-mr-otp-salt";
  return crypto.createHmac("sha256", salt).update(`${phone}:${otp}`).digest("hex");
}

/* ── Rate limiting ── */
export interface RateLimitResult {
  allowed: boolean;
  waitSeconds?: number;
}

export async function checkSendRateLimit(phone: string): Promise<RateLimitResult> {
  try {
    const admin = getSupabaseAdmin();
    const { data } = await admin
      .from("otp_codes")
      .select("attempts, expires_at")
      .eq("phone", phone)
      .single();

    if (!data) return { allowed: true };

    const expiresAt = new Date(data.expires_at).getTime();
    if (data.attempts >= 3 && expiresAt > Date.now()) {
      return { allowed: false, waitSeconds: Math.ceil((expiresAt - Date.now()) / 1000) };
    }
    return { allowed: true };
  } catch {
    return { allowed: true }; // fail open pour ne pas bloquer les utilisateurs
  }
}

/* ── Stockage OTP dans Supabase ── */
async function storeOtp(phone: string, otp: string): Promise<void> {
  const admin = getSupabaseAdmin();
  const { data: existing } = await admin
    .from("otp_codes")
    .select("attempts")
    .eq("phone", phone)
    .single();

  await admin.from("otp_codes").upsert({
    phone,
    hash: hashOtp(otp, phone),
    expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    attempts: (existing?.attempts ?? 0) + 1,
    verify_attempts: 0,
  });
}

/* ── Vérification OTP ── */
export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: "invalid" | "expired" | "max_attempts" };

export async function verifyOtp(phone: string, otp: string): Promise<VerifyResult> {
  // En dev : code universel 123456 accepté sans store
  if (isDev && otp === "123456") return { ok: true };

  try {
    const admin = getSupabaseAdmin();
    const { data: stored } = await admin
      .from("otp_codes")
      .select("hash, expires_at, verify_attempts")
      .eq("phone", phone)
      .single();

    if (!stored) return { ok: false, reason: "invalid" };

    if (new Date(stored.expires_at).getTime() < Date.now()) {
      await admin.from("otp_codes").delete().eq("phone", phone);
      return { ok: false, reason: "expired" };
    }

    if (stored.verify_attempts >= 5) {
      await admin.from("otp_codes").delete().eq("phone", phone);
      return { ok: false, reason: "max_attempts" };
    }

    const expected = hashOtp(otp, phone);
    const match = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(stored.hash));

    if (!match) {
      await admin.from("otp_codes").update({ verify_attempts: stored.verify_attempts + 1 }).eq("phone", phone);
      return { ok: false, reason: "invalid" };
    }

    await admin.from("otp_codes").delete().eq("phone", phone);
    return { ok: true };
  } catch (e) {
    console.error("[OTP] Erreur Supabase lors de la vérification:", e instanceof Error ? e.message : e);
    return { ok: false, reason: "invalid" };
  }
}

/* ── Envoi SMS via Twilio ── */
export interface SendSmsResult {
  success: boolean;
  devOtp?: string;
  error?: string;
}

export async function sendOtpSms(phone: string): Promise<SendSmsResult> {
  const otp = generateOtp();
  await storeOtp(phone, otp);

  // En développement : log + retourner l'OTP pour tester sans SMS
  if (isDev) {
    console.log(`\n🔐 [DEV] OTP pour ${phone}: ${otp}\n`);
    return { success: true, devOtp: otp };
  }

  // En production : envoi Twilio
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_PHONE_NUMBER;

  console.log("[SMS] Config check — SID:", sid ? `${sid.slice(0,8)}...` : "MANQUANT", "| FROM:", from ?? "MANQUANT");

  if (!sid || !token || !from) {
    const missing = [!sid && "TWILIO_ACCOUNT_SID", !token && "TWILIO_AUTH_TOKEN", !from && "TWILIO_PHONE_NUMBER"].filter(Boolean).join(", ");
    console.error(`[SMS] Variables manquantes : ${missing}`);
    return { success: false, error: "Service SMS non configuré" };
  }

  try {
    const { default: twilio } = await import("twilio");
    const client = twilio(sid, token);

    const msg = await client.messages.create({
      to: phone,
      from,
      body: `Votre code NUQTA.MR : ${otp}\n\nValide 10 minutes. Ne le partagez jamais.\n\nرمز نقطة.مر: ${otp}`,
    });

    console.log(`[SMS] Envoyé — SID message: ${msg.sid} | Statut: ${msg.status}`);
    return { success: true };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[SMS] Erreur Twilio:", msg);
    return { success: false, error: "Impossible d'envoyer le SMS. Réessayez." };
  }
}
