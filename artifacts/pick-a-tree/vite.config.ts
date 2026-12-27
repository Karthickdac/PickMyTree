import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

import runtimeErrorOverlay from '@replit/vite-plugin-runtime-error-modal';
import {
  appleTouchIcon, icon192, icon512, iconMaskable192, iconMaskable512,
  splash1170, splash750, splash1536,
} from './src/pwa/icons-data';

// PWA icons/splash are base64 text in src/pwa/icons-data.ts (binary files
// cannot travel through the GitHub snapshot push); emit them as real static
// PNGs at build time so /icons/*.png and /splash/*.png serve normally.
const pwaFiles: Record<string, string> = {
  'icons/icon-192.png': icon192,
  'icons/icon-512.png': icon512,
  'icons/icon-maskable-192.png': iconMaskable192,
  'icons/icon-maskable-512.png': iconMaskable512,
  'icons/apple-touch-icon-180.png': appleTouchIcon,
  'splash/splash-1170x2532.png': splash1170,
  'splash/splash-750x1334.png': splash750,
  'splash/splash-1536x2048.png': splash1536,
};
const pwaAssets = {
  name: 'pickmytree-pwa-assets',
  generateBundle(this: { emitFile: (f: { type: 'asset'; fileName: string; source: Buffer }) => void }) {
    for (const [fileName, base64] of Object.entries(pwaFiles)) {
      this.emitFile({ type: 'asset', fileName, source: Buffer.from(base64, 'base64') });
    }
  },
  configureServer(server: { middlewares: { use: (fn: (req: { url?: string }, res: { setHeader: (k: string, v: string) => void; end: (b: Buffer) => void }, next: () => void) => void) => void } }) {
    server.middlewares.use((req, res, next) => {
      const key = (req.url || '').replace(/^\//, '').split('?')[0];
      if (pwaFiles[key]) {
        res.setHeader('Content-Type', 'image/png');
        res.end(Buffer.from(pwaFiles[key], 'base64'));
        return;
      }
      next();
    });
  },
};

const rawPort = process.env.PORT;

if (!rawPort) {
  throw new Error(
    'PORT environment variable is required but was not provided.',
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH;

if (!basePath) {
  throw new Error(
    'BASE_PATH environment variable is required but was not provided.',
  );
}

export default defineConfig({
  base: basePath,
  plugins: [
    pwaAssets,
    react(),
    tailwindcss({ optimize: false }),
    runtimeErrorOverlay(),
    ...(process.env.NODE_ENV !== 'production' &&
    process.env.REPL_ID !== undefined
      ? [
          await import('@replit/vite-plugin-cartographer').then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, '..'),
            }),
          ),
          await import('@replit/vite-plugin-dev-banner').then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@assets': path.resolve(
        import.meta.dirname,
        '..',
        '..',
        'attached_assets',
      ),
    },
    dedupe: ['react', 'react-dom'],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist/public'),
    emptyOutDir: true,
  },
  server: {
    port,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: true,
    fs: {
      strict: true,
    },
  },
  preview: {
    port,
    host: '0.0.0.0',
    allowedHosts: true,
  },
});
