/**
 * Tests — lib/api (JWT HMAC-SHA256 + validation téléphone)
 *        + lib/sms (OTP service)
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { signToken, verifyToken, isValidMauritanianPhone, getJwtSecret } from "@/lib/api";
import { storeOtp, verifyOtp, generateOtp } from "@/lib/sms";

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

/* ── Secret JWT ── */
describe("getJwtSecret", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("refuse de fonctionner en production sans secret (jamais de valeur par défaut)", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("JWT_SECRET", "");
    expect(() => getJwtSecret()).toThrow(/JWT_SECRET/);
  });

  it("refuse un secret trop court en production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("JWT_SECRET", "court");
    expect(() => getJwtSecret()).toThrow(/JWT_SECRET/);
  });

  it("en production sans secret, aucune session n'est acceptée", () => {
    const token = signToken({ userId: "s1" }); // signé avec le secret de dev
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("JWT_SECRET", "");
    expect(verifyToken(token)).toBeNull();
  });

  it("utilise le secret fourni (espaces retirés)", () => {
    const secret = "a".repeat(64);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("JWT_SECRET", `  ${secret}\n`);
    expect(getJwtSecret()).toBe(secret);
  });
});

/* ── OTP service ── */
describe("lib/sms — storeOtp / verifyOtp", () => {
  it("génère des codes à 6 chiffres", () => {
    for (let i = 0; i < 50; i++) expect(generateOtp()).toMatch(/^\d{6}$/);
  });

  it("accepte le code universel 123456 en développement", async () => {
    expect(await verifyOtp("+22236111000", "123456")).toEqual({ ok: true });
  });

  it("accepte un OTP stocké valide", async () => {
    const phone = "+22236111001";
    await storeOtp(phone, "987654");
    expect(await verifyOtp(phone, "987654")).toEqual({ ok: true });
  });

  it("rejette un OTP incorrect", async () => {
    const phone = "+22236111002";
    await storeOtp(phone, "111111");
    expect(await verifyOtp(phone, "999999")).toEqual({ ok: false, reason: "invalid" });
  });

  it("invalide l'OTP après utilisation (usage unique)", async () => {
    const phone = "+22236111003";
    await storeOtp(phone, "222222");
    expect(await verifyOtp(phone, "222222")).toEqual({ ok: true });
    expect((await verifyOtp(phone, "222222")).ok).toBe(false);
  });

  it("limite à 3 envois par fenêtre", async () => {
    const phone = "+22236111004";
    for (let i = 0; i < 3; i++) expect((await storeOtp(phone, "333333")).allowed).toBe(true);
    const fourth = await storeOtp(phone, "333333");
    expect(fourth.allowed).toBe(false);
    expect(fourth.waitSeconds).toBeGreaterThan(0);
  });
});
