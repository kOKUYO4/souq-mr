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
