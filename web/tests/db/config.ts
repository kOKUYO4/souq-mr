/** Connexion « administrateur » au serveur Postgres de test (CI : service postgres ; local : votre Postgres). */
export const ADMIN_DATABASE_URL =
  process.env.TEST_DATABASE_ADMIN_URL ?? "postgres://postgres:postgres@localhost:5432/postgres";

export const TEST_DATABASE_NAME = "nuqta_test";

export function testDatabaseUrl(): string {
  const url = new URL(ADMIN_DATABASE_URL);
  url.pathname = `/${TEST_DATABASE_NAME}`;
  return url.toString();
}
