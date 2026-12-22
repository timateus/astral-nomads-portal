// Browser enhancement layer (vanilla TS, types stripped at build). The pages work without it; it adds:
// header search + menu, quick search suggestions, explorer (instant search, live facet counts, year histogram, grid/list/timeline views,
// state in the URL), lightbox, click-to-load video, back, random item, preview toggle «show all fields».
import { FACET_KEYS, activeCount, emptyState, groupTimeline, parseState, quickSearch, runQuery, stateToParams, timelineEvents,                                                                                              } from './search-core.js?v=29efd994';

                        
const body = document.body;
const lang       = body.dataset.lang === 'en' ? 'en' : 'ru';
const li = lang === 'ru' ? 0 : 1;
const S                         = JSON.parse(document.getElementById('i18n')?.textContent ?? '{}');
// preview for artists: «Показать все поля» (off by default, remembered in this browser)
{
  const box = document.querySelector                  ('[data-show-all]');
  if (box) {
    const KEY = 'an-show-all-fields';
    const set = (on         ) => document.documentElement.classList.toggle('show-all-fields', on);
    let on = false;
    try { on = localStorage.getItem(KEY) === '1'; } catch { /* storage blocked: stays off */ }
    box.checked = on;
    set(on);
    box.addEventListener('change', () => {
      set(box.checked);
      try { localStorage.setItem(KEY, box.checked ? '1' : '0'); } catch { /* ignore */ }
    });
  }
}
const SECTION                         = { artifact: 'artifacts', library: 'library', multimedia: 'multimedia', author: 'authors', institution: 'institutions', event: 'events' };
/** BASE_PATH of the build (data-base on body, e.g. /astral-nomads-portal; empty at the domain root): every site address made here starts with it. */
const BASE = body.dataset.base ?? '';
const href = (ty        , sl        )         => `${BASE}${lang === 'en' ? '/en' : ''}/${SECTION[ty]}/${encodeURIComponent(sl)}`;
const label = (v                  )         => v[li] || v[1 - li] || '';
const $ =                    (sel        , root             = document)           => root.querySelector   (sel);
const $$ =                    (sel        , root             = document)      => [...root.querySelectorAll   (sel)];
const XICON = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m5 5 14 14M19 5 5 19"/></svg>';

function el                                       (tag   , props                          = {}, ...kids                   )                           {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = String(v);
    else if (k === 'html') n.innerHTML = String(v);
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v                 );
    else if (k in n) (n                                      )[k] = v;
    else n.setAttribute(k, String(v));
  }
  for (const c of kids) n.append(c);
  return n;
}

// ───────────── index loading ─────────────
let indexPromise                              = null;
function loadIndex()                       {
  indexPromise ??= fetch(`${BASE}/search-index.json`).then((r) => {
    if (!r.ok) throw new Error(`search-index.json: ${r.status}`);
    return r.json()                        ;
  });
  return indexPromise;
}

// ───────────── language switch keeps filters ─────────────
const switches = $$                   ('[data-lang-switch], [data-lang-item]').map((a) => ({ a, base: a.getAttribute('href') ?? '' }));
function syncSwitch()       {
  for (const s of switches) s.a.href = s.base + location.search + location.hash;
}
syncSwitch();

// ───────────── header: search panel + menu ─────────────
const searchPanel = $             ('[data-search-panel]');
const searchBtn = $                   ('[data-search-toggle]');
const quickInput = $                  ('[data-quick]');
function setSearch(open         )       {
  if (!searchPanel || !searchBtn) return;
  searchPanel.hidden = !open;
  searchBtn.setAttribute('aria-expanded', String(open));
  if (open) {
    quickInput?.focus();
    void loadIndex().catch(() => undefined);
  }
}
searchBtn?.addEventListener('click', () => setSearch(Boolean(searchPanel?.hidden)));

const menu = $             ('[data-menu]');
const menuBtn = $                   ('[data-menu-open]');
let lastFocus                     = null;
function setMenu(open         )       {
  if (!menu) return;
  menu.classList.toggle('is-open', open);
  body.classList.toggle('no-scroll', open);
  menuBtn?.setAttribute('aria-expanded', String(open));
  if (open) {
    lastFocus = document.activeElement                      ;
    $             ('[data-menu-close]', menu)?.focus();
  } else lastFocus?.focus?.();
}
menuBtn?.addEventListener('click', () => setMenu(true));
$('[data-menu-close]')?.addEventListener('click', () => setMenu(false));
menu?.addEventListener('click', (e) => {
  if (e.target === menu) setMenu(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (menu?.classList.contains('is-open')) setMenu(false);
  else if (searchPanel && !searchPanel.hidden) (setSearch(false), searchBtn?.focus());
});
if (menu) menu.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => menu.classList.remove('is-open')));

const toTop = $                   ('[data-scroll-top]');
if (toTop) {
  const upd = () => toTop.classList.toggle('visible', window.scrollY > 600);
  window.addEventListener('scroll', upd, { passive: true });
  toTop.addEventListener('click', () => window.scrollTo({ top: 0 }));
  upd();
}

// ───────────── quick search suggestions (header panel and the menu's search) ─────────────
for (const form of $$                 ('.search-form')) {
  const input = $                  ('[data-quick]', form);
  const list = $                  ('[data-quick-results]', form);
  if (input && list) quick(input, list);
}
function quick(input                  , list                  )       {
  let active = -1;
  const close = () => {
    list.hidden = true;
    active = -1;
  };
  const links = () => $$                   ('a', list);
  const mark = (i        ) => links().forEach((a, n) => a.classList.toggle('is-active', n === i));
  async function update() {
    const q = input .value.trim();
    if (!q) return close();
    let idx             ;
    try {
      idx = await loadIndex();
    } catch {
      return;
    }
    if (input .value.trim() !== q) return;
    const hits = quickSearch(idx, q, 8);
    list .replaceChildren(
      ...hits.map((h) => {
        const r = h.rec                      ;
        const ty = r.ty;
        const kind = ty === 'artifact' ? S.artifactOne : ty === 'library' ? S.libraryOne : ty === 'multimedia' ? S.multimediaOne : ty === 'author' ? S.authors : ty === 'institution' ? S.institutions : S.eventOne;
        return el('li', {}, el('a', { href: href(ty, r.sl) }, el('span', { class: 'kind' }, kind ?? ''), label(r.t)));
      }),
    );
    if (hits.length) list .append(el('li', { class: 'quick-hint' }, S.pressEnter ?? ''));
    list .hidden = !hits.length;
    active = -1;
  }
  input.addEventListener('input', () => void update());
  input.addEventListener('focus', () => void loadIndex().catch(() => undefined), { once: true });
  input.addEventListener('keydown', (e) => {
    const ls = links();
    if (e.key === 'ArrowDown' && ls.length) (e.preventDefault(), (active = (active + 1) % ls.length), mark(active));
    else if (e.key === 'ArrowUp' && ls.length) (e.preventDefault(), (active = (active - 1 + ls.length) % ls.length), mark(active));
    else if (e.key === 'Enter' && active >= 0) (e.preventDefault(), (location.href = ls[active] .href));
  });
  document.addEventListener('click', (e) => {
    if ((e.target           ).closest('.search-form') !== input.form) close();
  });
}

// ───────────── random item ─────────────
$$('[data-surprise]').forEach((b) =>
  b.addEventListener('click', async () => {
    const idx = await loadIndex();
    const withImg = idx.items.filter((i) => i.im);
    const pool = withImg.length ? withImg : idx.items;
    const r = pool[Math.floor(Math.random() * pool.length)];
    if (r) location.href = href(r.ty, r.sl);
  }),
);

// ───────────── home carousel (site/lib/carousel.ts) ─────────────
// Only the pictures slide; beside them the old site's two slide texts take turns (as on astralnomads.net). Without JS the pictures are a scroll-snap strip. Here: arrows, dots, keys, autoplay (paused on hover, on focus, by the
// pause button, when the tab is hidden; off by default under prefers-reduced-motion). Swipe is the strip's own scroll.
(function carousel() {
  const root = $             ('[data-carousel]');
  const track = root && $             ('[data-carousel-track]', root);
  const controls = root && $             ('[data-carousel-controls]', root);
  if (!root || !track || !controls) return;
  const slides = $$             ('.carousel-slide', track);
  if (slides.length < 2) return;
  const dots = $$                   ('[data-carousel-dot]', root);
  const copies = $$             ('[data-hero-copy]', root);
  const toggle = $                   ('[data-carousel-toggle]', root);
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const DELAY = 6000;
  let current = 0;
  let playing = !reduce.matches;
  let hovered = false;
  let focused = false;
  let timer = 0;
  controls.hidden = false;
  root.classList.add('is-enhanced');

  function mark()       {
    dots.forEach((d, i) => (i === current ? d.setAttribute('aria-current', 'true') : d.removeAttribute('aria-current')));
    // off-screen slides leave the tab order; the strip itself stays scrollable
    slides.forEach((s, i) => (s.inert = i !== current));
    copies.forEach((c, i) => c.classList.toggle('is-off', i !== current % copies.length));
  }
  // the slide a button/key/autoplay is scrolling to: the scroll listener waits for it instead of following the way there
  let target                = null;
  let release = 0;
  function go(i        )       {
    current = (i + slides.length) % slides.length;
    target = current;
    window.clearTimeout(release);
    release = window.setTimeout(() => (target = null), 2000);
    track .scrollTo({ left: slides[current] .offsetLeft, behavior: reduce.matches ? 'auto' : 'smooth' });
    mark();
    schedule();
  }
  function schedule()       {
    window.clearTimeout(timer);
    const run = playing && !hovered && !focused && document.visibilityState === 'visible';
    root .classList.toggle('is-playing', playing);
    track .setAttribute('aria-live', run ? 'off' : 'polite');
    if (toggle) toggle.setAttribute('aria-label', toggle.dataset[playing ? 'labelPause' : 'labelPlay'] ?? '');
    if (run) timer = window.setTimeout(() => go(current + 1), DELAY);
  }

  $                   ('[data-carousel-prev]', root)?.addEventListener('click', () => go(current - 1));
  $                   ('[data-carousel-next]', root)?.addEventListener('click', () => go(current + 1));
  dots.forEach((d, i) => d.addEventListener('click', () => go(i)));
  toggle?.addEventListener('click', () => {
    playing = !playing;
    schedule();
  });
  root.addEventListener('keydown', (e) => {
    if ((e.target               ).closest('a')) return;
    const to = e.key === 'ArrowLeft' ? current - 1 : e.key === 'ArrowRight' ? current + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? slides.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    go(to);
  });
  // swipe / trackpad / no-JS-style scrolling: follow the slide that ends up in view
  let settle = 0;
  track.addEventListener('scroll', () => {
    window.clearTimeout(settle);
    settle = window.setTimeout(() => {
      const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
      if (target !== null) {
        if (i === target) target = null;
        return;
      }
      if (i !== current && slides[i]) {
        current = i;
        mark();
        schedule();
      }
    }, 120);
  });
  root.addEventListener('mouseenter', () => ((hovered = true), schedule()));
  root.addEventListener('mouseleave', () => ((hovered = false), schedule()));
  root.addEventListener('focusin', () => ((focused = true), schedule()));
  root.addEventListener('focusout', (e) => {
    if (!root.contains(e.relatedTarget               )) (focused = false), schedule();
  });
  document.addEventListener('visibilitychange', schedule);
  window.addEventListener('resize', () => {
    track.style.height = '';
    track.scrollTo({ left: slides[current] .offsetLeft });
    mark();
  });
  reduce.addEventListener('change', () => {
    if (reduce.matches) playing = false;
    schedule();
  });
  mark();
  schedule();
})();

// ───────────── item page: lightbox, video, back ─────────────
(function itemPage() {
  const dlg = $                   ('[data-lightbox]');
  const zooms = $$                   ('[data-zoom]');
  if (dlg && zooms.length) {
    const big = $                  ('[data-lb-img]', dlg) ;
    const prev = $                   ('[data-lb-prev]', dlg);
    const next = $                   ('[data-lb-next]', dlg);
    const count = $             ('[data-lb-count]', dlg);
    // the main image and every image of "Archive materials", in page order; the same file twice (the cover is also
    // the first sheet of the gallery) is one picture to page through
    const pics                      = [];
    for (const z of zooms) if (!pics.some((p) => p.href === z.href)) pics.push(z);
    let at = 0;
    const show = (i        ) => {
      at = (i + pics.length) % pics.length;
      const z = pics[at] ;
      big.src = z.href;
      big.alt = $                  ('img', z)?.alt ?? '';
      if (count) count.textContent = `${at + 1} / ${pics.length}`;
    };
    const many = pics.length > 1;
    for (const b of [prev, next, count]) if (b) b.hidden = !many;
    for (const z of zooms) {
      z.addEventListener('click', (e) => {
        e.preventDefault();
        show(pics.findIndex((p) => p.href === z.href));
        dlg.showModal();
      });
    }
    prev?.addEventListener('click', () => show(at - 1));
    next?.addEventListener('click', () => show(at + 1));
    dlg.addEventListener('keydown', (e) => {
      if (!many) return;
      if (e.key === 'ArrowLeft') (e.preventDefault(), show(at - 1));
      else if (e.key === 'ArrowRight') (e.preventDefault(), show(at + 1));
    });
    // swipe on touch screens
    let x0                = null;
    dlg.addEventListener('touchstart', (e) => { x0 = e.touches.length === 1 ? e.touches[0] .clientX : null; }, { passive: true });
    dlg.addEventListener('touchend', (e) => {
      if (x0 === null || !many) return;
      const dx = e.changedTouches[0] .clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 40) show(at + (dx < 0 ? 1 : -1));
    });
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg || (e.target           ).closest('[data-lb-close]')) dlg.close();
    });
  }
  const v = $             ('[data-video]');
  const btn = $                   ('[data-video-load]');
  if (v && btn) {
    btn.addEventListener('click', () => {
      let src = v.dataset.video ?? '';
      try {
        const u = new URL(src);
        if (u.hostname === 'www.youtube.com' || u.hostname === 'youtube.com') u.hostname = 'www.youtube-nocookie.com';
        u.searchParams.set('autoplay', '1'); // the reader already pressed play
        src = u.toString();
      } catch {
        return;
      }
      v.replaceChildren(el('iframe', { src, title: $('h1')?.textContent ?? '', allowfullscreen: true, loading: 'lazy', class: 'video-frame', allow: 'accelerometer; autoplay; encrypted-media; picture-in-picture', referrerPolicy: 'strict-origin-when-cross-origin' }));
    });
  }
  // "Back": return to the results the reader came from (keeps filters), else go to the section list
  $                   ('[data-back]')?.addEventListener('click', (e) => {
    if (document.referrer.startsWith(location.origin) && history.length > 1) {
      e.preventDefault();
      history.back();
    }
  });
})();

// ───────────── timeline (also pre-rendered at /timeline; same markup) ─────────────
function thumb(cls        , url                           , alt        , h        , extra              )                    {
  const a = el('a', { class: `${cls}${url ? '' : ' is-empty'}`, href: h, tabIndex: -1, 'aria-hidden': 'true' });
  if (url) a.append(el('img', { src: url, alt, loading: 'lazy', decoding: 'async' }));
  if (extra) a.append(extra);
  return a;
}
function tlCard(it         )              {
  const h = href(it.ty, it.sl);
  return el('li', { class: 'catalog-item', 'data-id': it.id }, thumb(`catalog-image${it.ty === 'library' ? ' catalog-image--portrait' : ''}`, it.im, label(it.t), h), el('div', { class: 'catalog-info' }, el('a', { class: 'title', href: h }, label(it.t)), el('div', { class: 'authors' }, label(it.cr)), ...(it.se ? [el('div', { class: 'series-caption' }, label(it.se))] : []), el('div', { class: 'meta' }, it.y == null ? '' : String(it.y))));
}
function tlEvent(e          )              {
  const h = href('event', e.sl);
  return el('li', { class: 'catalog-item tl-event' }, thumb('catalog-image', e.im, label(e.t), h, el('span', { class: 'label' }, S.eventOne ?? '')), el('div', { class: 'catalog-info' }, el('a', { class: 'title', href: h }, label(e.t)), el('div', { class: 'meta' }, [e.y === e.ye || e.ye == null ? String(e.y) : `${e.y}–${e.ye}`, e.pl ? label(e.pl) : ''].filter(Boolean).join(' • '))));
}
function renderTimeline(host             , items           , events            )       {
  const { decades, undated } = groupTimeline(items, events);
  const frag = document.createDocumentFragment();
  const jump = el('nav', { class: 'tl-jump', 'aria-label': S.decades ?? '' });
  const jl = el('ul');
  jump.append(el('div', { class: 'centered-block' }, jl));
  for (const d of decades) {
    const n = d.years.reduce((s, y) => s + y.items.length + y.events.length, 0);
    jl.append(el('li', {}, el('a', { href: `#d${d.decade}` }, `${d.decade}${S.decadeSuffix}`)));
    const sec = el('section', { class: 'tl-decade', id: `d${d.decade}` }, el('h2', { class: 'tl-decade-title' }, `${d.decade}${S.decadeSuffix} `, el('small', {}, String(n))));
    for (const y of d.years) {
      const strip = el('ul', { class: 'tl-strip' });
      for (const e of y.events) strip.append(tlEvent(e));
      for (const it of y.items) strip.append(tlCard(it));
      sec.append(el('div', { class: 'tl-year', id: `y${y.year}` }, el('div', { class: 'tl-year-label' }, String(y.year), el('small', {}, String(y.items.length + y.events.length))), strip));
    }
    frag.append(sec);
  }
  if (undated.length) {
    jl.append(el('li', {}, el('a', { href: '#undated' }, S.undated ?? '')));
    const strip = el('ul', { class: 'tl-strip' });
    for (const it of undated) strip.append(tlCard(it));
    frag.append(el('section', { class: 'tl-decade', id: 'undated' }, el('h2', { class: 'tl-decade-title' }, S.undated ?? ''), strip));
  }
  host.replaceChildren(...(decades.length || undated.length ? [jump, frag] : []));
}

// ───────────── explorer ─────────────
async function explorer(root             )                {
  let idx             ;
  try {
    idx = await loadIndex();
  } catch {
    return; // the static list stays as it is
  }
  const forcedType = root.dataset.type || '';
  const cardsUl = $                  ('[data-cards]', root) ;
  const rowsUl = $                  ('[data-rows]', root) ;
  const tlHost = $             ('[data-timeline]', root) ;
  const cardById = new Map                     ();
  cardsUl.querySelectorAll             ('li[data-id]').forEach((n) => cardById.set(n.dataset.id , n));
  const facetsBox = $             ('[data-facets]', root) ;
  const toolbar = $             ('[data-toolbar]') ;
  const qInput = $                  ('[data-q]', toolbar) ;
  const sortSel = $                   ('[data-sort]', toolbar) ;
  const countEl = $             ('[data-count]', root) ;
  const emptyEl = $             ('[data-empty]', root) ;
  const chipsEl = $             ('[data-chips]', root) ;
  const clearBtn = $                   ('[data-clear]', toolbar) ;
  const toggleBtn = $                   ('[data-filters-toggle]', toolbar) ;
  const countBadge = $             ('[data-filters-count]', toolbar) ;
  const viewBtns = $$                   ('[data-view]', toolbar);
  const items = forcedType ? idx.items.filter((i) => i.ty === forcedType) : idx.items;
  const itemById = new Map(idx.items.map((i) => [i.id, i]));
  const years = items.map((i) => i.y).filter((y)              => y != null);
  const minY = Math.min(...years);
  const maxY = Math.max(...years);
  const totalYears = new Map                ();
  for (const y of years) totalYears.set(y, (totalYears.get(y) ?? 0) + 1);
  const expanded = new Set        ();
  const allowedViews            = viewBtns.map((b) => b.dataset.view           );

  let state              = emptyState();
  const readUrl = () => {
    state = parseState(new URLSearchParams(location.search));
    if (forcedType) state.facets.type = [];
    if (!allowedViews.includes(state.view)) state.view = 'grid';
  };
  const effective = ()              => {
    const s              = { ...state, facets: { ...state.facets } };
    if (forcedType) s.facets.type = [forcedType];
    return s;
  };
  const writeUrl = (push = false) => {
    const qs = stateToParams(state).toString();
    (push ? history.pushState : history.replaceState).call(history, null, '', location.pathname + (qs ? `?${qs}` : ''));
    syncSwitch();
  };

  toolbar.hidden = false;
  facetsBox.hidden = false;
  root.classList.add('is-live');

  function histogram(counts                     )              {
    const ys = Array.from({ length: maxY - minY + 1 }, (_, i) => minY + i);
    const peak = Math.max(1, ...totalYears.values());
    const scale = (n        ) => (n ? Math.max(6, Math.sqrt(n / peak) * 100) : 0);
    const lo = state.from;
    const hi = state.to;
    const has = lo != null || hi != null;
    const bars = el('div', { class: 'hist-bars', role: 'slider', tabIndex: 0, 'aria-label': S.years ?? '', 'aria-valuemin': minY, 'aria-valuemax': maxY, 'aria-valuenow': lo ?? minY, 'aria-valuetext': has ? `${lo ?? minY}–${hi ?? maxY}` : S.yearsAll ?? '' });
    for (const y of ys) {
      const inR = !has || ((lo == null || y >= lo) && (hi == null || y <= hi));
      bars.append(el('div', { class: `hist-col${inR ? ' is-in' : ''}`, 'aria-hidden': 'true', title: `${y}: ${counts.get(y) ?? 0}` }, el('span', { class: 'hist-ghost', style: `height:${scale(totalYears.get(y) ?? 0)}%` }), el('span', { class: 'hist-bar', style: `height:${scale(counts.get(y) ?? 0)}%` })));
    }
    const yearAt = (x        ) => {
      const r = bars.getBoundingClientRect();
      return ys[Math.max(0, Math.min(ys.length - 1, Math.round(((x - r.left) / r.width) * (ys.length - 1))))] ;
    };
    let drag                = null;
    bars.addEventListener('pointerdown', (e) => {
      bars.setPointerCapture(e.pointerId);
      drag = yearAt(e.clientX);
    });
    bars.addEventListener('pointerup', (e) => {
      if (drag == null) return;
      const a = Math.min(drag, yearAt(e.clientX));
      const b = Math.max(drag, yearAt(e.clientX));
      drag = null;
      if (a === b && state.from === a && state.to === b) (state.from = null), (state.to = null);
      else (state.from = a), (state.to = b);
      apply();
    });
    bars.addEventListener('keydown', (e) => {
      const cur = lo ?? minY;
      if (e.key === 'ArrowLeft') (e.preventDefault(), (state.from = Math.max(minY, cur - 1)), (state.to = hi ?? maxY), apply());
      else if (e.key === 'ArrowRight') (e.preventDefault(), (state.from = Math.min(maxY, cur + 1)), (state.to = hi ?? maxY), apply());
      else if (e.key === 'Escape') ((state.from = null), (state.to = null), apply());
    });
    const axis = el('div', { class: 'hist-axis' });
    for (const y of ys.filter((v) => v % 10 === 0)) axis.append(el('span', { style: `left:${((y - minY) / (maxY - minY || 1)) * 100}%` }, String(y)));
    const foot = el('div', { class: 'hist-foot' }, el('span', {}, has ? `${lo ?? minY} – ${hi ?? maxY}` : S.yearsHint ?? ''));
    if (has) foot.append(el('button', { type: 'button', class: 'link-button', onclick: () => ((state.from = null), (state.to = null), apply()) }, S.yearsAll ?? ''));
    return el('div', { class: 'hist' }, bars, axis, foot);
  }

  function facetGroup(key          , counts                              )                            {
    const labels = idx.facets[key];
    const selected = state.facets[key];
    const entries = Object.keys(labels)
      .map((v) => ({ v, n: counts.get(v) ?? 0, text: label(labels[v] ) }))
      .filter((e) => e.n > 0 || selected.includes(e.v));
    if (entries.length < 2 && !selected.length) return null;
    entries.sort((a, b) => (key === 'type' || key === 'has' ? 0 : b.n - a.n) || a.text.localeCompare(b.text, lang));
    const limit = expanded.has(key) ? entries.length : 8;
    const shown = entries.filter((e, i) => i < limit || selected.includes(e.v));
    const ul = el('ul', { class: 'facet-list' });
    for (const e of shown) {
      const cb = el('input', { type: 'checkbox', checked: selected.includes(e.v) });
      cb.addEventListener('change', () => {
        state.facets[key] = cb.checked ? [...state.facets[key], e.v] : state.facets[key].filter((x) => x !== e.v);
        apply();
      });
      ul.append(el('li', {}, el('label', {}, cb, el('span', { class: 'facet-name' }, e.text), el('span', { class: 'facet-n' }, String(e.n)))));
    }
    const nameKey = { type: 'facetType', author: 'facetAuthor', country: 'facetCountry', medium: 'facetMedium', kw: 'facetKw', place: 'facetPlace', ltype: 'facetLtype', has: 'facetHas' }[key];
    const det = el('details', { class: 'facet', open: key !== 'place' || selected.length > 0 }, el('summary', {}, S[nameKey] ?? key), ul);
    if (entries.length > limit) det.append(el('button', { type: 'button', class: 'link-button', onclick: () => (expanded.add(key), render()) }, `${S.showMore} (${entries.length - limit})`));
    else if (expanded.has(key) && entries.length > 8) det.append(el('button', { type: 'button', class: 'link-button', onclick: () => (expanded.delete(key), render()) }, S.showLess ?? ''));
    return det;
  }

  /** Removable chips for every active filter (instant feedback, prototype behaviour). */
  function chips()       {
    const out                = [];
    const chip = (text        , remove            ) => out.push(el('button', { type: 'button', class: 'chip', onclick: remove, 'aria-label': `${S.clearField}: ${text}` }, text, el('span', { html: XICON })));
    for (const k of FACET_KEYS) {
      if (k === 'type' && forcedType) continue;
      for (const v of state.facets[k]) {
        const l = idx.facets[k][v];
        chip(l ? label(l) : v, () => ((state.facets[k] = state.facets[k].filter((x) => x !== v)), apply()));
      }
    }
    if (state.from != null || state.to != null) chip(`${state.from ?? minY}–${state.to ?? maxY}`, () => ((state.from = null), (state.to = null), apply()));
    chipsEl.replaceChildren(...out);
  }

  function render()       {
    const eff = effective();
    const res = runQuery(idx.items, eff, lang);
    const visible = new Set(res.ids);
    const total = items.length;
    const view = state.view;
    viewBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
    cardsUl.hidden = view !== 'grid';
    rowsUl.hidden = view !== 'list';
    tlHost.hidden = view !== 'timeline';

    // grid: reuse the pre-rendered cards (reorder + hide)
    const frag = document.createDocumentFragment();
    for (const id of res.ids) {
      const c = cardById.get(id);
      if (c) (c.hidden = false), frag.append(c);
    }
    for (const [id, c] of cardById) if (!visible.has(id)) ((c.hidden = true), frag.append(c));
    cardsUl.append(frag);

    let shownCount = res.ids.length;
    if (view === 'list') {
      rowsUl.replaceChildren(
        ...res.ids.map((id) => {
          const it = itemById.get(id) ;
          const h = href(it.ty, it.sl);
          const kind = it.ty === 'artifact' ? S.artifactOne : it.ty === 'library' ? S.libraryOne : S.multimediaOne;
          return el('li', { class: 'row-item' }, el('a', { href: h }, el('span', { class: 'row-thumb' }, ...(it.im ? [el('img', { src: it.im, alt: '', loading: 'lazy', decoding: 'async' })] : [])), el('span', {}, el('span', { class: 'row-title' }, label(it.t)), el('span', { class: 'row-meta' }, [label(it.cr), it.se ? label(it.se) : '', kind].filter(Boolean).join(' · '))), el('span', { class: 'row-year' }, it.y == null ? '' : String(it.y))));
        }),
      );
    } else if (view === 'timeline') {
      const evs = timelineEvents(idx.entries, eff, forcedType);
      renderTimeline(tlHost, res.ids.map((id) => itemById.get(id) ), evs);
      shownCount += evs.length;
    }
    countEl.textContent = `${shownCount} ${S.resultsOf} ${total + (view === 'timeline' ? idx.entries.filter((e) => e.ty === 'event' && e.y != null).length : 0)} ${S.itemsWord}`;
    emptyEl.hidden = shownCount > 0;
    const n = activeCount(state) - (state.q ? 1 : 0);
    clearBtn.hidden = activeCount(state) === 0;
    countBadge.hidden = n === 0;
    countBadge.textContent = String(n);
    chips();

    const groups             = forcedType ? FACET_KEYS.filter((k) => k !== 'type' && (k !== 'ltype' || forcedType === 'library')) : FACET_KEYS;
    const open = new Map                 ();
    facetsBox.querySelectorAll                    ('details[data-k]').forEach((d) => open.set(d.dataset.k , d.open));
    facetsBox.replaceChildren(el('h2', { class: 'facets-title' }, S.years ?? ''), histogram(res.yearCounts));
    for (const k of groups) {
      const g = facetGroup(k, res.counts[k]                                );
      if (g) {
        g.dataset.k = k;
        if (open.has(k)) g.open = open.get(k) ;
        facetsBox.append(g);
      }
    }
  }

  let timer = 0;
  function apply(push = false)       {
    writeUrl(push);
    render();
  }

  qInput.addEventListener('input', () => {
    state.q = qInput.value;
    clearTimeout(timer);
    timer = window.setTimeout(() => apply(), 100);
  });
  sortSel.addEventListener('change', () => {
    state.sort = sortSel.value                       ;
    apply();
  });
  viewBtns.forEach((b) =>
    b.addEventListener('click', () => {
      state.view = b.dataset.view           ;
      apply();
    }),
  );
  clearBtn.addEventListener('click', () => {
    const view = state.view;
    state = emptyState();
    state.view = view;
    qInput.value = '';
    sortSel.value = 'relevance';
    apply();
  });
  toggleBtn.addEventListener('click', () => {
    const open = root.classList.toggle('filters-open');
    toggleBtn.setAttribute('aria-expanded', String(open));
  });
  window.addEventListener('popstate', () => {
    readUrl();
    qInput.value = state.q;
    sortSel.value = state.sort;
    syncSwitch();
    render();
  });

  readUrl();
  qInput.value = state.q;
  sortSel.value = state.sort;
  render();
}

const ex = $             ('[data-explorer]');
if (ex) void explorer(ex);

// highlight the decade being read on the static timeline page
(function spy() {
  const links = $$                   ('.tl-jump a');
  if (!links.length || !('IntersectionObserver' in window)) return;
  const byId = new Map(links.map((a) => [a.getAttribute('href')?.slice(1) ?? '', a]));
  const io = new IntersectionObserver(
    (es) => {
      for (const e of es) if (e.isIntersecting) links.forEach((a) => a.classList.toggle('is-active', a === byId.get(e.target.id)));
    },
    { rootMargin: '-20% 0px -70% 0px' },
  );
  $$('.tl-decade').forEach((s) => io.observe(s));
})();
