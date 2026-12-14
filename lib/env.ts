// Charge .env avant tout autre module : importé en premier par app.ts, les modules suivants lisent
// process.env à leur chargement. dotenv ≥ 17 écrit sinon une ligne « injecting env » à chaque
// démarrage (bruit dans les logs Vercel).
import dotenv from 'dotenv';

dotenv.config({ quiet: true });
