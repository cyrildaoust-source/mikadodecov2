// Cache mémoire du serveur — Mikado Deco
// --------------------------------------
// Remplace l'objet `_cache` global de server.js : mêmes clés, même sémantique
// (`cached` sert la valeur tant que `expiry` n'est pas passé, sinon recharge),
// mais BORNÉ : au-delà de MAX_ENTRIES entrées, la plus ancienne est évincée.
// Les clés par terme de recherche, curseur ou filtre ne font plus grossir la
// mémoire d'une instance chaude sans limite.
//
// Ce cache vit par instance serverless : il n'est pas partagé entre instances
// et repart vide à chaque cold start. La fraîcheur côté visiteur est assurée
// par le cache edge (en-têtes s-maxage), pas par celui-ci.
//
// API :
//   cached(key, fetcher, ttl)   valeur fraîche ou résultat de fetcher() (mémorisé ttl ms)
//   peek(key)                   entrée brute { data, expiry } même expirée, ou undefined
//   setEntry(key, entry)        pose une entrée { data, expiry } telle quelle
//   del(key) · delByPrefix(p)   invalidation ciblée (webhook /api/revalidate)
//   clear() · size() · stats()  outillage et tests

export const MAX_ENTRIES = 500;
const DEFAULT_TTL = 300_000;   // 5 min, comme avant

// Les valeurs gardées sont de formes diverses (menu, marques, fiches…) : chaque lecteur sait
// ce qu'il a rangé sous sa clé.
export type CacheEntry<T = any> = { data: T; expiry: number };

const store = new Map<string, CacheEntry>();       // ordre d'insertion = ordre d'éviction
const counters = { hits: 0, misses: 0, evictions: 0 };

export function peek(key: string): CacheEntry | undefined {
  return store.get(key);
}

export function setEntry<T>(key: string, entry: CacheEntry<T>): CacheEntry<T> {
  if (store.has(key)) store.delete(key);          // ré-insertion en fin → l'entrée redevient « récente »
  store.set(key, entry);
  while (store.size > MAX_ENTRIES) {
    const oldest = store.keys().next();
    if (oldest.done) break;
    store.delete(oldest.value);
    counters.evictions++;
  }
  return entry;
}

export async function cached<T>(key: string, fetcher: () => T | Promise<T>, ttl = DEFAULT_TTL): Promise<T> {
  const now = Date.now();
  const entry = store.get(key);
  if (entry && entry.expiry > now) { counters.hits++; return entry.data; }
  counters.misses++;
  const data = await fetcher();
  setEntry(key, { data, expiry: now + ttl });
  return data;
}

export function del(key: string): boolean { return store.delete(key); }

export function delByPrefix(prefix: string): number {
  let n = 0;
  for (const key of [...store.keys()]) if (key.startsWith(prefix)) { store.delete(key); n++; }
  return n;
}

export function clear(): void { store.clear(); }
export function size(): number { return store.size; }
export function stats(): { hits: number; misses: number; evictions: number; size: number; max: number } {
  return { ...counters, size: store.size, max: MAX_ENTRIES };
}
