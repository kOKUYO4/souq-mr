/** Dictionnaire de référence : sa forme définit le type `Dictionary`. */
const fr = {
  meta: {
    siteName: "NUQTA.MR",
    defaultTitle: "NUQTA.MR — Petites annonces en Mauritanie",
    description:
      "Achetez et vendez près de chez vous en Mauritanie : téléphones, voitures, immobilier, électroménager et plus encore.",
  },
  nav: {
    home: "Accueil",
    switchLanguage: "العربية",
    switchLanguageLabel: "Afficher le site en arabe",
    skipToContent: "Aller au contenu",
  },
  home: {
    title: "Achetez et vendez près de chez vous",
    subtitle: "Des milliers d'annonces à Nouakchott, Nouadhibou et partout en Mauritanie.",
    comingSoon: "La nouvelle version de NUQTA.MR arrive bientôt.",
  },
  notFound: {
    title: "Page introuvable",
    body: "Cette page n'existe pas ou a été supprimée.",
    backHome: "Retour à l'accueil",
  },
  footer: {
    rights: "Tous droits réservés.",
  },
};

export type Dictionary = typeof fr;
export default fr;
