-- ============================================================
-- NUQTA.MR — Stockage des codes SMS (OTP) en base
-- À exécuter UNE fois dans Supabase Dashboard > SQL Editor > Run.
-- Ré-exécutable sans risque (idempotent).
--
-- Problème corrigé : les codes étaient gardés en mémoire du serveur.
-- Sur Vercel, l'envoi et la vérification peuvent tourner sur deux
-- instances différentes → « code invalide » aléatoire.
--
-- Sécurité :
--   • le code n'est jamais stocké en clair (HMAC calculé côté serveur) ;
--   • table et fonctions inaccessibles avec la clé publique (anon) :
--     seule la clé service_role, côté serveur, peut les utiliser ;
--   • limites anti-abus : 3 envois / 10 min et 5 essais par code.
--     Un code invalidé ne réinitialise PAS la fenêtre d'envoi.
-- ============================================================

create table if not exists public.otp_codes (
  phone              text primary key,
  code_hash          text,                 -- null = aucun code valide en cours
  expires_at         timestamptz not null,
  send_count         integer not null default 1,
  window_started_at  timestamptz not null default now(),
  verify_attempts    integer not null default 0
);

alter table public.otp_codes enable row level security;
-- Aucune politique : sans service_role, la table est invisible.
revoke all on public.otp_codes from anon, authenticated;

-- ── Émettre un code (contrôle de débit + enregistrement, en une opération atomique) ──
create or replace function public.otp_issue(
  p_phone           text,
  p_code_hash       text,
  p_ttl_seconds     integer default 600,
  p_max_sends       integer default 3,
  p_window_seconds  integer default 600
)
returns table (allowed boolean, wait_seconds integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_row  public.otp_codes%rowtype;
  window_open  boolean;
begin
  -- Verrouille la ligne : deux demandes simultanées pour le même numéro sont traitées l'une après l'autre.
  select * into current_row from public.otp_codes where phone = p_phone for update;
  window_open := found and current_row.window_started_at > now() - make_interval(secs => p_window_seconds);

  if window_open and current_row.send_count >= p_max_sends then
    return query select
      false,
      greatest(1, ceil(extract(epoch from (
        current_row.window_started_at + make_interval(secs => p_window_seconds) - now()
      )))::integer);
    return;
  end if;

  insert into public.otp_codes as o
    (phone, code_hash, expires_at, send_count, window_started_at, verify_attempts)
  values
    (p_phone, p_code_hash, now() + make_interval(secs => p_ttl_seconds), 1, now(), 0)
  on conflict (phone) do update set
    code_hash         = excluded.code_hash,
    expires_at        = excluded.expires_at,
    verify_attempts   = 0,
    send_count        = case when window_open then o.send_count + 1 else 1 end,
    window_started_at = case when window_open then o.window_started_at else now() end;

  -- Ménage opportuniste des numéros inactifs depuis plus d'un jour.
  delete from public.otp_codes
   where window_started_at < now() - interval '1 day' and phone <> p_phone;

  return query select true, 0;
end;
$$;

-- ── Vérifier et consommer un code ('ok' | 'invalid' | 'expired' | 'max_attempts') ──
create or replace function public.otp_consume(
  p_phone         text,
  p_code_hash     text,
  p_max_attempts  integer default 5
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_row public.otp_codes%rowtype;
begin
  select * into current_row from public.otp_codes where phone = p_phone for update;

  if not found or current_row.code_hash is null then
    return 'invalid';
  end if;

  if current_row.expires_at < now() then
    update public.otp_codes set code_hash = null where phone = p_phone;
    return 'expired';
  end if;

  if current_row.verify_attempts >= p_max_attempts then
    update public.otp_codes set code_hash = null where phone = p_phone;
    return 'max_attempts';
  end if;

  if current_row.code_hash <> p_code_hash then
    update public.otp_codes set verify_attempts = verify_attempts + 1 where phone = p_phone;
    return 'invalid';
  end if;

  -- Usage unique : le code est invalidé, la fenêtre d'envoi est conservée.
  update public.otp_codes set code_hash = null where phone = p_phone;
  return 'ok';
end;
$$;

revoke all on function public.otp_issue(text, text, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.otp_consume(text, text, integer) from public, anon, authenticated;
grant execute on function public.otp_issue(text, text, integer, integer, integer) to service_role;
grant execute on function public.otp_consume(text, text, integer) to service_role;
