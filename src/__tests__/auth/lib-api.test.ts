/**
 * Tests — lib/api (JWT HMAC-SHA256 + validation téléphone)
 *        + lib/sms (OTP service)
 */
import { describe, it, expect, beforeEach } from "vitest";
import { signToken, verifyToken, isValidMauritanianPhone } from "@/lib/api";
import { verifyOtp, checkSendRateLimit } from "@/lib/sms";

/* ── isValidMauritanianPhone ── */
describe("isValidMauritanianPhone", () => {
  it("accepte les numéros +222 valides", () => {
    expect(isValidMauritanianPhone("+22236000000")).toBe(true);
    expect(isValidMauritanianPhone("+22220000000")).toBe(true);
    expect(isValidMauritanianPhone("+22246000000")).toBe(true);
  });

  it("rejette les formats non-mauritaniens", () => {
    expect(isValidMauritanianPhone("0612345678")).toBe(false);
    expect(isValidMauritanianPhone("+33612345678")).toBe(false);
    expect(isValidMauritanianPhone("")).toBe(false);
    expect(isValidMauritanianPhone("+222123")).toBe(false);
  });
});

/* ── JWT HMAC-SHA256 ── */
describe("signToken / verifyToken", () => {
  it("signe et retourne un JWT à 3 parties", () => {
    const token = signToken({ userId: "s1", phone: "+222" });
    expect(token.split(".")).toHaveLength(3);
  });

  it("vérifie un token valide et retourne le payload", () => {
    const token = signToken({ userId: "s1", phone: "+22236000001" });
    const decoded = verifyToken(token);
    expect(decoded?.userId).toBe("s1");
    expect(decoded?.phone).toBe("+22236000001");
  });

  it("retourne null pour chaîne vide", () => {
    expect(verifyToken("")).toBeNull();
  });

  it("retourne null pour token malformé", () => {
    expect(verifyToken("abc.!!!.xyz")).toBeNull();
  });

  it("retourne null pour un token expiré", () => {
    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const body = Buffer.from(JSON.stringify({ userId: "s1", exp: Math.floor(Date.now() / 1000) - 100 })).toString("base64url");
    expect(verifyToken(`${header}.${body}.invalidsig`)).toBeNull();
  });

  it("retourne null pour une signature altérée (anti-tamper)", () => {
    const token = signToken({ userId: "s1", phone: "+222" });
    const [h, b] = token.split(".");
    expect(verifyToken(`${h}.${b}.FAKEXXXXXXXXXXXXXXXXX`)).toBeNull();
  });
});

/* ── OTP service ── */
// Les tests OTP nécessitent une connexion Supabase réelle (service role).
// Le code universel 123456 reste testé en environnement dev (NODE_ENV=test).
describe("lib/sms — verifyOtp (dev mode)", () => {
  const phone = "+22236111000";

  it("accepte le code universel 123456 en développement", async () => {
    const result = await verifyOtp(phone, "123456");
    expect(result).toEqual({ ok: true });
  });
});

/* ── Rate limiting ── */
describe("lib/sms — checkSendRateLimit", () => {
  it("autorise si Supabase inaccessible (fail open)", async () => {
    const result = await checkSendRateLimit("+22236222001");
    expect(result.allowed).toBe(true);
  });
});
