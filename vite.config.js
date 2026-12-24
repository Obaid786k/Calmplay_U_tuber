import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // "prompt": never reload the page under a playing video; the user clicks Refresh.
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Calmplay',
        short_name: 'Calmplay',
        description: 'A calm place to play and queue videos.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#0B0E13',
        theme_color: '#0F131A',
        icons: [
          { src: 'icons/pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        share_target: { action: '/', method: 'GET', enctype: 'application/x-www-form-urlencoded', params: { title: 'title', text: 'text', url: 'url' } },
        // Opening the app (its icon, or Share → Calmplay) while it's already open brings that window
        // forward instead of loading it again: the video keeps playing and a shared link arrives
        // through window.launchQueue (ShareHandler). Browsers without it ignore this.
        launch_handler: { client_mode: ['focus-existing', 'auto'] },
        // Lets a normal browser tab ask "is Calmplay already installed?" (getInstalledRelatedApps),
        // so the Install button disappears once it is.
        related_applications: [{ platform: 'webapp', url: '/manifest.webmanifest' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Rare letters only (Vietnamese, Latin extended): downloaded when a title needs them, not
        // by every install and update.
        globIgnores: ['**/plus-jakarta-sans-{vietnamese,latin-ext,cyrillic-ext}-*.woff2'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        // No runtimeCaching on purpose: API responses and video content are never cached.
      },
      devOptions: { enabled: false },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        // Libraries in their own files: they change far less often than the app, so after an
        // update the browser / service worker re-downloads only the small app file.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 3 },
            { name: 'data', test: /node_modules[\\/](dexie|dexie-react-hooks|@tanstack)[\\/]/, priority: 2 },
            { name: 'ui-libs', test: /node_modules[\\/](@dnd-kit|sonner)[\\/]/, priority: 1 },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:4000' },
  },
  preview: {
    port: 4173,
    proxy: { '/api': 'http://localhost:4000' },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
  },
});
