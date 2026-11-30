import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CHECK_VIOLATION, PERMISSION_DENIED, TestDb, UNIQUE_VIOLATION } from "./harness";

let db: TestDb;

beforeAll(async () => {
  db = await TestDb.connect();
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.begin();
});
afterEach(async () => {
  await db.rollback();
});

describe("garde-fou global", () => {
  it("toutes les tables du schéma public ont la RLS activée", async () => {
    const { rows } = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(rows.map((r) => r.relname)).toEqual([]);
  });

  it("auth.users (numéros de téléphone) est inaccessible aux clients", async () => {
    await db.createUser("Awa");
    await db.asAnon();
    await db.expectError("select * from auth.users", [], PERMISSION_DENIED);
    await db.asUser(await db.createUser("Moussa"));
    await db.expectError("select phone from auth.users", [], PERMISSION_DENIED);
  });
});

describe("profils", () => {
  it("sont créés automatiquement à l'inscription, sans numéro de téléphone", async () => {
    const id = await db.createUser("Fatimetou");
    const { rows } = await db.query("select * from public.profiles where id = $1", [id]);
    expect(rows[0]).toMatchObject({ display_name: "Fatimetou", role: "user", badge: "none" });
    expect(rows[0]).not.toHaveProperty("phone");
  });

  it("un nom absent ou invalide donne un nom par défaut", async () => {
    const tooShort = await db.createUser("x");
    const blank = await db.createUser("   ");
    const { rows } = await db.query<{ display_name: string }>(
      "select display_name from public.profiles where id = any($1)",
      [[tooShort, blank]],
    );
    expect(rows.map((r) => r.display_name)).toEqual(["Utilisateur", "Utilisateur"]);
  });

  it("chacun modifie son propre profil, pas celui des autres", async () => {
    const me = await db.createUser("Sidi");
    const other = await db.createUser("Mariem");
    await db.asUser(me);

    const own = await db.query("update public.profiles set display_name = 'Sidi Ahmed' where id = $1", [me]);
    expect(own.rowCount).toBe(1);

    const foreign = await db.query("update public.profiles set display_name = 'Pirate' where id = $1", [other]);
    expect(foreign.rowCount).toBe(0);
  });

  it("personne ne peut s'attribuer le rôle admin ou un badge", async () => {
    const me = await db.createUser("Opportuniste");
    await db.asUser(me);
    await db.expectError("update public.profiles set role = 'admin' where id = $1", [me], PERMISSION_DENIED);
    await db.expectError("update public.profiles set badge = 'verified' where id = $1", [me], PERMISSION_DENIED);
  });

  it("un admin peut attribuer un badge", async () => {
    const admin = await db.createUser("Admin", { admin: true });
    const seller = await db.createUser("Vendeur");
    await db.asUser(admin);
    const res = await db.query("update public.profiles set badge = 'verified' where id = $1", [seller]);
    expect(res.rowCount).toBe(1);
  });
});

describe("annonces", () => {
  it("un visiteur ne voit que les annonces actives", async () => {
    const seller = await db.createUser("Vendeur");
    const active = await db.createListing(seller);
    await db.createListing(seller, { status: "draft" });
    await db.createListing(seller, { status: "paused" });
    await db.createListing(seller, { status: "removed" });

    await db.asAnon();
    const { rows } = await db.query<{ id: string }>("select id from public.listings");
    expect(rows.map((r) => r.id)).toEqual([active]);
  });

  it("le vendeur voit aussi ses brouillons, pas ceux des autres", async () => {
    const me = await db.createUser("Moi");
    const other = await db.createUser("Autre");
    const myDraft = await db.createListing(me, { status: "draft" });
    await db.createListing(other, { status: "draft" });

    await db.asUser(me);
    const { rows } = await db.query<{ id: string }>("select id from public.listings");
    expect(rows.map((r) => r.id)).toEqual([myDraft]);
  });

  it("la création rattache l'annonce à son auteur et date la publication", async () => {
    const me = await db.createUser("Vendeur");
    await db.asUser(me);
    const { rows } = await db.query<{ seller_id: string; published_at: Date | null }>(
      `insert into public.listings (category_id, city_slug, title, price_mru, condition)
       values ((select id from public.categories where slug = 'vehicules'), 'nouadhibou',
               'Toyota Hilux 2015', 2500000, 'used')
       returning seller_id, published_at`,
    );
    expect(rows[0]!.seller_id).toBe(me);
    expect(rows[0]!.published_at).toBeInstanceOf(Date);
  });

  it("impossible de publier au nom d'un autre vendeur", async () => {
    const me = await db.createUser("Moi");
    const victim = await db.createUser("Victime");
    await db.asUser(me);
    await db.expectError(
      `insert into public.listings (seller_id, category_id, city_slug, title, price_mru, condition)
       values ($1, (select id from public.categories where slug = 'autres'), 'rosso', 'Annonce piégée', 1, 'new')`,
      [victim],
      PERMISSION_DENIED,
    );
  });

  it("impossible de créer une annonce déjà « retirée »", async () => {
    await db.asUser(await db.createUser("Moi"));
    await db.expectError(
      `insert into public.listings (category_id, city_slug, title, price_mru, condition, status)
       values ((select id from public.categories where slug = 'autres'), 'rosso', 'Titre valide', 1, 'new', 'removed')`,
      [],
      PERMISSION_DENIED,
    );
  });

  it("impossible de modifier l'annonce d'un autre", async () => {
    const owner = await db.createUser("Propriétaire");
    const listing = await db.createListing(owner);
    await db.asUser(await db.createUser("Intrus"));
    const res = await db.query("update public.listings set price_mru = 1 where id = $1", [listing]);
    expect(res.rowCount).toBe(0);
  });

  it("un vendeur ne peut pas s'offrir une mise en avant gratuite", async () => {
    const me = await db.createUser("Malin");
    const listing = await db.createListing(me);
    await db.asUser(me);
    await db.expectError(
      "update public.listings set boosted_until = now() + interval '30 days' where id = $1",
      [listing],
      PERMISSION_DENIED,
    );
  });

  it("seul le serveur (service_role) pose une mise en avant", async () => {
    const me = await db.createUser("Client payant");
    const listing = await db.createListing(me);
    await db.asServiceRole();
    const res = await db.query(
      "update public.listings set boosted_until = now() + interval '7 days' where id = $1",
      [listing],
    );
    expect(res.rowCount).toBe(1);
  });

  it("une annonce retirée par la modération ne peut pas être réactivée par son vendeur", async () => {
    const me = await db.createUser("Vendeur");
    const listing = await db.createListing(me, { status: "removed" });
    await db.asUser(me);
    const res = await db.query("update public.listings set status = 'active' where id = $1", [listing]);
    expect(res.rowCount).toBe(0);
  });

  it("un vendeur ne peut pas se faire passer pour la modération", async () => {
    const me = await db.createUser("Vendeur");
    const listing = await db.createListing(me);
    await db.asUser(me);
    await db.expectError(
      "update public.listings set status = 'removed' where id = $1",
      [listing],
      PERMISSION_DENIED,
    );
  });

  it("un admin peut retirer n'importe quelle annonce", async () => {
    const listing = await db.createListing(await db.createUser("Vendeur"));
    await db.asUser(await db.createUser("Modérateur", { admin: true }));
    const res = await db.query("update public.listings set status = 'removed' where id = $1", [listing]);
    expect(res.rowCount).toBe(1);
  });

  it("les contraintes rejettent un titre trop court ou un prix négatif", async () => {
    await db.asUser(await db.createUser("Vendeur"));
    const insert = `insert into public.listings (category_id, city_slug, title, price_mru, condition)
       values ((select id from public.categories where slug = 'autres'), 'atar', $1, $2, 'new')`;
    await db.expectError(insert, ["abc", 100], CHECK_VIOLATION);
    await db.expectError(insert, ["Titre correct", -5], CHECK_VIOLATION);
  });
});

describe("photos d'annonce", () => {
  it("seul le vendeur ajoute des photos à son annonce, 10 au maximum", async () => {
    const owner = await db.createUser("Vendeur");
    const listing = await db.createListing(owner);

    await db.asUser(await db.createUser("Intrus"));
    await db.expectError(
      "insert into public.listing_images (listing_id, path, position) values ($1, 'x.jpg', 0)",
      [listing],
      PERMISSION_DENIED,
    );

    await db.asUser(owner);
    await db.query("insert into public.listing_images (listing_id, path, position) values ($1, 'a.jpg', 0)", [listing]);
    await db.expectError(
      "insert into public.listing_images (listing_id, path, position) values ($1, 'k.jpg', 10)",
      [listing],
      CHECK_VIOLATION,
    );
  });

  it("les photos d'un brouillon sont invisibles du public", async () => {
    const owner = await db.createUser("Vendeur");
    const draft = await db.createListing(owner, { status: "draft" });
    await db.asSuperuser();
    await db.query("insert into public.listing_images (listing_id, path, position) values ($1, 'a.jpg', 0)", [draft]);

    await db.asAnon();
    const { rows } = await db.query("select * from public.listing_images");
    expect(rows).toEqual([]);
  });
});

describe("favoris", () => {
  it("sont strictement privés", async () => {
    const me = await db.createUser("Moi");
    const other = await db.createUser("Autre");
    const listing = await db.createListing(await db.createUser("Vendeur"));

    await db.asUser(other);
    await db.query("insert into public.favorites (listing_id) values ($1)", [listing]);

    await db.asUser(me);
    expect((await db.query("select * from public.favorites")).rows).toEqual([]);
    await db.expectError(
      "insert into public.favorites (user_id, listing_id) values ($1, $2)",
      [other, listing],
      PERMISSION_DENIED,
    );
  });
});

describe("messagerie", () => {
  it("un acheteur ouvre une conversation avec le vrai vendeur d'une annonce active", async () => {
    const seller = await db.createUser("Vendeur");
    const buyer = await db.createUser("Acheteur");
    const listing = await db.createListing(seller);

    await db.asUser(buyer);
    const { rows } = await db.query<{ buyer_id: string }>(
      "insert into public.conversations (listing_id, seller_id) values ($1, $2) returning buyer_id",
      [listing, seller],
    );
    expect(rows[0]!.buyer_id).toBe(buyer);
  });

  it("refuse une conversation avec un faux vendeur ou sur une annonce non active", async () => {
    const seller = await db.createUser("Vendeur");
    const accomplice = await db.createUser("Complice");
    const buyer = await db.createUser("Acheteur");
    const active = await db.createListing(seller);
    const draft = await db.createListing(seller, { status: "draft" });

    await db.asUser(buyer);
    const insert = "insert into public.conversations (listing_id, seller_id) values ($1, $2)";
    await db.expectError(insert, [active, accomplice], PERMISSION_DENIED);
    await db.expectError(insert, [draft, seller], PERMISSION_DENIED);
  });

  it("un vendeur ne peut pas ouvrir une conversation avec lui-même", async () => {
    const seller = await db.createUser("Vendeur");
    const listing = await db.createListing(seller);
    await db.asUser(seller);
    await db.expectError(
      "insert into public.conversations (listing_id, seller_id) values ($1, $2)",
      [listing, seller],
      CHECK_VIOLATION,
    );
  });

  it("un tiers ne lit ni la conversation ni ses messages, et ne peut pas y écrire", async () => {
    const seller = await db.createUser("Vendeur");
    const buyer = await db.createUser("Acheteur");
    const listing = await db.createListing(seller);
    const conversation = await db.createConversation(listing, buyer, seller);
    await db.createMessage(conversation, buyer, "Toujours disponible ?");

    await db.asUser(await db.createUser("Curieux"));
    expect((await db.query("select * from public.conversations")).rows).toEqual([]);
    expect((await db.query("select * from public.messages")).rows).toEqual([]);
    await db.expectError(
      "insert into public.messages (conversation_id, body) values ($1, 'Spam')",
      [conversation],
      PERMISSION_DENIED,
    );
  });

  it("les participants échangent et la conversation remonte en tête", async () => {
    const seller = await db.createUser("Vendeur");
    const buyer = await db.createUser("Acheteur");
    const listing = await db.createListing(seller);
    const conversation = await db.createConversation(listing, buyer, seller);
    await db.asSuperuser();
    await db.query("update public.conversations set last_message_at = '2020-01-01' where id = $1", [conversation]);

    await db.asUser(seller);
    await db.query("insert into public.messages (conversation_id, body) values ($1, 'Oui, disponible')", [conversation]);

    const { rows } = await db.query<{ last_message_at: Date }>(
      "select last_message_at from public.conversations where id = $1",
      [conversation],
    );
    expect(rows[0]!.last_message_at.getFullYear()).toBeGreaterThan(2020);
  });

  it("impossible d'envoyer un message au nom de l'autre participant", async () => {
    const seller = await db.createUser("Vendeur");
    const buyer = await db.createUser("Acheteur");
    const conversation = await db.createConversation(await db.createListing(seller), buyer, seller);
    await db.asUser(buyer);
    await db.expectError(
      "insert into public.messages (conversation_id, sender_id, body) values ($1, $2, 'Faux')",
      [conversation, seller],
      PERMISSION_DENIED,
    );
  });

  it("seul le destinataire marque un message comme lu, et personne ne modifie son contenu", async () => {
    const seller = await db.createUser("Vendeur");
    const buyer = await db.createUser("Acheteur");
    const conversation = await db.createConversation(await db.createListing(seller), buyer, seller);
    const message = await db.createMessage(conversation, buyer);

    await db.asUser(buyer);
    const bySender = await db.query("update public.messages set read_at = now() where id = $1", [message]);
    expect(bySender.rowCount).toBe(0);

    await db.asUser(seller);
    const byRecipient = await db.query("update public.messages set read_at = now() where id = $1", [message]);
    expect(byRecipient.rowCount).toBe(1);
    await db.expectError("update public.messages set body = 'modifié' where id = $1", [message], PERMISSION_DENIED);
  });
});

describe("avis", () => {
  it("exigent un échange réel avec le vendeur, une seule fois par annonce", async () => {
    const seller = await db.createUser("Vendeur");
    const buyer = await db.createUser("Acheteur");
    const listing = await db.createListing(seller);
    const insert =
      "insert into public.reviews (seller_id, listing_id, rating, comment) values ($1, $2, 5, 'Parfait')";

    // Sans conversation : refusé.
    await db.asUser(buyer);
    await db.expectError(insert, [seller, listing], PERMISSION_DENIED);

    // Conversation où le vendeur n'a jamais répondu : toujours refusé.
    const conversation = await db.createConversation(listing, buyer, seller);
    await db.createMessage(conversation, buyer);
    await db.asUser(buyer);
    await db.expectError(insert, [seller, listing], PERMISSION_DENIED);

    // Le vendeur a répondu : accepté, mais une seule fois.
    await db.createMessage(conversation, seller, "Oui");
    await db.asUser(buyer);
    await db.query(insert, [seller, listing]);
    await db.expectError(insert, [seller, listing], UNIQUE_VIOLATION);
  });

  it("une note hors de 1 à 5 est rejetée", async () => {
    const seller = await db.createUser("Vendeur");
    const buyer = await db.createUser("Acheteur");
    const listing = await db.createListing(seller);
    const conversation = await db.createConversation(listing, buyer, seller);
    await db.createMessage(conversation, seller);
    await db.asUser(buyer);
    await db.expectError(
      "insert into public.reviews (seller_id, listing_id, rating) values ($1, $2, 6)",
      [seller, listing],
      CHECK_VIOLATION,
    );
  });
});

describe("signalements", () => {
  it("sont visibles par leur auteur et les admins uniquement ; seul un admin les traite", async () => {
    const listing = await db.createListing(await db.createUser("Vendeur"));
    const reporter = await db.createUser("Lanceur d'alerte");
    const admin = await db.createUser("Modérateur", { admin: true });

    await db.asUser(reporter);
    const { rows } = await db.query<{ id: string }>(
      "insert into public.reports (listing_id, reason) values ($1, 'scam') returning id",
      [listing],
    );
    const report = rows[0]!.id;
    const selfUpdate = await db.query("update public.reports set status = 'dismissed' where id = $1", [report]);
    expect(selfUpdate.rowCount).toBe(0);

    await db.asUser(await db.createUser("Autre"));
    expect((await db.query("select * from public.reports")).rows).toEqual([]);

    await db.asUser(admin);
    expect((await db.query("select * from public.reports")).rows).toHaveLength(1);
    const adminUpdate = await db.query("update public.reports set status = 'actioned' where id = $1", [report]);
    expect(adminUpdate.rowCount).toBe(1);
  });
});

describe("paiements", () => {
  it("ne sont jamais écrits par un client, et chacun ne lit que les siens", async () => {
    const me = await db.createUser("Client");
    const other = await db.createUser("Autre");
    await db.asServiceRole();
    await db.query(
      `insert into public.payments (user_id, provider, provider_ref, purpose, amount_mru, status)
       values ($1, 'sandbox', 'ref-1', 'boost_7d', 200, 'paid'),
              ($2, 'sandbox', 'ref-2', 'boost_7d', 200, 'paid')`,
      [me, other],
    );

    await db.asUser(me);
    const { rows } = await db.query<{ provider_ref: string }>("select provider_ref from public.payments");
    expect(rows.map((r) => r.provider_ref)).toEqual(["ref-1"]);
    await db.expectError(
      "insert into public.payments (user_id, provider, purpose, amount_mru) values ($1, 'sandbox', 'boost_7d', 1)",
      [me],
      PERMISSION_DENIED,
    );
    await db.expectError("update public.payments set status = 'paid'", [], PERMISSION_DENIED);
  });

  it("un même événement de webhook ne peut pas être enregistré deux fois", async () => {
    const me = await db.createUser("Client");
    await db.asServiceRole();
    const insert = `insert into public.payments (user_id, provider, provider_ref, purpose, amount_mru)
                    values ($1, 'bankily', 'TX-42', 'boost_30d', 500)`;
    await db.query(insert, [me]);
    await db.expectError(insert, [me], UNIQUE_VIOLATION);
  });
});
