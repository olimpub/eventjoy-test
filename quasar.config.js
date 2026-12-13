const { configure } = require('quasar/wrappers');

module.exports = configure(function (/* ctx */) {
  return {
    boot: [
      'axios',
      'error-log',
      'network-status',
      'google-auth',
      'facebook-auth',
      'notify'
    ],

    css: [
      'app.scss'
    ],

    extras: [
      'roboto-font',
      'material-icons',
      'material-symbols-rounded',
      'mdi-v7',
    ],

    build: {
      target: {
        browser: [ 'es2019', 'edge88', 'firefox78', 'chrome87', 'safari13.1' ],
        node: 'node16'
      },
      vueRouterMode: 'history',
    },

    devServer: {
      // Spotify Redirect URI: http://127.0.0.1:9000/spotify-callback (Dashboardon felvéve; localhost tiltott).
      host: '127.0.0.1',
      open: true,
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin-allow-popups'
      },
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:7071',
          changeOrigin: true,
          ws: true,
        },
      },
    },

    framework: {
      config: {},
      plugins: [
        'Dialog',
        'Notify',
        'Loading'
      ]
    },

    animations: [],

    ssr: {
      pwa: false,
    },

    pwa: {
      workboxMode: 'generateSW',
      injectPwaMetaTags: true,
      manifest: {
        name: 'EventJoy App',
        short_name: 'EventJoy',
        description: 'Complex event management app',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#ffffff',
        theme_color: '#027be3',
        icons: [
          {
            src: 'icons/icon-128x128.png',
            sizes: '128x128',
            type: 'image/png'
          }
        ]
      }
    },

    cordova: {},

    capacitor: {
      hideSplashscreen: true
    },

    electron: {
      inspectPort: 5858,
      bundler: 'packager',
    },

    bex: {
      contentScripts: [
        'my-content-script'
      ],
    }
  }
});
