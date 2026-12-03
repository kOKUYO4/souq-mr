import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { BUNDLE_PATH, buildDashboardSql } from "../../scripts/bundle-dashboard-sql.mjs";

describe("supabase/dashboard-setup.sql", () => {
  it("est à jour avec les migrations (sinon : npm run sql:bundle)", async () => {
    const committed = await readFile(BUNDLE_PATH, "utf8");
    expect(committed).toBe(await buildDashboardSql());
  });
});
