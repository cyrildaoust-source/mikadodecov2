// Shopify alt text carries the reviewed role; filenames may name a finish even
// when the asset is a dimension drawing. Never infer the role from its colour.
// The main importer exports the reserved readable prefix for every brand.
// Legacy labels remain accepted only for the reviewed AndTradition assets.
export type ShopifyImage = { readonly url: string; readonly altText?: string | null };

type ImageEdges = { readonly edges?: ReadonlyArray<{ readonly node?: Partial<ShopifyImage> | null } | null> | null };

export type MediaNode = { readonly vendor?: string | null; readonly images?: ImageEdges | null };

function hasUrl(image: Partial<ShopifyImage> | null | undefined): image is ShopifyImage {
  return typeof image?.url === 'string' && image.url !== '';
}

export function splitDimensionMedia(node: MediaNode): { photos: ShopifyImage[]; dimensions: ShopifyImage[] } {
  const images = (node.images?.edges || []).map((edge) => edge?.node).filter(hasUrl);
  const brand = String(node.vendor || '').toLowerCase().replace(/[^a-z]/g, '');
  const legacyAndTradition = ['tradition', 'andtradition'].includes(brand);
  const isDrawing = (image: ShopifyImage): boolean => (image.altText || '').startsWith('Dessin de dimensions — ') || (legacyAndTradition && /\b(?:dessin technique|sch[eé]ma (?:de )?dimensions|dimension(?:al)? drawing)\b/i.test(image.altText || ''));
  const bare = (image: ShopifyImage): string => image.url.split('?')[0] ?? image.url;
  const drawingUrls = new Set(images.filter(isDrawing).map(bare));
  const seen = new Set<string>();
  return {
    photos: images.filter((image) => !drawingUrls.has(bare(image))),
    dimensions: images.filter((image) => {
      const url = bare(image);
      if (!drawingUrls.has(url) || seen.has(url)) return false;
      seen.add(url);
      return true;
    }),
  };
}
