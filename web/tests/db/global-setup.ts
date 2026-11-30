import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { ADMIN_DATABASE_URL, TEST_DATABASE_NAME, testDatabaseUrl } from "./config";

const root = path.resolve(import.meta.dirname, "../..");

/**
 * Recrée une base vierge, applique le stub Supabase, TOUTES les migrations dans l'ordre,
 * puis le seed. Les tests vérifient donc exactement ce qui sera déployé.
 */
export default async function setup() {
  const admin = new pg.Client({ connectionString: ADMIN_DATABASE_URL });
  await admin.connect();
  try {
    await admin.query(`drop database if exists ${TEST_DATABASE_NAME} with (force)`);
    await admin.query(`create database ${TEST_DATABASE_NAME}`);
  } finally {
    await admin.end();
  }

  const db = new pg.Client({ connectionString: testDatabaseUrl() });
  await db.connect();
  try {
    const migrationsDir = path.join(root, "supabase/migrations");
    const migrations = (await readdir(migrationsDir)).filter((f) => f.endsWith(".sql")).sort();
    const files = [
      path.join(root, "tests/db/supabase-stub.sql"),
      ...migrations.map((f) => path.join(migrationsDir, f)),
      path.join(root, "supabase/seed.sql"),
    ];
    for (const file of files) {
      try {
        await db.query(await readFile(file, "utf8"));
      } catch (error) {
        throw new Error(`Échec en appliquant ${path.relative(root, file)} : ${(error as Error).message}`);
      }
    }
  } finally {
    await db.end();
  }
}
