import pg from "pg";
import { expect } from "vitest";
import { testDatabaseUrl } from "./config";

type Row = Record<string, unknown>;

/**
 * Chaque test s'exécute dans une transaction annulée à la fin : aucune donnée ne fuit
 * d'un test à l'autre. On change de rôle comme le fait PostgREST (SET LOCAL role + claims JWT).
 */
export class TestDb {
  private constructor(private readonly client: pg.Client) {}

  static async connect(): Promise<TestDb> {
    const client = new pg.Client({ connectionString: testDatabaseUrl() });
    await client.connect();
    return new TestDb(client);
  }

  close() {
    return this.client.end();
  }

  begin() {
    return this.client.query("begin");
  }

  rollback() {
    return this.client.query("rollback");
  }

  async query<T extends Row = Row>(sql: string, params: unknown[] = []) {
    return this.client.query<T>(sql, params);
  }

  /** Superutilisateur : pour préparer les données de test. */
  async asSuperuser() {
    await this.client.query("reset role; select set_config('request.jwt.claims', '', true)");
  }

  async asAnon() {
    await this.setRole("anon", { role: "anon" });
  }

  async asUser(userId: string) {
    await this.setRole("authenticated", { sub: userId, role: "authenticated" });
  }

  async asServiceRole() {
    await this.setRole("service_role", { role: "service_role" });
  }

  private async setRole(role: string, claims: Record<string, string>) {
    await this.client.query(
      "select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)",
      [role, JSON.stringify(claims)],
    );
  }

  /** Exécute une requête censée échouer ; la transaction reste utilisable ensuite. */
  async expectError(sql: string, params: unknown[] = [], code?: string): Promise<string> {
    await this.client.query("savepoint expect_error");
    try {
      await this.client.query(sql, params);
    } catch (error) {
      await this.client.query("rollback to savepoint expect_error");
      const pgError = error as { code?: string; message: string };
      if (code) expect(pgError.code, pgError.message).toBe(code);
      return pgError.message;
    }
    await this.client.query("rollback to savepoint expect_error");
    throw new Error(`La requête aurait dû échouer : ${sql}`);
  }

  // ── Fabriques de données (exécutées en superutilisateur) ─────────────────

  async createUser(name: string, options: { admin?: boolean } = {}): Promise<string> {
    await this.asSuperuser();
    const { rows } = await this.client.query<{ id: string }>(
      "insert into auth.users (raw_user_meta_data) values ($1) returning id",
      [JSON.stringify({ display_name: name })],
    );
    const id = rows[0]!.id;
    if (options.admin) {
      await this.client.query("update public.profiles set role = 'admin' where id = $1", [id]);
    }
    return id;
  }

  async createListing(
    sellerId: string,
    overrides: Partial<{ title: string; description: string; status: string; price_mru: number }> = {},
  ): Promise<string> {
    await this.asSuperuser();
    const { rows } = await this.client.query<{ id: string }>(
      `insert into public.listings
         (seller_id, category_id, city_slug, title, description, price_mru, condition, status)
       values ($1, (select id from public.categories where slug = 'telephones'), 'nouakchott',
               $2, $3, $4, 'used', $5)
       returning id`,
      [
        sellerId,
        overrides.title ?? "iPhone 13 en bon état",
        overrides.description ?? "Batterie 90 %, vendu avec chargeur.",
        overrides.price_mru ?? 15000,
        overrides.status ?? "active",
      ],
    );
    return rows[0]!.id;
  }

  async createConversation(listingId: string, buyerId: string, sellerId: string): Promise<string> {
    await this.asSuperuser();
    const { rows } = await this.client.query<{ id: string }>(
      "insert into public.conversations (listing_id, buyer_id, seller_id) values ($1, $2, $3) returning id",
      [listingId, buyerId, sellerId],
    );
    return rows[0]!.id;
  }

  async createMessage(conversationId: string, senderId: string, body = "Bonjour"): Promise<string> {
    await this.asSuperuser();
    const { rows } = await this.client.query<{ id: string }>(
      "insert into public.messages (conversation_id, sender_id, body) values ($1, $2, $3) returning id",
      [conversationId, senderId, body],
    );
    return rows[0]!.id;
  }
}

export const PERMISSION_DENIED = "42501"; // privilège manquant OU politique RLS violée
export const CHECK_VIOLATION = "23514";
export const UNIQUE_VIOLATION = "23505";
