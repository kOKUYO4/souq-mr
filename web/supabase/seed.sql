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
