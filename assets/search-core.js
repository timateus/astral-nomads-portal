// Search and facet engine. Pure functions, no DOM: runs in the browser AND in vitest.
// Written in erasable TypeScript (type annotations only) — the build strips the types for the browser.

                                                                                                   
export const FACET_KEYS             = ['type', 'author', 'country', 'medium', 'kw', 'place', 'ltype', 'has'];
                                                                       
                                                   
export const VIEW_KEYS            = ['grid', 'list', 'timeline'];

                          
             
                                                
             
                                        
                                                 
                   
                                     
                                                        
                                          
                                         
                                                                                                             
                        
 
                           
                                             
             
                      
             
            
                                                                     
                    
                     
                     
                        
 
                                                      
                              
            
                                   
                   
                      
 

                              
            
                                     
                      
                    
                
                
 

/** Lowercase, ё→е, strip diacritics (й→и too: forgiving, applied identically to index and query). */
export function normalize(s        )         {
  return s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/ё/g, 'е');
}
export function tokenize(s        )           {
  return normalize(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

const wordCache = new WeakMap                                       ();
function wordsOf(o                           )                                {
  let w = wordCache.get(o);
  if (!w) {
    w = { tt: o.tt.split(' ').filter(Boolean), x: o.x.split(' ').filter(Boolean) };
    wordCache.set(o, w);
  }
  return w;
}

/** Score one query token against a list of words: exact > prefix > stem-prefix (Russian endings). */
function tokenScore(tok        , words          , exact        , prefix        , stem        )         {
  let best = 0;
  const stemTok = tok.length >= 6 ? tok.slice(0, tok.length - 2) : '';
  for (const w of words) {
    if (w === tok) return exact;
    if (w.startsWith(tok)) best = Math.max(best, prefix);
    else if (stemTok && w.startsWith(stemTok)) best = Math.max(best, stem);
  }
  return best;
}

/** Score of a record for the query, or 0 when it does not match. All tokens must match (AND) unless `any`. */
export function scoreRecord(o                           , toks          , any = false)         {
  const w = wordsOf(o);
  let total = 0;
  let matched = 0;
  for (const tok of toks) {
    const s = Math.max(tokenScore(tok, w.tt, 8, 5, 3), tokenScore(tok, w.x, 3, 2, 1));
    if (s > 0) matched++;
    total += s;
  }
  if (any ? matched === 0 : matched < toks.length) return 0;
  return total;
}

/** Search items: AND of tokens; when nothing matches fall back to OR. Returns id → score. */
export function searchItems(items           , q        )                             {
  const toks = tokenize(q);
  if (!toks.length) return null;
  const run = (any         ) => {
    const out = new Map                ();
    for (const it of items) {
      const s = scoreRecord(it, toks, any);
      if (s > 0) out.set(it.id, s);
    }
    return out;
  };
  const strict = run(false);
  return strict.size ? strict : run(true);
}

/** Quick search over everything (items, authors, institutions, events), best first. */
export function quickSearch(index             , q        , limit = 8)                                                                       {
  const toks = tokenize(q);
  if (!toks.length) return [];
  const hits                                                                       = [];
  for (const it of index.items) {
    const s = scoreRecord(it, toks);
    if (s > 0) hits.push({ kind: 'item', rec: it, score: s });
  }
  for (const e of index.entries) {
    const s = scoreRecord(e, toks);
    if (s > 0) hits.push({ kind: 'entry', rec: e, score: s * 1.1 });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function valuesOf(it         , key          )           {
  return key === 'type' ? [it.ty] : (it.f[key] ?? []);
}

function matchesFacet(it         , key          , selected          )          {
  if (!selected.length) return true;
  const vals = valuesOf(it, key);
  // "has" is a set of requirements (AND); every other facet is OR within itself
  return key === 'has' ? selected.every((s) => vals.includes(s)) : selected.some((s) => vals.includes(s));
}

                              
                
                                                                                                     
                                                
                                                 
                                  
                                     
 

export function emptyState()              {
  return { q: '', facets: Object.fromEntries(FACET_KEYS.map((k) => [k, []]))                                         , from: null, to: null, sort: 'relevance', view: 'grid' };
}

export function runQuery(items           , f             , lang             )              {
  const scores = searchItems(items, f.q);
  const base = scores ? items.filter((m) => scores.has(m.id)) : items;
  const counts = Object.fromEntries(FACET_KEYS.map((k) => [k, new Map                ()]))                                                    ;
  const yearCounts = new Map                ();
  const hits            = [];
  for (const m of base) {
    const fails = FACET_KEYS.filter((k) => !matchesFacet(m, k, f.facets[k]));
    const yearOk = f.from == null && f.to == null ? true : m.y != null && (f.from == null || m.y >= f.from) && (f.to == null || m.y <= f.to);
    if (fails.length === 0 && yearOk) hits.push(m);
    for (const k of FACET_KEYS) {
      if (!yearOk || fails.some((x) => x !== k)) continue;
      for (const v of valuesOf(m, k)) counts[k].set(v, (counts[k].get(v) ?? 0) + 1);
    }
    if (fails.length === 0 && m.y != null) yearCounts.set(m.y, (yearCounts.get(m.y) ?? 0) + 1);
  }
  const li = lang === 'ru' ? 0 : 1;
  const title = (m         ) => m.t[li] || m.t[1 - li] || '';
  const byYear = (a         , b         ) => (a.y ?? 9999) - (b.y ?? 9999) || title(a).localeCompare(title(b), lang);
  switch (f.sort) {
    case 'year-asc':
      hits.sort(byYear);
      break;
    case 'year-desc':
      hits.sort((a, b) => (a.y == null ? 1 : b.y == null ? -1 : 0) || -byYear(a, b));
      break;
    case 'title':
      hits.sort((a, b) => title(a).localeCompare(title(b), lang));
      break;
    default:
      if (scores) hits.sort((a, b) => (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0) || byYear(a, b));
      else hits.sort((a, b) => Number(!!b.im) - Number(!!a.im) || byYear(a, b));
  }
  return { ids: hits.map((h) => h.id), counts, yearCounts, scores };
}

// ───────────── URL state ─────────────
export function parseState(sp                 )              {
  const s = emptyState();
  s.q = sp.get('q') ?? '';
  for (const k of FACET_KEYS) s.facets[k] = sp.getAll(k);
  const num = (v               ) => (v && /^\d{4}$/.test(v) ? Number(v) : null);
  s.from = num(sp.get('from'));
  s.to = num(sp.get('to'));
  const sort = sp.get('sort');
  if (sort === 'year-asc' || sort === 'year-desc' || sort === 'title') s.sort = sort;
  const view = sp.get('view');
  if (view === 'list' || view === 'timeline') s.view = view;
  return s;
}
export function stateToParams(f             )                  {
  const sp = new URLSearchParams();
  if (f.q) sp.set('q', f.q);
  for (const k of FACET_KEYS) for (const v of f.facets[k]) sp.append(k, v);
  if (f.from != null) sp.set('from', String(f.from));
  if (f.to != null) sp.set('to', String(f.to));
  if (f.sort !== 'relevance') sp.set('sort', f.sort);
  if (f.view !== 'grid') sp.set('view', f.view);
  return sp;
}
export function activeCount(f             )         {
  return FACET_KEYS.reduce((n, k) => n + f.facets[k].length, 0) + (f.from != null || f.to != null ? 1 : 0) + (f.q ? 1 : 0);
}

// ───────────── timeline ─────────────
                                                          
               
             
              
 
                                                            
                 
                              
 
export const decadeOf = (year        )         => Math.floor(year / 10) * 10;

/**
 * Events take part in the timeline only when nothing narrows by item facets (type/author/medium/… make no sense for an event),
 * they must fall into the year range and match the text query.
 */
export function timelineEvents(entries            , f             , forcedType        )             {
  if (forcedType || FACET_KEYS.some((k) => f.facets[k].length)) return [];
  const toks = tokenize(f.q);
  return entries.filter((e) => {
    if (e.ty !== 'event' || e.y == null) return false;
    if (f.from != null && (e.ye ?? e.y) < f.from) return false;
    if (f.to != null && e.y > f.to) return false;
    return !toks.length || scoreRecord(e, toks) > 0;
  });
}

/** Decade → year → items and events, oldest first. Items without a year are returned separately. */
export function groupTimeline                                                                 (items     , events     )                                                    {
  const byYear = new Map                            ();
  const slot = (y        )                     => {
    let v = byYear.get(y);
    if (!v) byYear.set(y, (v = { year: y, items: [], events: [] }));
    return v;
  };
  const undated      = [];
  for (const it of items) (it.y == null ? undated.push(it) : slot(it.y).items.push(it));
  for (const e of events) if (e.y != null) slot(e.y).events.push(e);
  const decades = new Map                              ();
  for (const y of [...byYear.keys()].sort((a, b) => a - b)) {
    const d = decadeOf(y);
    let dec = decades.get(d);
    if (!dec) decades.set(d, (dec = { decade: d, years: [] }));
    dec.years.push(byYear.get(y) );
  }
  return { decades: [...decades.values()], undated };
}
