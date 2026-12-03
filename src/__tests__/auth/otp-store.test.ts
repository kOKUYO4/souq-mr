/**
 * Tests — lib/otp-store (stockage partagé des codes OTP)
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createMemoryOtpStore,
  createSupabaseOtpStore,
  getOtpStore,
  OTP_MAX_VERIFY_ATTEMPTS,
} from "@/lib/otp-store";

describe("createMemoryOtpStore", () => {
  function setup() {
    let t = 1_000_000;
    const store = createMemoryOtpStore(() => t);
    return { store, advance: (seconds: number) => (t += seconds * 1000) };
  }

  it("bloque le 4e envoi puis rouvre après 10 minutes", async () => {
    const { store, advance } = setup();
    for (let i = 0; i < 3; i++) expect((await store.issue("p", "h")).allowed).toBe(true);
    expect(await store.issue("p", "h")).toEqual({ allowed: false, waitSeconds: 600 });
    advance(601);
    expect((await store.issue("p", "h")).allowed).toBe(true);
  });

  it("rejette un code expiré", async () => {
    const { store, advance } = setup();
    await store.issue("p", "h");
    advance(601);
    expect(await store.consume("p", "h")).toEqual({ ok: false, reason: "expired" });
  });

  it("invalide le code après 5 essais ratés, même si le 6e est juste", async () => {
    const { store } = setup();
    await store.issue("p", "bon");
    for (let i = 0; i < OTP_MAX_VERIFY_ATTEMPTS; i++) {
      expect(await store.consume("p", "faux")).toEqual({ ok: false, reason: "invalid" });
    }
    expect(await store.consume("p", "bon")).toEqual({ ok: false, reason: "max_attempts" });
    expect(await store.consume("p", "bon")).toEqual({ ok: false, reason: "invalid" });
  });

  it("un code consommé ne remet pas à zéro le compteur d'envois", async () => {
    const { store } = setup();
    for (let i = 0; i < 3; i++) {
      await store.issue("p", "h");
      expect(await store.consume("p", "h")).toEqual({ ok: true });
    }
    expect((await store.issue("p", "h")).allowed).toBe(false);
  });

  it("isole les numéros entre eux", async () => {
    const { store } = setup();
    await store.issue("a", "h");
    expect(await store.consume("b", "h")).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("createSupabaseOtpStore", () => {
  it("transmet les paramètres attendus par otp_issue et lit le refus", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [{ allowed: false, wait_seconds: 42 }], error: null });
    const store = createSupabaseOtpStore(rpc);
    expect(await store.issue("+22236000000", "hash")).toEqual({ allowed: false, waitSeconds: 42 });
    expect(rpc).toHaveBeenCalledWith("otp_issue", {
      p_phone: "+22236000000",
      p_code_hash: "hash",
      p_ttl_seconds: 600,
      p_max_sends: 3,
      p_window_seconds: 600,
    });
  });

  it.each(["ok", "invalid", "expired", "max_attempts"] as const)("traduit la réponse « %s » de otp_consume", async (status) => {
    const store = createSupabaseOtpStore(vi.fn().mockResolvedValue({ data: status, error: null }));
    const result = await store.consume("p", "h");
    expect(result).toEqual(status === "ok" ? { ok: true } : { ok: false, reason: status });
  });

  it("remonte une erreur si la table n'existe pas encore (SQL non exécuté)", async () => {
    const store = createSupabaseOtpStore(
      vi.fn().mockResolvedValue({ data: null, error: { message: "function public.otp_issue does not exist" } }),
    );
    await expect(store.issue("p", "h")).rejects.toThrow(/otp_issue/);
  });

  it("refuse une réponse inconnue au lieu de laisser passer", async () => {
    const store = createSupabaseOtpStore(vi.fn().mockResolvedValue({ data: "yes", error: null }));
    await expect(store.consume("p", "h")).rejects.toThrow(/inattendue/);
  });
});

describe("getOtpStore", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("en production sans Supabase, refuse de retomber sur la mémoire", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    expect(() => getOtpStore()).toThrow(/Stockage OTP indisponible/);
  });
});
