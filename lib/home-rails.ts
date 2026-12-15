// Rangées de l'accueil. « Nouveautés » vient de la collection Shopify « nouveautes »
// (tag nouveaute, du plus récent au plus ancien) et alterne les marques, en commençant
// par la marque arrivée le plus récemment : un import massif d'une seule marque ne
// remplit pas la rangée. « Nos recommandations » : sélection choisie (data/recommandations-accueil.json), qui
// tourne chaque jour ; jamais les meilleures ventes (de petits objets vendus en volume, Cyril, 22 octobre 2026).
export type RailProduct = {
  readonly id?: string;
  readonly handle?: string;
  readonly brand?: string;
  readonly image?: unknown;
  readonly purchaseDisabled?: boolean;
};

const showable = (p: RailProduct | null | undefined): p is RailProduct => Boolean(p && p.image && p.purchaseDisabled !== true);

export function pickNewArrivals<P extends RailProduct>(items: readonly P[], count = 4): P[] {
  const byBrand = new Map<string, P[]>();
  for (const p of items.filter(showable)) {
    const brand = p.brand || '';
    const queue = byBrand.get(brand);
    if (queue) queue.push(p); else byBrand.set(brand, [p]);
  }
  const queues = [...byBrand.values()];
  const picked: P[] = [];
  while (picked.length < count && queues.some((q) => q.length)) {
    for (const q of queues) {
      if (picked.length >= count) break;
      const next = q.shift();
      if (next) picked.push(next);
    }
  }
  return picked;
}

export function pickSelection<P extends RailProduct>(items: readonly P[], exclude: readonly RailProduct[] = [], count = 4): P[] {
  const seen = new Set(exclude.map((p) => p.id || p.handle));
  return items.filter((p) => showable(p) && !seen.has(p.id || p.handle)).slice(0, count);
}

// Ordre du jour de la sélection : décalage de 2 par jour (la liste alterne mobilier et objets).
export function rotateSelection<T>(handles: readonly T[], day = Math.floor(Date.now() / 86_400_000)): T[] {
  if (!handles.length) return [];
  const start = (day * 2) % handles.length;
  return [...handles.slice(start), ...handles.slice(0, start)];
}
