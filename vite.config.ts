import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function normalizeBase(raw: string): string {
  let b = raw.trim();
  if (!b.startsWith('/')) b = `/${b}`;
  if (!b.endsWith('/')) b = `${b}/`;
  return b;
}

const BASE = normalizeBase(process.env.VITE_BASE || '/wort/');

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

function buildManifest(base: string): string {
  return JSON.stringify(
    {
      name: 'WORT',
      short_name: 'WORT',
      description: 'Современная немецкая лексика B1–C1',
      lang: 'ru',
      start_url: base,
      scope: base,
      display: 'standalone',
      orientation: 'portrait',
      theme_color: '#ECEEF2',
      background_color: '#ECEEF2',
      icons: [
        {
          src: `${base}icon-192.png`,
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: `${base}icon-512.png`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
      ],
    },
    null,
    2,
  );
}

function buildServiceWorker(base: string, cacheVersion: string, precacheUrls: string[]): string {
  return `/* WORT offline service worker */
const CACHE_NAME = 'wort-shell-${cacheVersion}';
const BASE_PATH = ${JSON.stringify(base)};
const PRECACHE_URLS = ${JSON.stringify(precacheUrls, null, 2)};

const EXCLUDED_HOSTS = [
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'googlevideo.com',
  'ytimg.com',
  'i.ytimg.com',
  'youglish.com',
  'www.youglish.com',
];

function isExcludedHost(hostname) {
  return EXCLUDED_HOSTS.some((h) => hostname === h || hostname.endsWith('.' + h));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('wort-shell-') && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never cache YouTube, YouGlish, or any cross-origin media/scripts
  if (url.origin !== self.location.origin || isExcludedHost(url.hostname)) {
    return;
  }

  if (!url.pathname.startsWith(BASE_PATH)) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(BASE_PATH + 'index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match(BASE_PATH + 'index.html')),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});
`;
}

function wortPwaPlugin(base: string): Plugin {
  let outDir = 'dist';

  return {
    name: 'wort-pwa-plugin',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === `${base}manifest.webmanifest`) {
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          res.end(buildManifest(base));
          return;
        }
        next();
      });
    },
    closeBundle() {
      const manifestContent = buildManifest(base);
      writeFileSync(join(outDir, 'manifest.webmanifest'), manifestContent, 'utf-8');

      const allFiles = walkFiles(outDir);
      const hash = createHash('sha256');
      const precacheSet = new Set<string>([base]);

      for (const fullPath of allFiles) {
        const rel = relative(outDir, fullPath).replace(/\\/g, '/');
        if (rel === 'sw.js' || rel.endsWith('.woff')) continue;
        precacheSet.add(`${base}${rel}`);
        hash.update(rel);
        hash.update(readFileSync(fullPath));
      }

      const cacheVersion = hash.digest('hex').slice(0, 10);
      const swContent = buildServiceWorker(base, cacheVersion, [...precacheSet].sort());
      writeFileSync(join(outDir, 'sw.js'), swContent, 'utf-8');
    },
  };
}

export default defineConfig({
  base: BASE,
  plugins: [react(), wortPwaPlugin(BASE)],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
  },
});
