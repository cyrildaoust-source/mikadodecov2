import type { NextConfig } from 'next';
import functionFiles from './next.function-files.json' with { type: 'json' };
import { NEXT_PAGES } from './src/site/pages';

// Migration progressive vers Next.js (décembre 2026).
// Toute URL que Next ne sert pas (aucune page de src/app, aucun fichier de public/) retombe sur
// l'application Express historique, montée dans src/pages/api/legacy.ts : mêmes routes, mêmes
// en-têtes, même CSP. Une page migrée passe avant le repli (src/site/pages.ts).
const dotted = (globs: readonly string[]): string[] => globs.map((glob) => `./${glob}`);

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // AGENTS.md est écrit à la main (règles du site) : Next ne doit pas y ajouter les siennes.
  agentRules: false,
  experimental: { agentUpgrade: false },
  outputFileTracingIncludes: {
    '/api/legacy': dotted(functionFiles.include),
    '/api/agents': dotted(functionFiles.include),
    // Pages Next.js : lib/ lit ses données (chrome, navigation, pages légales) sur le disque.
    ...Object.fromEntries(NEXT_PAGES.map((page) => [page.path, dotted(functionFiles.include)])),
  },
  outputFileTracingExcludes: {
    '/**': dotted(functionFiles.exclude),
  },
  // Assets hachés (ADR 0010) : un an, immutable. vercel.json le pose sur Vercel ; ici pour `next start`.
  async headers() {
    return [{ source: '/assets/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] }];
  },
  // Les barres finales restent à Express (404, redirections) : Next ne redirige pas lui-même.
  skipTrailingSlashRedirect: true,
  async rewrites() {
    return {
      beforeFiles: [],
      afterFiles: [],
      // Sur Vercel, le paramètre de la source est ajouté à l'URL (`?__legacyPath=…`) ;
      // src/pages/api/legacy.ts le retire avant de passer la requête à Express.
      fallback: [{ source: '/:__legacyPath*', destination: '/api/legacy' }],
    };
  },
};

export default nextConfig;
