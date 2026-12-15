import { article } from '../article.mjs';
const arc = [
  'Calendrier officiel de fermeture d’Arc',
  'https://resources.arc.net/hc/en-us/articles/44412972248471-Arc-Sunset-Key-Dates-and-What-to-Expect',
];
const backup = [
  'Exporter ses données depuis Arc',
  'https://resources.arc.net/hc/en-us/articles/25583851606039-How-Do-I-Export-My-Data-from-Arc',
];
const repo = 'https://github.com/JoSanson/velair';
const migration = ['Guide de migration de Velair', repo + '/blob/main/docs/MIGRATING-FROM-ARC.md'];
const bench = ['Protocole et résultats du test', repo + '/blob/main/docs/BENCHMARK.md'];
const ext = ['Compatibilité des extensions', repo + '/blob/main/docs/EXTENSIONS.md'];
export default [
  {
    slug: 'exporter-donnees-arc',
    checks: [
      'J’ai ouvert Arc Data Export.md.',
      'J’ai retrouvé un lien par Space.',
      'J’ai sauvegardé mes Easels si nécessaire.',
      'Je peux accéder à mes comptes sans Arc.',
    ],
    category: 'Migration',
    image: 'spaces',
    title: 'Comment exporter ses données Arc avant la fermeture ?',
    lead: 'Arc s’arrête le 22 décembre 2026 sur Mac et Windows. Commencez par sauvegarder vos liens, puis vérifiez ce que vous pourrez réellement retrouver dans votre prochain navigateur.',
    date: '2026-12-15',
    ...article('exporter-donnees-arc'),
    sources: [backup, arc, migration],
    next: ['importer-arc', 'alternative-arc'],
  },
  {
    slug: 'arc-vs-zen',
    checks: [
      'Mes deux comptes restent distincts après actualisation.',
      'Mon extension principale a effectué une tâche complète.',
      'J’ai retrouvé un document dans un dossier imbriqué.',
      'Je peux reprendre le travail après redémarrage.',
    ],
    category: 'Comparatifs',
    image: 'split-view',
    title: 'Arc vs Zen Browser, lequel choisir après la fermeture d’Arc ?',
    lead: 'Si vous quittez Arc, testez d’abord vos extensions et vos comptes. Zen privilégie l’écosystème Firefox. Velair conserve une base Chromium et importe la barre latérale d’Arc.',
    date: '2026-12-15',
    ...article('arc-vs-zen'),
    sources: [
      ['Projet Zen Browser', 'https://github.com/zen-browser/desktop'],
      ['Documentation Zen', 'https://docs.zen-browser.app/'],
      arc,
      ext,
    ],
    next: ['alternative-arc', 'navigateur-open-source'],
  },
  {
    slug: 'organiser-onglets-verticaux',
    checks: [
      'Mes cinq pages de demain sont faciles à retrouver.',
      'Chaque Space utilise le bon profil.',
      'Mes brouillons sont enregistrés.',
      'J’ai testé la restauration d’un onglet.',
    ],
    category: 'Pratique',
    image: 'command-bar',
    title: 'Comment organiser ses onglets verticaux dans Velair ?',
    lead: 'Réservez les favoris aux outils quotidiens, épinglez les projets en cours et laissez les recherches ponctuelles dans les onglets temporaires.',
    date: '2026-12-15',
    ...article('organiser-onglets-verticaux'),
    sources: [
      migration,
      ['Fonctions de Velair', repo],
      ['Réglages des onglets', repo + '/blob/main/packages/shared/src/i18n/fr/settings.ts'],
      ['Tests de restauration et d’archivage', repo + '/blob/bb3fd23/packages/core/src/reducer.test.ts'],
    ],
    next: ['importer-arc', 'navigateur-leger'],
  },
  {
    slug: 'alternative-arc',
    image: 'hero',
    title: 'Quelle alternative à Arc choisir ?',
    lead: 'Pour retrouver vos Spaces et vos onglets épinglés sur Mac ou Windows, essayez Velair. Si votre priorité est Firefox, examinez Zen. Dia propose aussi un import direct depuis Arc.',
    sections: [
      [
        'Choisir selon ce que vous voulez garder',
        'Commencez par votre contrainte la plus forte. Si votre travail dépend de plusieurs profils Arc, vérifiez la séparation des comptes. Si vous dépendez d’une extension, vérifiez sa compatibilité avant de tout déplacer.',
      ],
      [
        'Ce que Velair reprend',
        'Velair importe les favoris de chaque profil, les dossiers imbriqués et les couleurs des Spaces. La barre de commande, la vue partagée et les onglets verticaux restent accessibles au clavier. Les extensions se réinstallent à part. Si vous utilisez Easels, prévoyez une sauvegarde séparée. Velair ne reprend pas ces tableaux.',
      ],
      [
        'Votre premier essai',
        'Téléchargez Velair et choisissez Arc lors du premier lancement. Ouvrez le Space que vous utilisez le plus. Retrouvez un onglet épinglé, puis un lien dans l’historique. Vérifiez enfin une session privée avant de changer votre navigateur par défaut.',
      ],
    ],
    table: [
      ['Votre priorité', 'Piste à tester'],
      ['Reprendre la barre latérale Arc sur Chromium', 'Velair'],
      ['Utiliser les modules Firefox', 'Zen Browser'],
      ['Migrer vers le successeur proposé par The Browser Company', 'Dia'],
    ],
    faq: [
      'Velair est-il une version officielle d’Arc ?',
      'Non. Velair est un navigateur indépendant et open source, sans affiliation avec The Browser Company.',
    ],
    sources: [migration, backup, ['Zen Browser', 'https://zen-browser.app/']],
    next: ['arc-vs-zen', 'importer-arc'],
  },
  {
    slug: 'importer-arc',
    checks: [
      'J’ai conservé une copie de mes liens.',
      'J’ai retrouvé mes Spaces et leurs dossiers.',
      'J’ai vérifié une connexion par profil.',
      'J’ai testé mes extensions indispensables.',
    ],
    image: 'spaces',
    title: 'Importer votre barre latérale Arc dans Velair',
    lead: 'Choisissez Arc au premier lancement de Velair ou ouvrez Settings → Import & export → Arc. Velair lit une copie des fichiers locaux et laisse le profil d’origine intact.',
    sections: [
      [
        'Préparer la migration',
        'Utilisez l’ordinateur et la session où vous avez installé Arc. Gardez vos fichiers locaux et faites une sauvegarde séparée de vos liens. L’importateur a besoin des données sur cet appareil.',
      ],
      [
        'Récupérer les bons profils',
        'Sur Mac, le trousseau peut demander l’accès à Arc Safe Storage pour relire les cookies et mots de passe. Vérifiez ensuite les connexions de chaque profil. Un service peut demander une nouvelle authentification.',
      ],
      [
        'Contrôler les éléments manquants',
        'Vérifiez un favori par profil et un dossier imbriqué par Space. Réinstallez les extensions nécessaires après consultation de la liste de compatibilité. Si vous avez ajouté de nouveaux liens dans Arc, relancez l’import pour les fusionner.',
      ],
    ],
    table: [
      ['Dans Arc', 'Dans Velair'],
      ['Spaces et profils', 'Noms, couleurs et associations'],
      ['Dossiers et épingles', 'Arborescence et ordre'],
      ['Historique', 'Recherche dans la barre de commande'],
      ['Extensions', 'Réinstallation séparée'],
    ],
    faq: [
      'Puis-je importer après la fermeture d’Arc ?',
      'La disponibilité de vos données locales après la fermeture dépend de ce qui reste sur votre ordinateur. Gardez vos sauvegardes. Velair ne peut pas récupérer un compte Arc supprimé.',
    ],
    sources: [migration, ext, arc],
    next: ['exporter-donnees-arc', 'organiser-onglets-verticaux'],
  },
  {
    slug: 'navigateur-leger',
    image: 'split-view',
    title: 'Un navigateur léger sur Mac, chiffres à l’appui',
    lead: 'Avec onze onglets sur le même Mac, Velair 0.4.0 utilisait 1 967 Mo de mémoire contre 3 149 Mo pour Arc 1.168.0. Le bloqueur de contenu de Velair était désactivé.',
    sections: [
      [
        'Ce que le test mesure',
        'Les deux navigateurs ont ouvert les mêmes sites sur un MacBook Pro M5 avec 32 Go de mémoire. Le test additionne la mémoire des processus de chaque navigateur. Le lancement correspond à l’apparition de la fenêtre, indépendamment du chargement des pages.',
      ],
      [
        'Quand Arc fait mieux',
        'En arrière-plan, bloqueur désactivé, Arc utilise 14 % d’un cœur au repos contre 24 % pour Velair. Si vous laissez le navigateur derrière une application de montage toute la journée, ce résultat mérite autant d’attention que la mémoire.',
      ],
      [
        'Refaire le test sur votre Mac',
        'Ouvrez les mêmes pages, avec les mêmes extensions et les mêmes réglages de blocage. Laissez les pages se stabiliser, puis relevez les processus du navigateur dans le Moniteur d’activité. Recommencez en arrière-plan. Les résultats de ce Mac ne permettent pas de prédire ceux d’un PC Windows.',
      ],
    ],
    table: [
      ['Mesure', 'Arc', 'Velair'],
      ['Mémoire', '3 149 Mo', '1 967 Mo'],
      ['Ouverture', '2 058 ms', '271 ms'],
      ['Changement d’onglet', '12 ms', '3 ms'],
    ],
    faq: [
      'Les pages chargent-elles plus vite ?',
      'Le test ne montre pas de gain net sur le chargement des pages. Les écarts concernent surtout le démarrage, la mémoire et le passage entre onglets.',
    ],
    sources: [bench, ['Mesures brutes', repo + '/blob/main/apps/desktop/perf/compare/results.json']],
    next: ['alternative-arc', 'organiser-onglets-verticaux'],
  },
  {
    slug: 'navigateur-open-source',
    image: 'command-bar',
    title: 'Velair, un navigateur open source basé sur Chromium',
    lead: 'Velair est un navigateur gratuit pour macOS et Windows. Son interface, son importateur Arc et son code de gestion des onglets sont consultables sur GitHub.',
    sections: [
      [
        'Lire le code qui vous concerne',
        'Pour examiner une migration, commencez par le guide de transfert, puis recherchez Arc Safe Storage dans le dépôt. Vous pourrez suivre la lecture du trousseau sur Mac et comparer le chemin réel des données à la documentation.',
      ],
      [
        'Vérifier la maintenance',
        'Ouvrez les dernières versions et comparez leur date avec celle des changements du moteur Electron. Consultez aussi les résultats des tests. Une licence ouverte donne accès au code sans garantir le rythme des futures versions.',
      ],
      [
        'Choisir son écosystème',
        'Velair utilise Chromium via Electron. Vérifiez les extensions dont vous dépendez dans le tableau de compatibilité. Si vous préférez les modules Firefox, essayez aussi Zen.',
      ],
    ],
    faq: [
      'Où trouver les conditions de réutilisation ?',
      'Le code de Velair est distribué sous licence GNU GPL v3. Le fichier LICENSE du dépôt contient les conditions applicables. Consultez-le avant de redistribuer une version modifiée.',
    ],
    sources: [['Licence', repo + '/blob/main/LICENSE'], ['Versions', repo + '/releases'], ext],
    next: ['arc-vs-zen', 'navigateur-leger'],
  },
];
