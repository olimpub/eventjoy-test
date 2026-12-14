import { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/event/:id/afterparty/display',
    name: 'afterparty-display',
    component: () => import('src/modules/afterparty/pages/DisplayPage.vue'),
    meta: { public: true },
  },
  {
    // Nyilvános telefonos oldal: becenévvel, vendég tokennel (nincs bejelentkezés). A QR és a DJ pult gomb ide mutat.
    path: '/afterparty/phone/:id',
    name: 'afterparty-phone',
    component: () => import('src/modules/afterparty/pages/FloorPage.vue'),
    meta: { public: true },
  },
  {
    // Régi (bejelentkezéses) tánctér útvonal: kompatibilis, átirányít a nyilvános telefonos oldalra.
    path: '/event/:id/afterparty/floor',
    name: 'afterparty-floor',
    redirect: (to) => ({ name: 'afterparty-phone', params: { id: String(to.params.id) } }),
  },
  {
    path: '/event/:id/afterparty',
    name: 'afterparty-dj',
    component: () => import('src/modules/afterparty/pages/DjDeskPage.vue'),
  },
  {
    // Spotify PKCE redirect (Spotify dashboardon pontosan ez az URI: https://<host>/spotify-callback).
    // Bejelentkezést igényel: a kódcserét a JWT-vel hívott backend végzi.
    path: '/spotify-callback',
    name: 'afterparty-spotify-callback',
    component: () => import('src/modules/afterparty/pages/SpotifyCallbackPage.vue'),
  },
];

export default routes;
