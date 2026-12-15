// Point d'entrée Express hors Next — Mikado Deco
// ----------------------------------------------
// `npm run start:legacy` (node server.ts) en local ; en production, Next sert le site et
// src/pages/api/legacy.ts monte la même application. Toute la composition est dans app.ts,
// le code métier dans lib/, les routes dans routes/.
import { fileURLToPath } from 'node:url';
import app from './app.ts';
import { PORT } from './lib/config.ts';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  app.listen(PORT, () => {
    console.log(`\n  Mikado Deco — serveur demarre`);
    console.log(`  http://localhost:${PORT}\n`);
  });
}

export default app;
