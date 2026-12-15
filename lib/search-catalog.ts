import { normalize, parseFilters, resultCard, type FilterProduct, type FilterVariant, type Sort } from './catalog-filters.ts';
import { parseSearch, fold, finishWords, cm, type Criterion, type CriterionRule } from './search-intent.ts';
import { chairQuery, readChairCatalog, VARIANT_QUERY, type CatalogPage, type FetchVariants, type MapCard } from './chair-catalog.ts';
import { parseSearchFacts, configurations, previewFacts } from './search-facts.ts';

import type { Configuration } from './search-facts.ts';

type DimensionAxis = 'width' | 'length' | 'depth' | 'height' | 'diameter';
const DIMENSION_AXES: readonly DimensionAxis[] = ['width','length','depth','height','diameter'];
type Dimensions = Partial<Record<DimensionAxis, number>> & { format?: number[]; size?: number[] };
type Range = { min: number; max: number };
// Une configuration cherchable d'une variante : cotes, capacité et sa provenance.
export type SearchConfiguration = {
  id: string; label: string; dimensions: Dimensions; capacity: Range | null;
  capacityStatus: Configuration['capacity']['status'] | 'declared';
};
type ProductSearch = { type: string; words: string[]; description: string };
type VariantSearch = { dimensions: Dimensions; capacity: Range | null; configurations: SearchConfiguration[]; finish: string; finishFallback: string };
export type SearchVariant = FilterVariant & { search: VariantSearch };
export type SearchProduct = Omit<FilterProduct, 'variants'> & { search: ProductSearch; variants: SearchVariant[] };
export type SearchInput = { q?: unknown; omit?: unknown; sort?: unknown; page?: unknown };
type Found = { p: SearchProduct; vs: SearchVariant[] };
const isText = (value: string | undefined): value is string => Boolean(value);
const isNumber = (value: unknown): value is number => Number.isFinite(value);
const LIST_SORTS: readonly Sort[] = ['asc','desc','az'];
const isListSort = (value: unknown): value is Sort => LIST_SORTS.some(sort => sort === value);
const SHAPES: Record<'round' | 'square' | 'oval' | 'rectangle', RegExp> = {round:/\b(rond|ronde|round)\b/,square:/\b(carre|carree|square)\b/,oval:/\b(ovale|oval)\b/,rectangle:/\b(rectangulaire|rectangular)\b/};

// Mêmes variantes complètes et mêmes cartes que les filtres de catégorie.
function searchQuery(fragment: string): string {
  return chairQuery(fragment).replace(/query CollectionCatalog\(\$handle: String!, \$after: String\) \{\s*collection\(handle: \$handle\) \{\s*handle title description\s*products\(first: 50, after: \$after, sortKey: BEST_SELLING\)/,
    'query SearchCatalog($q: String!, $after: String) { search(query: $q, first: 50, after: $after, types: [PRODUCT], prefix: LAST, unavailableProducts: HIDE)')
    .replace('edges { node {\n            ...ProductCardFields','edges { node { ... on Product {\n            ...ProductCardFields')
    .replace(/\n          \} \}\n        \}\n      \}\n    \}$/, '\n          } } }\n        }\n    }');
}
function scopedSearchQuery(fragment: string): string {
  return searchQuery(fragment).replace('query SearchCatalog($q: String!, $after: String)', 'query ScopedSearchCatalog($q: String!, $after: String)')
    .replace('search(query: $q, first: 50, after: $after, types: [PRODUCT], prefix: LAST, unavailableProducts: HIDE)', 'search: products(query: $q, first: 100, after: $after, sortKey: BEST_SELLING)');
}

function dimensions(text: unknown): Dimensions {
  const value=fold(text), result: Dimensions={};
  const unit=[...value.matchAll(/(?:\d|\s)(mm|cm|m)\b/g)].at(-1)?.[1];
  if(!unit)return result;
  const labels: Record<DimensionAxis, string>={width:'largeur|width|w',length:'longueur|length',depth:'profondeur|depth|p|d',height:'hauteur|height|h',diameter:'diametre|diameter|ø'};
  const values: Partial<Record<DimensionAxis, number>>={};
  for(const key of DIMENSION_AXES) {
    const pattern=labels[key];
    const hits=[...value.matchAll(new RegExp('(?:\\b(?:'+pattern+')\\b|'+(key==='diameter'?'ø':'(?!)')+')\\s*[:=]?\\s*(\\d+(?:[.,]\\d+)?)\\s*(mm|cm|m)?','g'))].map(m=>cm(m[1] ?? '',m[2]||unit));
    if(new Set(hits).size===1)values[key]=hits[0];
  }
  // L est la portée horizontale explicitement cotée ; aucune déduction depuis un triplet nu.
  const span=[...value.matchAll(/\bl\s*[:=]?\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m)?/g)].map(m=>cm(m[1] ?? '',m[2]||unit));
  if(new Set(span).size===1) {values.width??=span[0];values.length??=span[0];}
  for(const key of DIMENSION_AXES){const n=values[key];if(n!==undefined&&n>0&&n<=2000)result[key]=n;}
  const tuples=[...value.matchAll(/(\d+(?:[.,]\d+)?)\s*[×x]\s*(\d+(?:[.,]\d+)?)(?:\s*[×x]\s*(\d+(?:[.,]\d+)?))?\s*(mm|cm|m)\b/g)];
  const [tuple]=tuples;
  if(tuple&&tuples.length===1)result.format=tuple.slice(1,4).filter(isText).map(n=>cm(n,tuple[4] ?? ''));
  const singles=[...value.matchAll(/\b(\d+(?:[.,]\d+)?)\s*(mm|cm|m)\b/g)].map(m=>cm(m[1] ?? '',m[2] ?? ''));
  result.size=[...new Set([...DIMENSION_AXES.flatMap(key=>values[key] ?? []),...(result.format||[]),...singles])].filter(n=>n>0&&n<=2000);
  return result;
}
function capacity(text: unknown): Range | null {
  const t=fold(text);
  const range=t.match(/\b(\d{1,2})\s*(?:a|–|-|\/)\s*(\d{1,2})\s*(?:personnes|places|convives)\b/);
  if(range)return {min:Number(range[1]),max:Number(range[2])};
  const single=t.match(/\b(\d{1,2})\s*(?:personnes|places|convives)\b/);
  return single?{min:1,max:Number(single[1])}:null;
}
function prepareSearchProduct(product: FilterProduct, options: { preview?: boolean }={}): SearchProduct {
  const p=product.card;
  const base=dimensions(p.dimensions || p.name);
  const titleDimensions=dimensions(p.name);
  // Les formats peuvent n'être donnés que dans le titre, sans remplacer les cotes précises.
  if(!p.dimensions) {base.size=[...new Set([...(base.size||[]),...(titleDimensions.size||[])])];base.format??=titleDimensions.format;}
  const adjustable=/\b(allonges?|extensible|extendable|extension)\b/.test(normalize(p.name+' '+p.description));
  const factCapacity=adjustable?null:capacity(p.name)||capacity(p.description);
  const variableSize=product.variants.some(v=>v.options.some(o=>/^(taille|dimensions?|size|largeur|longueur|profondeur|hauteur|diametre|places|capacite)$/.test(normalize(o.name))));
  // Mots du nom, plus chaque paire de mots voisins collés : « EA 217 » se retrouve aussi en tapant « EA217 ».
  const words=normalize([p.name,p.brand,p.designer].join(' ')).split(' ').filter(Boolean);
  const search: ProductSearch={type:normalize(p.productType),words:[...words,...words.slice(1).map((w,i)=>words[i]+w)],description:normalize(p.description)};
  const variants=product.variants.map((v): SearchVariant => {
    const sizeOptions=v.options.filter(o=>/^(taille|dimensions?|size|largeur|longueur|profondeur|hauteur|diametre|places|capacite)$/.test(normalize(o.name)));
    const variantDimensions=dimensions(sizeOptions.map(o=>/taille|dimension|size/.test(normalize(o.name))?o.value:o.name+' '+o.value).join(' ; '));
    // Une option de taille empêche d'appliquer les dimensions communes d'une autre configuration.
    const facts: Dimensions=variableSize?variantDimensions:adjustable?{}:{...base};
    if(!variableSize&&!adjustable)for(const [key,field] of [['width','width_cm'],['depth','depth_cm'],['height','height_cm']] as const){const measure=product.measurements[field];if(measure)facts[key]=measure.value;}
    const capacityOption=sizeOptions.find(o=>/place|capacite/.test(normalize(o.name)));
    const cap=capacityOption?capacity(capacityOption.value+' places'):(variableSize?null:factCapacity);
    const finishText=normalize(v.options.filter(o=>!/taille|dimension|size/.test(normalize(o.name))).map(o=>o.value).join(' '));
    const extraMaterial=normalize(p.material);
    const finishFallback=product.variants.length===1?normalize(p.material+' '+p.name):extraMaterial;
    const extras: Record<string, RegExp>={verre:/\b(verre|glass)\b/,ceramique:/\b(ceramique|ceramic|gres|porcelaine)\b/,marbre:/\b(marbre|marble)\b/};
    for(const [m,re] of Object.entries(extras))if(re.test(finishText+' '+extraMaterial)&&!v.material.includes(m))v.material.push(m);
    const canonical=parseSearchFacts(v.searchFacts) || (!variableSize ? parseSearchFacts(product.searchFacts) : null) || previewFacts(p,v,options.preview);
    const configs: SearchConfiguration[]=canonical?configurations(canonical):[{id:'standard',label:'',dimensions:facts,capacity:cap,capacityStatus:cap?'declared':'unknown'}];
    return Object.assign(v,{search:{dimensions:configs[0]?.dimensions||{},capacity:configs[0]?.capacity||null,configurations:configs,finish:finishText,finishFallback}});
  });
  return Object.assign(product,{search,variants});
}

function familyMatches(type: unknown, name: unknown, id: string): boolean {
  const t=normalize(type), n=normalize(name);
  switch(id) {
    case 'table':return /^(table|table a manger|table de salle a manger|table de repas|table exterieure|table de jardin)$/.test(t);
    case 'chaise':return /^chaise(?: avec accoudoirs)?$/.test(t);
    case 'chaise-bar':return /^(chaise|tabouret) (?:de )?(?:bar|snack|haut)/.test(t);
    case 'chaise-longue':return /chaise longue|transat|bain de soleil/.test(t);
    case 'table-basse':return /^table basse/.test(t);
    case 'table-appoint':return /^table d appoint|^gueridon/.test(t);
    case 'lampe':return /^(lampe|luminaire|suspension|lampadaire|applique|plafonnier)/.test(t);
    case 'lampe-table':return /^lampe (?:de table|de bureau|a poser|de chevet)/.test(t);
    case 'lampe-portable':return /^lampe (?:portable|baladeuse)/.test(t);
    case 'table-chevet':return /^table de chevet/.test(t);
    case 'armoire':return /^armoire/.test(t)||/^armoire/.test(n);
    case 'buffet':return /^buffet|^enfilade/.test(t)&&!/^armoire/.test(n);
    case 'etagere':return /^etagere|^bibliotheque/.test(t);
    case 'meuble-tv':return /^meuble tv/.test(t);
    default:return t===id||t.startsWith(id+' ');
  }
}
// Une seule faute dans un mot long ; références numériques toujours exactes.
function near(a: string, b: string): boolean {
  if(a===b)return true;
  if(a.length<5||b.length<5||Math.abs(a.length-b.length)>1||/\d/.test(a+b))return false;
  if(a.length===b.length) {
    const d=[...a].flatMap((x,i)=>x===b[i]?[]:[i]);
    const [i,j]=d;
    return d.length===1||d.length===2&&i!==undefined&&j===i+1&&a[i]===b[j]&&a[j]===b[i];
  }
  const [short,long]=a.length<b.length?[a,b]:[b,a];let i=0,j=0;
  while(i<short.length&&j<long.length){if(short[i]===long[j]){i++;j++;}else j++;if(j-i>1)return false;}return true;
}
function matches(product: SearchProduct, v: SearchVariant, c: CriterionRule, configuration: Partial<SearchConfiguration>=v.search): boolean {
  const p=product.card, facts={...v.search,...configuration};
  switch(c.kind) {
    case 'family':return familyMatches(p.productType,p.name,c.value);
    case 'brand':return normalize(p.brand)===c.value;
    case 'price':return v.price>=c.min&&v.price<=c.max;
    case 'color':case 'material':{const has=(x: string)=>v[c.kind].includes(x);return c.mode==='any'?c.values.some(has):c.values.every(has);}
    case 'finish':{const has=(x: string)=>new RegExp('\\b(?:'+finishWords[x]+')\\b').test(facts.finish||facts.finishFallback);return c.mode==='any'?c.values.some(has):c.values.every(has);}
    case 'capacity':return facts.capacity!==null && c.value<=facts.capacity.max && c.value>0;
    case 'size': {let ns=(c.axis==='size'?facts.dimensions.size:[facts.dimensions[c.axis]])?.filter(isNumber)||[];if(c.axis==='size'&&c.op!=='eq'&&ns.length)ns=[Math.max(...ns)];return ns.some(n=>c.op==='max'?n<=c.value:c.op==='min'?n>=c.value:Math.abs(n-c.value)<.01);}
    case 'format': {
      const d=facts.dimensions, span=d.length??d.width;
      const cross=d.length!==undefined?(d.depth??d.width):d.depth;
      const format=d.format||(isNumber(span)&&isNumber(cross)?[span,cross,...(isNumber(d.height)?[d.height]:[])]:null);
      return Boolean(format&&format.length>=c.values.length&&c.values.every((n,i)=>Math.abs(n-(format[i] ?? NaN))<.01));
    }
    case 'stock':return v.available&&typeof v.qty==='number'&&v.qty>0;
    case 'shape': {const text=normalize(p.name+' '+v.title);return SHAPES[c.value].test(text)||c.value==='round'&&Number.isFinite(facts.dimensions.diameter);}
    case 'feature':return product.features.includes(c.value);
    case 'usage':return product.usage.includes(c.value)||p.tags.some(t=>c.value==='exterieur'?['exterieur','mobilier-exterieur','mobilier-de-jardin'].includes(t):t==='interieur') || c.value==='exterieur'&&p.collections.some(t=>['outdoor','tables-outdoor'].includes(t));
    case 'text-feature':return c.values.some(word=>product.search.description.includes(word)||product.search.words.some(w=>w.startsWith(word)));
    case 'text': { const words=[...product.search.words,...v.searchWords];return c.values.every((word,i)=>words.some(w=>w===word||i===c.values.length-1&&word.length>=3&&!/\d/.test(word)&&w.startsWith(word)||near(w,word))); }
    default:return false;
  }
}
function searchURL(q: string, {omit=[],page=1,sort='pop'}: { omit?: string[]; page?: number; sort?: string }={}): string {
  const p=new URLSearchParams({q});if(omit.length)p.set('omit',omit.join(','));if(sort!=='pop')p.set('sort',sort);if(page>1)p.set('page',String(page));
  return '/produits.html?'+p;
}
function searchCatalog(products: readonly SearchProduct[], input: SearchInput={}, pageSize=60) {
  const intent=parseSearch(input.q,input.omit),sort: Sort=isListSort(input.sort)?input.sort:'pop';
  const selected=(criteria: readonly CriterionRule[]): Found[]=>products.flatMap(p=>{
    const vs=p.variants.flatMap(v=>{
      if(!Number.isFinite(v.price)||!v.available)return [];
      const compatible=v.search.configurations.filter(config=>criteria.every(c=>matches(p,v,c,config)));
      const config=compatible[0];
      if(!config)return [];
      // Afficher la configuration nécessaire, en conservant la carte et la vraie variante.
      const label=config.id!=='standard' && criteria.some(c=>['capacity','size','format'].includes(c.kind))?config.label:'';
      return [{...v,search:{...v.search,configurations:compatible},...(label?{finishLabel:[v.finishLabel,label].filter(Boolean).join(' · ')}:{})}];
    });
    return vs.length?[{p,vs}]:[];
  });
  let found: Found[]=intent.issues.length?[]:selected(intent.criteria), widened='';
  // Phrase courante (« fauteuil confortable pour le salon ») : quand les mots restants ne trouvent rien alors
  // que la famille, la marque ou un autre critère est compris, ils ne vident plus la page. Les résultats des
  // autres critères sont montrés, ceux qui portent un de ces mots d'abord, et la page le dit.
  const loose=intent.criteria.find((c): c is Extract<Criterion, { kind: 'text' }> =>c.kind==='text');
  if(!found.length&&!intent.issues.length&&loose&&intent.criteria.length>1) {
    const hits=({p,vs}: Found): number=>loose.values.filter(word=>p.search.description.split(' ').includes(word)||vs.some(v=>matches(p,v,{kind:'text',values:[word]},v.search.configurations[0]))).length;
    const wide=selected(intent.criteria.filter(c=>c!==loose));
    if(wide.length) { found=wide.map(x=>({x,n:hits(x)})).sort((a,b)=>b.n-a.n).map(({x})=>x); widened=loose.label; }
  }
  const color=intent.criteria.find(c=>c.kind==='color');
  const presentation=parseFilters({color:color?.kind==='color'?color.values.join(','):''});
  let cards=found.map(({p,vs})=>resultCard(p,vs,presentation));
  if(sort==='asc')cards.sort((a,b)=>a.price-b.price);if(sort==='desc')cards.sort((a,b)=>b.price-a.price);if(sort==='az')cards.sort((a,b)=>a.name.localeCompare(b.name,'fr'));
  const total=cards.length,totalPages=Math.max(1,Math.ceil(total/pageSize)),page=Math.min(totalPages,Math.max(1,Math.min(100000,parseInt(String(input.page),10)||1)));
  const state={q:intent.q,omit:intent.omitted,page,sort};
  const criteria=intent.criteria.filter(c=>!widened||c!==loose).map(c=>({id:c.id,label:c.label,...(c.kind==='family'?{}:{removeURL:searchURL(intent.q,{omit:[...intent.omitted,c.id]})})}));
  const suggestions: {label: string; count: number; url: string}[]=[];
  if(!total&&!intent.issues.length)for(const c of intent.criteria.filter(c=>!['family','brand','text'].includes(c.kind))) {
    const others=selected(intent.criteria.filter(x=>x!==c));
    if(others.length)suggestions.push({label:'Sans « '+c.label+' »',count:others.length,url:searchURL(intent.q,{omit:[...intent.omitted,c.id]})});
  }
  const incomplete: {label: string; count: number}[]=[];
  for(const c of intent.criteria.filter(c=>['capacity','size','format'].includes(c.kind))) {
    const count=selected(intent.criteria.filter(x=>x!==c)).filter(({vs})=>vs.every(v=>!v.search.configurations.some(f=>c.kind==='capacity'?f.capacity:c.kind==='format'?(f.dimensions.format||Number.isFinite(f.dimensions.diameter)):c.kind==='size'&&(c.axis==='size'?f.dimensions.size?.length:isNumber(f.dimensions[c.axis])))) && (c.kind!=='capacity'||vs.some(v=>v.search.configurations.some(f=>f.capacityStatus!=='not_applicable')))).length;
    if(count)incomplete.push({label:c.kind==='capacity'?'capacité':'dimensions',count});
  }
  const categories=intent.needsCategory?['chaise','table','canapé','lampe','buffet'].map(word=>({label:word.charAt(0).toUpperCase()+word.slice(1),url:searchURL(word+' '+intent.q)})):[];
  return {items:cards.slice((page-1)*pageSize,page*pageSize),total,totalPages,pageSize,state,criteria,suggestions:intent.needsCategory?categories:suggestions.slice(0,3),needsCategory:intent.needsCategory,incomplete,issues:intent.issues,corrected:intent.correction,widened,family:intent.family,resultsUrl:searchURL(intent.q,state)};
}

async function readSearchCatalog(fetchPage: (after: string | null) => Promise<CatalogPage['products']>, mapProduct: MapCard, fetchVariants: FetchVariants): Promise<SearchProduct[]> {
  const data=await readChairCatalog(async after=>({handle:'search',title:'Recherche',products:await fetchPage(after)}),mapProduct,fetchVariants);
  return data.products.map(p=>prepareSearchProduct(p));
}
export { searchQuery, scopedSearchQuery, VARIANT_QUERY, readSearchCatalog, searchCatalog, searchURL, prepareSearchProduct, dimensions, capacity, familyMatches, matches, near };
