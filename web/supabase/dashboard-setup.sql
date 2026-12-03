-- ═════════════════════════════════════════════════════════════════════════════
-- NUQTA.MR — Installation du schéma via Supabase → SQL Editor
--
-- FICHIER GÉNÉRÉ par « npm run sql:bundle » : ne pas modifier à la main.
-- Sources : supabase/reset-legacy.sql, supabase/migrations/20261130000000_init.sql, supabase/seed.sql
--
-- Mode d'emploi : tout copier, coller dans SQL Editor (New query), cliquer « Run ».
-- Tout s'exécute dans UNE transaction : à la moindre erreur, rien n'est modifié.
-- Si Supabase signale une « destructive operation », c'est attendu (suppression
-- des anciennes tables, vides) : confirmer avec « Run this query ».
-- ═════════════════════════════════════════════════════════════════════════════

begin;

-- ┌─────────────────────────────────────────────────────────────
-- │ supabase/reset-legacy.sql
-- └─────────────────────────────────────────────────────────────

-- ═════════════════════════════════════════════════════════════════════════════
-- Nettoyage de l'ANCIEN schéma NUQTA.MR (application à la racine du dépôt)
-- avant l'installation du nouveau schéma, sur le même projet Supabase.
--
-- Sécurité : le script REFUSE de s'exécuter si une ancienne table contient des
-- données (hors codes SMS temporaires). Il ne supprime donc que des tables vides.
-- Les fichiers déjà envoyés dans Storage ne sont pas touchés.
-- ═════════════════════════════════════════════════════════════════════════════

do $$
begin
  -- La table « cities » n'existe que dans le nouveau schéma : s'il est déjà là, on s'arrête.
  if to_regclass('public.cities') is not null then
    raise exception 'Le nouveau schéma est déjà installé (table « cities » présente). Rien n''a été modifié.';
  end if;
end;
$$;

do $$
declare
  legacy_table text;
  row_count    bigint;
  non_empty    text := '';
begin
  foreach legacy_table in array array[
    'profiles', 'listings', 'conversations', 'messages', 'favorites', 'offers',
    'reviews', 'price_alerts', 'orders', 'delivery_locations', 'notifications'
  ] loop
    if to_regclass('public.' || legacy_table) is not null then
      execute format('select count(*) from public.%I', legacy_table) into row_count;
      if row_count > 0 then
        non_empty := non_empty || format(' %s (%s lignes)', legacy_table, row_count);
      end if;
    end if;
  end loop;

  if non_empty <> '' then
    raise exception 'Arrêt : des anciennes tables contiennent des données :%. Rien n''a été modifié.', non_empty;
  end if;
end;
$$;

-- Ancien déclencheur d'inscription (il écrirait dans l'ancienne table profiles).
drop trigger if exists trg_on_auth_user_created on auth.users;
drop trigger if exists on_auth_user_created on auth.users;

-- Anciennes règles Storage : « Service role upload / delete » n'avaient AUCUNE restriction
-- de rôle (n'importe qui pouvait envoyer ou supprimer des fichiers avec la clé publique).
drop policy if exists "Public read listings images" on storage.objects;
drop policy if exists "Service role upload" on storage.objects;
drop policy if exists "Service role delete" on storage.objects;

-- Anciennes tables (vides, vérifié ci-dessus). CASCADE retire aussi leurs politiques,
-- déclencheurs et leur présence dans la publication temps réel.
drop table if exists
  public.price_alerts, public.reviews, public.offers, public.messages,
  public.favorites, public.conversations, public.delivery_locations,
  public.orders, public.notifications, public.listings, public.otp_codes,
  public.profiles
  cascade;

-- Anciennes fonctions.
drop function if exists public.handle_new_user() cascade;
drop function if exists public.increment_listing_views(uuid) cascade;
drop function if exists public.set_updated_at() cascade;
drop function if exists public.otp_issue(text, text, integer, integer, integer) cascade;
drop function if exists public.otp_consume(text, text, integer) cascade;

-- ┌─────────────────────────────────────────────────────────────
-- │ supabase/migrations/20261130000000_init.sql
-- └─────────────────────────────────────────────────────────────

-- ═════════════════════════════════════════════════════════════════════════════
-- NUQTA.MR — Schéma initial du MVP (petites annonces)
--
-- Principes :
--   • RLS activée sur TOUTES les tables ; aucune table n'est accessible sans politique.
--   • Privilèges explicites : on révoque tout, puis on accorde table par table et,
--     pour les mises à jour, colonne par colonne (un utilisateur ne peut jamais
--     modifier son rôle, son badge, ni la mise en avant payante d'une annonce).
--   • service_role (webhooks, admin serveur) contourne la RLS : il n'est jamais
--     exposé au navigateur.
--   • Fonctions SECURITY DEFINER avec search_path vide et noms qualifiés.
-- ═════════════════════════════════════════════════════════════════════════════

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;

-- Si une extension existait déjà ailleurs (ex. installée dans « public » par un ancien script),
-- « if not exists » n'a rien fait : on la déplace là où ce schéma l'attend.
do $$
declare
  ext text;
begin
  foreach ext in array array['pg_trgm', 'unaccent'] loop
    if (select n.nspname from pg_extension e join pg_namespace n on n.oid = e.extnamespace
        where e.extname = ext) <> 'extensions' then
      execute format('alter extension %I set schema extensions', ext);
    end if;
  end loop;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Fonctions utilitaires
-- ─────────────────────────────────────────────────────────────────────────────

-- Normalisation pour la recherche, en français comme en arabe :
--   • minuscules et suppression des accents latins (é → e) ;
--   • arabe : suppression des voyelles courtes (tashkil) et du tatweel,
--     unification des alifs (أ إ آ ٱ → ا), ى → ي, ة → ه, ؤ → و, ئ → ي.
-- Ainsi « أحمد » et « احمد », ou « Kaédi » et « kaedi », se trouvent mutuellement.
create or replace function public.normalize_search(input text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select translate(
    regexp_replace(
      lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(input, ''))),
      '[ً-ٰٟـ]', '', 'g'
    ),
    'أإآٱىةؤئ',
    'اااايهوي'
  );
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Référentiels : villes et catégories (lecture publique, écriture admin)
-- ─────────────────────────────────────────────────────────────────────────────

create table public.cities (
  slug      text primary key check (slug ~ '^[a-z0-9-]{2,40}$'),
  name_fr   text not null check (char_length(name_fr) between 2 and 60),
  name_ar   text not null check (char_length(name_ar) between 2 and 60),
  position  smallint not null default 0
);

create table public.categories (
  id         bigint generated always as identity primary key,
  slug       text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  parent_id  bigint references public.categories (id) on delete restrict,
  name_fr    text not null check (char_length(name_fr) between 2 and 60),
  name_ar    text not null check (char_length(name_ar) between 2 and 60),
  position   smallint not null default 0,
  is_active  boolean not null default true,
  check (parent_id is null or parent_id <> id)
);
create index categories_parent_idx on public.categories (parent_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- Profils (1–1 avec auth.users). Le numéro de téléphone reste dans auth.users :
-- il n'est JAMAIS dupliqué ici, donc jamais exposé publiquement.
-- ─────────────────────────────────────────────────────────────────────────────

create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text not null check (char_length(btrim(display_name)) between 2 and 60),
  city_slug     text references public.cities (slug) on update cascade on delete set null,
  avatar_path   text check (avatar_path is null or char_length(avatar_path) <= 300),
  badge         text not null default 'none' check (badge in ('none', 'verified', 'pro')),
  role          text not null default 'user' check (role in ('user', 'admin')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- Création automatique du profil à l'inscription (Supabase Auth).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_name text := btrim(coalesce(new.raw_user_meta_data ->> 'display_name', ''));
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    case when char_length(requested_name) between 2 and 60 then requested_name else 'Utilisateur' end
  );
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Comptes déjà présents avant cette migration : on leur crée un profil.
insert into public.profiles (id, display_name)
select u.id, 'Utilisateur' from auth.users u
on conflict (id) do nothing;

-- Vrai si l'utilisateur courant est administrateur. SECURITY DEFINER pour lire
-- profiles sans dépendre de ses politiques (évite toute récursion RLS).
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
  );
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Annonces
-- ─────────────────────────────────────────────────────────────────────────────

create table public.listings (
  id             uuid primary key default gen_random_uuid(),
  seller_id      uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  category_id    bigint not null references public.categories (id) on delete restrict,
  city_slug      text not null references public.cities (slug) on update cascade on delete restrict,
  title          text not null check (char_length(btrim(title)) between 5 and 100),
  description    text not null default '' check (char_length(description) <= 5000),
  price_mru      integer not null check (price_mru between 0 and 1000000000),
  negotiable     boolean not null default false,
  condition      text not null check (condition in ('new', 'like_new', 'used')),
  -- 'removed' : retirée par la modération ; seul un admin peut poser ou lever ce statut.
  status         text not null default 'active'
                 check (status in ('draft', 'active', 'paused', 'sold', 'removed')),
  -- Mise en avant payante : écrite uniquement par le webhook de paiement (service_role).
  boosted_until  timestamptz,
  search_tsv     tsvector not null default ''::tsvector,
  published_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- Fil principal : annonces actives d'une catégorie, les plus récentes d'abord.
create index listings_feed_idx on public.listings (category_id, published_at desc)
  where status = 'active';
create index listings_city_feed_idx on public.listings (city_slug, published_at desc)
  where status = 'active';
create index listings_recent_idx on public.listings (published_at desc)
  where status = 'active';
create index listings_boosted_idx on public.listings (boosted_until desc)
  where status = 'active' and boosted_until is not null;
create index listings_price_idx on public.listings (price_mru) where status = 'active';
create index listings_seller_idx on public.listings (seller_id, created_at desc);
create index listings_search_idx on public.listings using gin (search_tsv);
create index listings_title_trgm_idx on public.listings
  using gin (public.normalize_search(title) extensions.gin_trgm_ops);

create or replace function public.listings_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.title := btrim(new.title);
  -- Le titre pèse plus lourd que la description dans le classement.
  new.search_tsv :=
    setweight(to_tsvector('simple'::regconfig, public.normalize_search(new.title)), 'A') ||
    setweight(to_tsvector('simple'::regconfig, public.normalize_search(new.description)), 'B');
  if new.status = 'active' and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end;
$$;

create trigger listings_before_write before insert or update on public.listings
  for each row execute function public.listings_before_write();

create table public.listing_images (
  id          uuid primary key default gen_random_uuid(),
  listing_id  uuid not null references public.listings (id) on delete cascade,
  -- Chemin dans le bucket Storage, préfixé par l'id du vendeur (vérifié par les politiques Storage).
  path        text not null check (char_length(path) between 1 and 300),
  position    smallint not null check (position between 0 and 9), -- 10 photos maximum
  created_at  timestamptz not null default now(),
  unique (listing_id, position)
);

-- ─────────────────────────────────────────────────────────────────────────────
-- Favoris
-- ─────────────────────────────────────────────────────────────────────────────

create table public.favorites (
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  listing_id  uuid not null references public.listings (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, listing_id)
);
create index favorites_listing_idx on public.favorites (listing_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- Messagerie : une conversation par (annonce, acheteur)
-- ─────────────────────────────────────────────────────────────────────────────

create table public.conversations (
  id               uuid primary key default gen_random_uuid(),
  listing_id       uuid references public.listings (id) on delete set null,
  buyer_id         uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  seller_id        uuid not null references public.profiles (id) on delete cascade,
  last_message_at  timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  check (buyer_id <> seller_id),
  unique (listing_id, buyer_id)
);
create index conversations_buyer_idx on public.conversations (buyer_id, last_message_at desc);
create index conversations_seller_idx on public.conversations (seller_id, last_message_at desc);

create table public.messages (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  sender_id        uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body             text not null check (char_length(btrim(body)) between 1 and 2000),
  read_at          timestamptz,
  created_at       timestamptz not null default now()
);
create index messages_conversation_idx on public.messages (conversation_id, created_at);

create or replace function public.is_conversation_participant(conversation uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.conversations c
    where c.id = conversation and auth.uid() in (c.buyer_id, c.seller_id)
  );
$$;

-- Tient last_message_at à jour (les utilisateurs n'ont aucun droit UPDATE sur conversations).
create or replace function public.touch_conversation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.conversations
     set last_message_at = new.created_at
   where id = new.conversation_id;
  return new;
end;
$$;

create trigger messages_touch_conversation after insert on public.messages
  for each row execute function public.touch_conversation();

-- ─────────────────────────────────────────────────────────────────────────────
-- Avis, signalements, paiements
-- ─────────────────────────────────────────────────────────────────────────────

create table public.reviews (
  id           uuid primary key default gen_random_uuid(),
  reviewer_id  uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  seller_id    uuid not null references public.profiles (id) on delete cascade,
  listing_id   uuid references public.listings (id) on delete set null,
  rating       smallint not null check (rating between 1 and 5),
  comment      text not null default '' check (char_length(comment) <= 1000),
  created_at   timestamptz not null default now(),
  check (reviewer_id <> seller_id),
  unique (reviewer_id, listing_id)
);
create index reviews_seller_idx on public.reviews (seller_id, created_at desc);

create table public.reports (
  id           uuid primary key default gen_random_uuid(),
  reporter_id  uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  listing_id   uuid not null references public.listings (id) on delete cascade,
  reason       text not null
               check (reason in ('scam', 'prohibited', 'duplicate', 'wrong_category', 'offensive', 'other')),
  details      text not null default '' check (char_length(details) <= 1000),
  status       text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  created_at   timestamptz not null default now(),
  unique (reporter_id, listing_id) -- un seul signalement par personne et par annonce
);
create index reports_open_idx on public.reports (created_at) where status = 'open';

-- Écrits uniquement par le serveur (service_role) : création à l'initiation du paiement,
-- mise à jour par le webhook signé de l'opérateur. (provider, provider_ref) unique
-- rend le webhook idempotent : un même événement reçu deux fois n'est traité qu'une fois.
create table public.payments (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete restrict,
  listing_id    uuid references public.listings (id) on delete set null,
  provider      text not null check (provider in ('bankily', 'masrivi', 'sedad', 'sandbox')),
  provider_ref  text check (provider_ref is null or char_length(provider_ref) <= 200),
  purpose       text not null check (purpose in ('boost_7d', 'boost_30d')),
  amount_mru    integer not null check (amount_mru > 0),
  status        text not null default 'pending'
                check (status in ('pending', 'paid', 'failed', 'expired', 'refunded')),
  paid_at       timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (provider, provider_ref)
);
create index payments_user_idx on public.payments (user_id, created_at desc);
create trigger payments_updated_at before update on public.payments
  for each row execute function public.set_updated_at();

-- ═════════════════════════════════════════════════════════════════════════════
-- Privilèges : tout révoquer, puis accorder au plus juste
-- ═════════════════════════════════════════════════════════════════════════════

revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

grant usage on schema public to anon, authenticated;

-- Fonctions appelées dans les politiques ou utilisables en recherche.
grant execute on function public.normalize_search(text) to anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.is_conversation_participant(uuid) to authenticated;

-- Lecture publique (les politiques filtrent ensuite les lignes).
grant select on public.cities, public.categories, public.profiles,
  public.listings, public.listing_images, public.reviews to anon, authenticated;

-- Profils : seules ces colonnes sont modifiables par leur propriétaire.
grant update (display_name, city_slug, avatar_path) on public.profiles to authenticated;

-- Annonces : boosted_until, seller_id, search_tsv et published_at ne sont jamais modifiables par un client.
grant insert (category_id, city_slug, title, description, price_mru, negotiable, condition, status)
  on public.listings to authenticated;
grant update (category_id, city_slug, title, description, price_mru, negotiable, condition, status)
  on public.listings to authenticated;
grant delete on public.listings to authenticated;

grant insert (listing_id, path, position), delete on public.listing_images to authenticated;

grant select, insert (listing_id), delete on public.favorites to authenticated;

grant select, insert (listing_id, seller_id) on public.conversations to authenticated;

grant select, insert (conversation_id, body) on public.messages to authenticated;
grant update (read_at) on public.messages to authenticated;

grant insert (seller_id, listing_id, rating, comment), delete on public.reviews to authenticated;

grant select, insert (listing_id, reason, details) on public.reports to authenticated;
grant update (status) on public.reports to authenticated; -- restreint aux admins par la RLS

grant select on public.payments to authenticated;

-- Écritures admin sur les référentiels (restreintes aux admins par la RLS).
grant insert, update, delete on public.cities, public.categories to authenticated;
grant update (badge, role) on public.profiles to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- Row Level Security
-- ═════════════════════════════════════════════════════════════════════════════

alter table public.cities          enable row level security;
alter table public.categories      enable row level security;
alter table public.profiles        enable row level security;
alter table public.listings        enable row level security;
alter table public.listing_images  enable row level security;
alter table public.favorites       enable row level security;
alter table public.conversations   enable row level security;
alter table public.messages        enable row level security;
alter table public.reviews         enable row level security;
alter table public.reports         enable row level security;
alter table public.payments        enable row level security;

-- Référentiels ---------------------------------------------------------------
create policy cities_read on public.cities for select to anon, authenticated using (true);
create policy cities_admin_write on public.cities for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy categories_read on public.categories for select to anon, authenticated
  using (is_active or (select public.is_admin()));
create policy categories_admin_write on public.categories for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- Profils --------------------------------------------------------------------
create policy profiles_read on public.profiles for select to anon, authenticated using (true);

-- Les privilèges par colonne limitent un utilisateur à display_name, city_slug et avatar_path ;
-- badge et role (accordés plus haut pour l'admin) sont verrouillés par le trigger ci-dessous.
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()))
  with check (id = (select auth.uid()) or (select public.is_admin()));

create or replace function public.guard_profile_privileges()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.role is distinct from old.role or new.badge is distinct from old.badge)
     and current_user = 'authenticated'
     and not public.is_admin() then
    raise exception 'Seul un administrateur peut modifier le rôle ou le badge'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger profiles_guard_privileges before update on public.profiles
  for each row execute function public.guard_profile_privileges();

-- Annonces -------------------------------------------------------------------
create policy listings_read on public.listings for select to anon, authenticated
  using (
    status = 'active'
    or seller_id = (select auth.uid())
    or (select public.is_admin())
  );

create policy listings_insert_own on public.listings for insert to authenticated
  with check (seller_id = (select auth.uid()) and status in ('draft', 'active'));

-- Le vendeur gère son annonce, sauf si la modération l'a retirée ; il ne peut pas la retirer lui-même.
create policy listings_update_own on public.listings for update to authenticated
  using (seller_id = (select auth.uid()) and status <> 'removed')
  with check (seller_id = (select auth.uid()) and status <> 'removed');

create policy listings_update_admin on public.listings for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy listings_delete_own on public.listings for delete to authenticated
  using (seller_id = (select auth.uid()) or (select public.is_admin()));

-- Photos : visibles si l'annonce l'est ; gérées par le vendeur de l'annonce.
create policy listing_images_read on public.listing_images for select to anon, authenticated
  using (exists (select 1 from public.listings l where l.id = listing_id));

create policy listing_images_insert_own on public.listing_images for insert to authenticated
  with check (exists (
    select 1 from public.listings l
    where l.id = listing_id and l.seller_id = (select auth.uid()) and l.status <> 'removed'
  ));

create policy listing_images_delete_own on public.listing_images for delete to authenticated
  using (exists (
    select 1 from public.listings l
    where l.id = listing_id and (l.seller_id = (select auth.uid()) or (select public.is_admin()))
  ));

-- Favoris --------------------------------------------------------------------
create policy favorites_own on public.favorites for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Conversations --------------------------------------------------------------
create policy conversations_read on public.conversations for select to authenticated
  using ((select auth.uid()) in (buyer_id, seller_id));

-- L'acheteur ouvre une conversation sur une annonce active, avec son vrai vendeur.
create policy conversations_insert on public.conversations for insert to authenticated
  with check (
    buyer_id = (select auth.uid())
    and exists (
      select 1 from public.listings l
      where l.id = listing_id and l.seller_id = conversations.seller_id and l.status = 'active'
    )
  );

-- Messages -------------------------------------------------------------------
create policy messages_read on public.messages for select to authenticated
  using (public.is_conversation_participant(conversation_id));

create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and public.is_conversation_participant(conversation_id));

-- Seul le destinataire marque un message comme lu (privilège limité à read_at).
create policy messages_mark_read on public.messages for update to authenticated
  using (sender_id <> (select auth.uid()) and public.is_conversation_participant(conversation_id))
  with check (sender_id <> (select auth.uid()) and public.is_conversation_participant(conversation_id));

-- Avis -----------------------------------------------------------------------
create policy reviews_read on public.reviews for select to anon, authenticated using (true);

-- On ne peut noter un vendeur qu'après avoir échangé avec lui au sujet de cette annonce
-- (conversation où l'auteur est l'acheteur et où le vendeur a répondu au moins une fois).
create policy reviews_insert on public.reviews for insert to authenticated
  with check (
    reviewer_id = (select auth.uid())
    and exists (
      select 1
      from public.conversations c
      join public.messages m on m.conversation_id = c.id and m.sender_id = c.seller_id
      where c.listing_id = reviews.listing_id
        and c.buyer_id = (select auth.uid())
        and c.seller_id = reviews.seller_id
    )
  );

create policy reviews_delete_own on public.reviews for delete to authenticated
  using (reviewer_id = (select auth.uid()) or (select public.is_admin()));

-- Signalements ---------------------------------------------------------------
create policy reports_insert on public.reports for insert to authenticated
  with check (reporter_id = (select auth.uid()));

create policy reports_read on public.reports for select to authenticated
  using (reporter_id = (select auth.uid()) or (select public.is_admin()));

create policy reports_admin_update on public.reports for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- Paiements : lecture de ses propres paiements uniquement ; aucune écriture client.
create policy payments_read_own on public.payments for select to authenticated
  using (user_id = (select auth.uid()));

-- ═════════════════════════════════════════════════════════════════════════════
-- Temps réel : diffusion des nouveaux messages (la RLS s'applique aux abonnés).
-- ═════════════════════════════════════════════════════════════════════════════
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages;
  end if;
end;
$$;

-- ┌─────────────────────────────────────────────────────────────
-- │ supabase/seed.sql
-- └─────────────────────────────────────────────────────────────

-- Données de référence (exécuté par `supabase db reset` et par les tests).

insert into public.cities (slug, name_fr, name_ar, position) values
  ('nouakchott', 'Nouakchott', 'نواكشوط', 1),
  ('nouadhibou', 'Nouadhibou', 'نواذيبو', 2),
  ('rosso', 'Rosso', 'روصو', 3),
  ('kaedi', 'Kaédi', 'كيهيدي', 4),
  ('kiffa', 'Kiffa', 'كيفه', 5),
  ('zouerate', 'Zouérate', 'ازويرات', 6),
  ('atar', 'Atar', 'أطار', 7),
  ('nema', 'Néma', 'النعمة', 8),
  ('aioun', 'Aïoun', 'لعيون', 9),
  ('selibaby', 'Sélibaby', 'سيلبابي', 10),
  ('aleg', 'Aleg', 'ألاك', 11),
  ('tidjikja', 'Tidjikja', 'تجكجة', 12),
  ('akjoujt', 'Akjoujt', 'أكجوجت', 13)
on conflict (slug) do nothing;

insert into public.categories (slug, name_fr, name_ar, position) values
  ('vehicules', 'Véhicules', 'سيارات ومركبات', 1),
  ('immobilier', 'Immobilier', 'عقارات', 2),
  ('telephones', 'Téléphones', 'هواتف', 3),
  ('informatique-electronique', 'Informatique & électronique', 'إلكترونيات وحواسيب', 4),
  ('maison-electromenager', 'Maison & électroménager', 'المنزل والأجهزة المنزلية', 5),
  ('mode-beaute', 'Mode & beauté', 'الموضة والجمال', 6),
  ('betail-animaux', 'Bétail & animaux', 'المواشي والحيوانات', 7),
  ('emploi-services', 'Emploi & services', 'وظائف وخدمات', 8),
  ('autres', 'Autres', 'أخرى', 9)
on conflict (slug) do nothing;

commit;

-- Résumé de contrôle : chaque ligne doit afficher rls_active = true.
select c.relname as table_name,
       c.relrowsecurity as rls_active,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as politiques
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relname;
