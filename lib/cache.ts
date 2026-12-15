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
//   bucket<T>(prefix)           casier typé : cached / peek / setEntry sur prefix + suffixe
//   cached(key, fetcher, ttl)   valeur fraîche ou résultat de fetcher() (mémorisé ttl ms)
//   peek(key)                   entrée brute { data, expiry } même expirée, ou undefined
//   setEntry(key, entry)        pose une entrée { data, expiry } telle quelle
//   del(key) · delByPrefix(p)   invalidation ciblée (webhook /api/revalidate)
//   clear() · size() · stats()  outillage et tests

export const MAX_ENTRIES = 500;
const DEFAULT_TTL = 300_000;   // 5 min, comme avant

// Les valeurs gardées sont de formes diverses (menu, marques, fiches…). Chaque famille de clés
// a son casier typé (`bucket<T>(préfixe)`) : on relit ce qu'on a rangé avec son type, sans
// conversion. L'éviction, l'invalidation et les compteurs restent communs à tous les casiers.
export type CacheEntry<T = unknown> = { data: T; expiry: number };

type Holder = { get(key: string): CacheEntry | undefined; delete(key: string): boolean };
const owners = new Map<string, Holder>();          // ordre d'insertion = ordre d'éviction
const counters = { hits: 0, misses: 0, evictions: 0 };

function remember(key: string, holder: Holder): void {
  const previous = owners.get(key);
  if (previous && previous !== holder) previous.delete(key);
  owners.delete(key);                              // ré-insertion en fin → l'entrée redevient « récente »
  owners.set(key, holder);
  while (owners.size > MAX_ENTRIES) {
    const oldest = owners.entries().next();
    if (oldest.done) break;
    const [oldKey, oldHolder] = oldest.value;
    oldHolder.delete(oldKey);
    owners.delete(oldKey);
    counters.evictions++;
  }
}

export type Bucket<T> = {
  cached(suffix: string, fetcher: () => T | Promise<T>, ttl?: number): Promise<T>;
  peek(suffix: string): CacheEntry<T> | undefined;
  setEntry(suffix: string, entry: CacheEntry<T>): CacheEntry<T>;
};

// Casier des clés `prefix + suffixe`, toutes de type T.
export function bucket<T>(prefix: string): Bucket<T> {
  const entries = new Map<string, CacheEntry<T>>();
  const setEntry = (suffix: string, entry: CacheEntry<T>): CacheEntry<T> => {
    const key = prefix + suffix;
    entries.set(key, entry);
    remember(key, entries);
    return entry;
  };
  return {
    setEntry,
    peek: (suffix) => entries.get(prefix + suffix),
    async cached(suffix, fetcher, ttl = DEFAULT_TTL) {
      const now = Date.now();
      const entry = entries.get(prefix + suffix);
      if (entry && entry.expiry > now) { counters.hits++; return entry.data; }
      counters.misses++;
      const data = await fetcher();
      setEntry(suffix, { data, expiry: now + ttl });
      return data;
    },
  };
}

// Accès sans type, par clé complète : outillage et tests.
const loose = bucket<unknown>('');
export const cached = loose.cached;
export const setEntry = loose.setEntry;
export function peek(key: string): CacheEntry | undefined {
  return owners.get(key)?.get(key);
}

export function del(key: string): boolean {
  const holder = owners.get(key);
  if (!holder) return false;
  holder.delete(key);
  return owners.delete(key);
}

export function delByPrefix(prefix: string): number {
  let n = 0;
  for (const key of [...owners.keys()]) if (key.startsWith(prefix) && del(key)) n++;
  return n;
}

export function clear(): void {
  for (const [key, holder] of owners) holder.delete(key);
  owners.clear();
}
export function size(): number { return owners.size; }
export function stats(): { hits: number; misses: number; evictions: number; size: number; max: number } {
  return { ...counters, size: owners.size, max: MAX_ENTRIES };
}
