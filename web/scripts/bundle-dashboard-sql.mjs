/**
 * Génère supabase/dashboard-setup.sql : UN fichier à coller dans
 * Supabase → SQL Editor pour installer le schéma sans la CLI Supabase.
 *
 * Contenu : nettoyage de l'ancien schéma + toutes les migrations + seed,
 * dans une transaction unique (tout ou rien), puis un résumé de contrôle.
 *
 * Usage : npm run sql:bundle   (un test vérifie que le fichier est à jour)
 */
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const BUNDLE_PATH = path.join(root, "supabase/dashboard-setup.sql");

export async function buildDashboardSql() {
  const migrationsDir = path.join(root, "supabase/migrations");
  const migrations = (await readdir(migrationsDir)).filter((f) => f.endsWith(".sql")).sort();
  const parts = [
    "supabase/reset-legacy.sql",
    ...migrations.map((f) => `supabase/migrations/${f}`),
    "supabase/seed.sql",
  ];

  const sections = [];
  for (const rel of parts) {
    const sql = (await readFile(path.join(root, rel), "utf8")).trimEnd();
    sections.push(`-- ┌─────────────────────────────────────────────────────────────\n-- │ ${rel}\n-- └─────────────────────────────────────────────────────────────\n\n${sql}\n`);
  }

  return `-- ═════════════════════════════════════════════════════════════════════════════
-- NUQTA.MR — Installation du schéma via Supabase → SQL Editor
--
-- FICHIER GÉNÉRÉ par « npm run sql:bundle » : ne pas modifier à la main.
-- Sources : ${parts.join(", ")}
--
-- Mode d'emploi : tout copier, coller dans SQL Editor (New query), cliquer « Run ».
-- Tout s'exécute dans UNE transaction : à la moindre erreur, rien n'est modifié.
-- Si Supabase signale une « destructive operation », c'est attendu (suppression
-- des anciennes tables, vides) : confirmer avec « Run this query ».
-- ═════════════════════════════════════════════════════════════════════════════

begin;

${sections.join("\n")}
commit;

-- Résumé de contrôle : chaque ligne doit afficher rls_active = true.
select c.relname as table_name,
       c.relrowsecurity as rls_active,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as politiques
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relname;
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await writeFile(BUNDLE_PATH, await buildDashboardSql());
  console.log(`Écrit : ${path.relative(process.cwd(), BUNDLE_PATH)}`);
}
