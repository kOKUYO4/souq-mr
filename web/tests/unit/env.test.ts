import { describe, expect, it } from "vitest";
import { parsePublicEnv } from "@/lib/env/public";
import { parseServerEnv } from "@/lib/env/server";

const valid = {
  NEXT_PUBLIC_SITE_URL: "https://nuqta.mr",
  NEXT_PUBLIC_SUPABASE_URL: "https://abcdefgh.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_0123456789abcdef",
  SUPABASE_SERVICE_ROLE_KEY: "sb_secret_0123456789abcdefghij",
};

describe("parsePublicEnv", () => {
  it("accepte une configuration valide", () => {
    expect(parsePublicEnv(valid).NEXT_PUBLIC_SUPABASE_URL).toBe("https://abcdefgh.supabase.co");
  });

  it("nettoie les espaces et retours à la ligne collés depuis un tableau de bord", () => {
    const env = parsePublicEnv({
      ...valid,
      NEXT_PUBLIC_SUPABASE_URL: "  https://abcdefgh.supabase.co/\n",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: `${valid.NEXT_PUBLIC_SUPABASE_ANON_KEY}\n`,
    });
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe("https://abcdefgh.supabase.co");
    expect(env.NEXT_PUBLIC_SUPABASE_ANON_KEY).toBe(valid.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  });

  it("refuse une URL invalide ou non HTTP", () => {
    expect(() => parsePublicEnv({ ...valid, NEXT_PUBLIC_SUPABASE_URL: "pas-une-url" })).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL/,
    );
    expect(() => parsePublicEnv({ ...valid, NEXT_PUBLIC_SITE_URL: "ftp://nuqta.mr" })).toThrow(
      /NEXT_PUBLIC_SITE_URL/,
    );
  });

  it("nomme les variables manquantes sans jamais afficher de valeur", () => {
    const secret = "sb_publishable_TRES_SECRET_123";
    try {
      parsePublicEnv({ NEXT_PUBLIC_SUPABASE_ANON_KEY: secret });
      expect.unreachable();
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain("NEXT_PUBLIC_SITE_URL");
      expect(message).toContain("NEXT_PUBLIC_SUPABASE_URL");
      expect(message).not.toContain(secret);
    }
  });
});

describe("parseServerEnv", () => {
  it("exige la clé service en plus des variables publiques", () => {
    const withoutService = { ...valid, SUPABASE_SERVICE_ROLE_KEY: undefined };
    expect(() => parseServerEnv(withoutService)).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
    expect(parseServerEnv(valid).SUPABASE_SERVICE_ROLE_KEY).toBe(valid.SUPABASE_SERVICE_ROLE_KEY);
  });
});
