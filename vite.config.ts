import preact from '@preact/preset-vite'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

/**
 * `--page` of the dark palette. Chrome paints the phone's bar with the three buttons in it, and the
 * manifest has one color for light and dark: a light one glares at night. The bar at the top follows
 * the theme, with the colors in index.html.
 */
const PAGE_COLOR = '#17202c'

export default defineConfig({
  base: './',
  plugins: [
    preact(),
    VitePWA({
      // A new version waits until the user says so. src/ui/updates.ts registers it.
      registerType: 'prompt',
      injectRegister: false,
      // The pattern below has them already.
      includeManifestIcons: false,
      manifest: {
        name: 'PoemTrace',
        short_name: 'PoemTrace',
        description: 'Şiirlerinin farklı hallerini ağaç yapısında tutar. İnternetsiz çalışır.',
        lang: 'tr',
        display: 'standalone',
        start_url: './',
        scope: './',
        theme_color: PAGE_COLOR,
        background_color: PAGE_COLOR,
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Every file of the app; nothing else is ever cached.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // So that the very first visit is served offline too, without a reload.
        clientsClaim: true,
      },
    }),
  ],
  test: {
    include: ['tests/unit/**/*.test.{ts,tsx}'],
  },
})
