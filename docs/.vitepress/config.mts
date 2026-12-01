import { defineConfig } from 'vitepress';

export default defineConfig({
  lang: 'fr-FR',
  title: 'R6.05 — Travaux dirigés',
  description: 'Développement avancé NodeJS — BUT3 informatique',
  cleanUrls: true,
  themeConfig: {
    nav: [
      { text: 'Préparation', link: '/preparation' },
      { text: 'TD', link: '/td1' },
    ],
    sidebar: [
      { text: 'Accueil', link: '/' },
      { text: 'Préparation', link: '/preparation' },
      {
        text: 'Travaux dirigés',
        items: [
          { text: 'TD1 — Fondamentaux & async', link: '/td1' },
          { text: 'TD2 — API HTTP', link: '/td2' },
          { text: 'TD3 — Persistance & tests', link: '/td3' },
          { text: 'TD4 — Événements & temps réel', link: '/td4' },
          { text: 'TD5 — Streams & workers', link: '/td5' },
          { text: 'TD6 — Sécurité & mise en prod', link: '/td6' },
        ],
      },
    ],
    outline: { level: [2, 3], label: 'Sur cette page' },
    docFooter: { prev: 'Page précédente', next: 'Page suivante' },
    darkModeSwitchLabel: 'Apparence',
    sidebarMenuLabel: 'Menu',
    returnToTopLabel: 'Haut de page',
    search: { provider: 'local' },
  },
});
