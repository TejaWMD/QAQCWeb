import path from 'path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// https://vite.dev/config/
export default defineConfig({
  base: process.env.VITE_BASE_PATH || (process.env.NODE_ENV === 'production' ? '/QAQCWeb/' : '/'),
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['wmd-logo.jpg', 'favicon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png'],
      injectManifest: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globIgnores: [
          '**/vendor-xlsx*',
          '**/vendor-jspdf*',
          '**/vendor-html2canvas*',
          '**/vendor-qr*',
          '**/vendor-dnd*',
        ],
      },
      manifest: {
        short_name: 'QCWeb',
        name: 'WMG Factory QC Web',
        description: 'WMG Factory QA/QC, Production, Inventory & WMS Web App',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait-primary',
        theme_color: '#51426e',
        background_color: '#fdf7ef',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
    }),
  ],
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-router-dom',
      '@supabase/supabase-js',
      '@tanstack/react-query',
      'lucide-react',
      'recharts',
      'date-fns',
      'sonner',
    ],
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normId = id.replace(/\\/g, '/');
          if (!normId.includes('node_modules')) return undefined;
          if (normId.includes('/xlsx/')) return 'vendor-xlsx';
          if (normId.includes('/jspdf/')) return 'vendor-jspdf';
          if (normId.includes('/html2canvas/')) return 'vendor-html2canvas';
          if (normId.includes('/html5-qrcode/')) return 'vendor-qr';
          if (normId.includes('/recharts/') || normId.includes('/d3-')) return 'vendor-charts';
          if (normId.includes('/@supabase/')) return 'vendor-supabase';
          if (normId.includes('/@radix-ui/')) return 'vendor-radix';
          if (normId.includes('/@tanstack/')) return 'vendor-query';
          if (normId.includes('/@hello-pangea/dnd/')) return 'vendor-dnd';
          if (normId.includes('/date-fns/')) return 'vendor-date';
          if (normId.includes('/lucide-react/')) return 'vendor-icons';
          if (normId.includes('/react-router') || normId.includes('/react-dom/') || normId.includes('/react/') || normId.includes('/scheduler/')) return 'vendor-react';
          return undefined;
        },
      },
    },
  },
});
