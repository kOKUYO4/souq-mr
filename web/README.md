# NUQTA.MR — application web (refonte)

Nouvelle base de code de la marketplace NUQTA.MR. L'ancienne application, à la racine du dépôt,
reste en production jusqu'à la bascule.

**Stack :** Next.js 16 (App Router, Cache Components) · React 19 · TypeScript strict · Tailwind CSS 4 ·
Supabase (Postgres + RLS, Auth, Storage, Realtime) · Zod · Vitest · Playwright · Vercel.

## Démarrer

```bash
cd web
cp .env.example .env.local   # puis renseigner les valeurs Supabase
npm ci
npm run dev                  # http://localhost:3000 → redirige vers /fr ou /ar
```

Node 22 ou plus.

## Scripts

| Commande | Rôle |
|---|---|
| `npm run dev` | Serveur de développement |
| `npm run build` / `npm start` | Build et serveur de production |
| `npm run lint` | ESLint, zéro avertissement toléré |
| `npm run typecheck` | Génère les types de routes puis lance `tsc` |
| `npm test` | Tests unitaires (Vitest + jsdom) |
| `npm run test:db` | Tests RLS et recherche sur un vrai Postgres (voir plus bas) |
| `npm run test:e2e` | Tests de bout en bout sur le build de production (lancer `npm run build` avant) |
| `npm run check` | Lint + typage + tests unitaires |

## Organisation

```
src/
  app/[lang]/        pages, sous un segment de langue (fr | ar)
  app/global-not-found.tsx   vrai 404 pour les URL inconnues
  i18n/              config des langues (pure), dictionnaires typés fr/ar
  lib/env/           validation Zod des variables (public.ts / server.ts « server-only »)
  proxy.ts           redirection vers /fr ou /ar (cookie > Accept-Language > fr)
supabase/
  migrations/        schéma versionné (format Supabase CLI)
  seed.sql           villes et catégories
tests/
  unit/  db/  e2e/
```

## Langues et mise en page RTL

- Toutes les URL sont préfixées : `/fr/...`, `/ar/...`. La langue est un *root param* (`next/root-params`).
- `<html lang dir>` est posé par le layout ; l'arabe passe en `dir="rtl"`.
- **Règle CSS :** utiliser les propriétés logiques (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`,
  `text-start`) et jamais `ml-*`, `mr-*`, `left-*`, `right-*` : la mise en page s'inverse alors seule.
- Les dictionnaires sont du TypeScript : `ar.ts` doit avoir exactement les clés de `fr.ts`
  (vérifié à la compilation et par un test).

## Base de données

Le schéma (`supabase/migrations/`) applique ces principes :

- **RLS sur toutes les tables.** Un test échoue si une table en est dépourvue.
- **Privilèges par colonne** : un utilisateur ne peut jamais modifier `role`, `badge`, `seller_id`
  ni `boosted_until` (mise en avant payante).
- **Le numéro de téléphone reste dans `auth.users`**, inaccessible aux clients ; il n'est jamais
  copié dans `profiles`.
- **`payments` n'est écrit que par le serveur** (`service_role`). `(provider, provider_ref)` est unique :
  le webhook est idempotent.
- **Recherche** : `normalize_search()` unifie les variantes arabes (أ/إ/آ → ا, ة → ه, ى → ي, voyelles
  courtes) et les accents latins ; index plein texte et trigrammes.

### Tests de la base

`npm run test:db` recrée une base `nuqta_test`, applique un stub de l'environnement Supabase
(`tests/db/supabase-stub.sql` : rôles, `auth.users`, `auth.uid()`), toutes les migrations, puis le seed.
Il faut un Postgres 16 accessible :

```bash
# Par défaut : postgres://postgres:postgres@localhost:5432/postgres
docker run --rm -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16
# ou une autre instance :
TEST_DATABASE_ADMIN_URL=postgres://user:pass@host:5432/postgres npm run test:db
```

### Appliquer les migrations sur Supabase

**Sans la CLI (première installation via le tableau de bord)** : coller tout `supabase/dashboard-setup.sql`
dans Supabase → SQL Editor → *Run*. Ce fichier est **généré** (`npm run sql:bundle`, un test vérifie qu'il est
à jour). Il contient, dans une seule transaction :
1. `supabase/reset-legacy.sql` : retire l'ancien schéma (refuse de s'exécuter si une ancienne table contient des
   données, ou si le nouveau schéma est déjà installé) ;
2. toutes les migrations ;
3. `supabase/seed.sql`.

**Avec la CLI** :

```bash
npx supabase link --project-ref <ref>
# Si la première migration a été installée via le tableau de bord, la marquer comme appliquée une fois :
npx supabase migration repair --status applied 20261130000000
npx supabase db push        # applique les migrations suivantes
```

Toute nouvelle table doit, dans sa migration : activer la RLS, révoquer les droits par défaut
d'`anon` / `authenticated`, accorder des privilèges explicites, et être couverte par un test dans `tests/db/`.

## Sécurité

- Les secrets ne sont lus que dans `src/lib/env/server.ts` (import `server-only` : le build échoue
  si un composant client l'importe). Rien de secret ne doit être préfixé `NEXT_PUBLIC_`.
- En-têtes : CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`.
- **CSP sans nonce (choix assumé)** : les nonces rendraient chaque page dynamique et casseraient le
  cache des pages publiques. `script-src` garde donc `'unsafe-inline'` pour les scripts d'amorçage
  de Next.js. Piste de durcissement : `experimental.sri` quand il sera stable.
- Le proxy ne fait aucun contrôle d'accès : l'autorisation est vérifiée côté serveur et par la RLS.

## Déploiement (Vercel)

- **Root Directory** du projet Vercel : `web` (Settings → Build and Deployment). Node.js 22.x ou plus
  (24.x en place).
- Chaque push sur une branche déclenche un déploiement de preview. La branche de production Vercel est
  actuellement `claude/festive-bardeen-F7Gzq` (il n'y a pas de `main`) : la bascule se fait en y fusionnant ce code.
- Variables : celles de `.env.example`, pour *Production* **et** *Preview*. Les `NEXT_PUBLIC_*` sont
  figées au build : redéployer après chaque modification.
- Les previews ne sont pas indexées (`robots.txt` en `Disallow: /` et `noindex` hors production).
