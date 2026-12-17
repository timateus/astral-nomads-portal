// «Полотно» (/canvas): every published work on one <canvas>, laid out by place (map), links (artists / collections /
// sources), year (time) or colour, with animated moves between layouts. The layouts follow the owner's Gorny Gigant
// prototype (js/pages/art.js). Data: canvas.json (site/lib/canvas.ts). State in the URL: ?m=map|links|time|color,
// &g=author|collection|source (links), &w=<work id> (open work). No dependencies; thumbnails load lazily, only for
// tiles big enough on screen; until then a tile shows its colour (precomputed, the media host has no CORS).

                             
                                               
                                                
                                                                                                                                   
                                                                                                                                                                                                                                                                                              
                                                                                                                                                                                                                                   
                                                                                                                 
                                                     
                
                                                                                                        
                                                                                    
                                                                                                              
                                                                                                         
                                 
 
                                                                                                              

const root = document.querySelector             ('[data-canvas]');
if (root) start(root);

function start(box             )       {
  const body = document.body;
  const lang = body.dataset.lang === 'en' ? 'en' : 'ru';
  const li = lang === 'ru' ? 0 : 1;
  const BASE = body.dataset.base ?? '';
  const S                         = JSON.parse(document.getElementById('canvas-i18n')?.textContent ?? '{}');
  const L = (p                  )         => (p ? p[li] || p[1 - li] || '' : '');
  const pageHref = (p        )         => `${BASE}${lang === 'en' ? '/en' : ''}${p}`;
  const calm = ()          => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v        , a        , b        )         => Math.min(b, Math.max(a, v));
  const lerp = (a        , b        , t        )         => a + (b - a) * t;
  const FONT = 'Rubik, system-ui, sans-serif';

  const cv = box.querySelector('canvas') ;
  const g = cv.getContext('2d') ;
  const card = box.querySelector             ('.cv-card') ;
  const live = box.querySelector             ('[data-cv-live]') ;
  const status = box.querySelector             ('[data-cv-status]') ;
  const groupsBar = box.querySelector             ('.cv-groups') ;
  const countEl = box.querySelector             ('.cv-count');
  const countText = countEl?.textContent ?? '';

  const MODES         = ['map', 'links', 'time', 'color'];
  const GROUPS          = ['author', 'collection', 'source'];
  const Q = new URLSearchParams(location.search);
  let mode       = MODES.includes(Q.get('m')        ) ? (Q.get('m')        ) : 'map';
  let group        = GROUPS.includes(Q.get('g')         ) ? (Q.get('g')         ) : 'author';

  let D              = null;
  let N         = [];
  let geo             = null;
  let geoAsked = false;
  let shapes                                                      = null;
  const CELL = 84, SZ = 78;
  let W = 0, H = 0, dpr = 1, cam = { x: 0, y: 0, k: 1 }, fitK = 1;
  let bounds                                          = null;
  let focus              = null, near         = [], slots = new Map                                ();
  let frect                                                        = null;
  let cursor              = null, hover              = null, hubOn                = null, hubHover                = null;
  let t0 = 0, dur = 0, raf = 0;
  let hubs        = [], titles                                        = [];

  // ---------- data ----------
  fetch(box.dataset.src ?? `${BASE}/canvas.json`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((d      ) => { D = d; init(); })
    .catch(() => { status.textContent = '—'; });

  function unb64(s        )           { const b = atob(s); const out           = []; for (let i = 0; i < b.length; i++) out.push(b.charCodeAt(i)); return out; }

  function init()       {
    const d = D ;
    const count = (f                        )                      => { const m = new Map                (); for (const it of d.items) for (const k of f(it)) m.set(k, (m.get(k) ?? 0) + 1); return m; };
    const ac = count((it) => it.a), cc = count((it) => (it.c ? [it.c] : [])), sc = count((it) => (it.s ? [it.s] : []));
    N = d.items.map((it, i) => {
      const col = it.col;
      const avg = col ? ([1, 3, 5].map((k) => parseInt(col.avg.slice(k, k + 2), 16))                            ) : null;
      return {
        it, key: it.id, title: L(it.t), by: L(it.by), date: L(it.d), href: pageHref(it.p), seed: i + 1, a: it.ar || 1,
        pos: {}, r: null, from: null, img: null, loaded: false, asked: false, streak: undefined,
        sig: col ? unb64(col.sig) : null, avg, hue: col?.hue ?? 0, chroma: col?.chroma ?? 0, light: col?.light ?? -1,
        about: {
          author: it.a.filter((a) => (ac.get(a) ?? 0) >= 2),
          collection: it.c && (cc.get(it.c) ?? 0) >= 2 ? [it.c] : [],
          source: it.s && (sc.get(it.s) ?? 0) >= 2 ? [it.s] : [],
        },
      };
    });
    status.hidden = true;
    paintButtons();
    const w = Q.get('w');
    size();
    const n = w ? N.find((x) => x.key === w) : null;
    if (n) open(n, false);
  }

  // ---------- pictures ----------
  let loading = 0;
  const queue         = [];
  function want(n      )       {
    if (n.asked || !n.it.th) return;
    n.asked = true; queue.push(n); pump();
  }
  function pump()       {
    while (loading < 8 && queue.length) {
      const n = queue.shift() ;
      loading++;
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => { loading--; n.img = img; n.loaded = true; if (!n.it.ar && img.naturalHeight) n.a = img.naturalWidth / img.naturalHeight; draw(); pump(); };
      img.onerror = () => { loading--; pump(); };
      img.src = n.it.th ;
    }
  }
  /** Colour mode: each column's pixels sorted dark → light (12 columns × 6 stops), stretched to 12 × 48 with smooth steps. */
  function streak(n      )                           {
    if (n.streak !== undefined) return n.streak;
    if (!n.it.col) return (n.streak = null);
    const v = unb64(n.it.col.streaks), cols = 12, stops = 6, h = 48;
    const c = document.createElement('canvas'); c.width = cols; c.height = h;
    const x = c.getContext('2d') ; const im = x.createImageData(cols, h);
    for (let cx = 0; cx < cols; cx++) for (let y = 0; y < h; y++) {
      const f = clamp((y / (h - 1)) * stops - 0.5, 0, stops - 1), s0 = Math.floor(f), s1 = Math.min(stops - 1, s0 + 1), k = f - s0;
      for (let ch = 0; ch < 3; ch++) im.data[(y * cols + cx) * 4 + ch] = lerp(v[(cx * stops + s0) * 3 + ch] , v[(cx * stops + s1) * 3 + ch] , k);
      im.data[(y * cols + cx) * 4 + 3] = 255;
    }
    // light at the top, dark at the bottom, as in the prototype
    x.putImageData(im, 0, 0);
    const out = document.createElement('canvas'); out.width = cols; out.height = h;
    const o = out.getContext('2d') ; o.translate(0, h); o.scale(1, -1); o.drawImage(c, 0, 0);
    return (n.streak = out);
  }

  // ---------- hubs (links) ----------
  function hubName(id        )         {
    const d = D ;
    if (id === 'o:') return S.cvOthers ?? '';
    if (group === 'author') return L(d.authors[id]);
    if (group === 'collection') return L(d.collections[id]);
    return L(d.sources[id]);
  }
  const aboutOf = (n      )           => (n.about[group].length ? n.about[group] : ['o:']);

  // ---------- layouts ----------
  function layoutLinks()                                   {
    const cnt = new Map                (); N.forEach((n) => { const k = aboutOf(n)[0] ; cnt.set(k, (cnt.get(k) ?? 0) + 1); });
    const ids = [...cnt.keys()].sort((a, b) => (a === 'o:' ? 1 : b === 'o:' ? -1 : cnt.get(b)  - cnt.get(a)  || hubName(a).localeCompare(hubName(b), lang)));
    const groups = ids.map((id) => N.filter((n) => aboutOf(n)[0] === id).sort((a, b) => (a.it.y ?? 9999) - (b.it.y ?? 9999)));
    const w = groups.map((a) => Math.max(a.length, 4) + 1.2), sum = w.reduce((s, x) => s + x, 0);
    let a0 = -Math.PI / 2, R = 0;
    hubs = ids.map((id, i) => {
      const span = (w[i]  / sum) * Math.PI * 2, mid = a0 + span / 2, items = groups[i] ;
      for (let k = 0, row = 0; k < items.length; row++) {
        const r = 330 + row * CELL * 1.02, cap = Math.max(1, Math.floor((span * r) / (CELL * 1.04))), n = Math.min(cap, items.length - k);
        for (let j = 0; j < n; j++) { const a = mid + (j - (n - 1) / 2) * Math.min(span / cap, (CELL * 1.35) / r) + (n === 1 && row % 2 ? span * 0.12 : 0); items[k++] .pos.links = [Math.cos(a) * r, Math.sin(a) * r]; }
        R = Math.max(R, r);
      }
      a0 += span;
      return { id, a: mid, x: Math.cos(mid) * 230, y: Math.sin(mid) * 230, tx: 0, ty: 0, n: items.length, name: hubName(id) };
    });
    return [-R - SZ, -R - SZ, R + SZ, R + SZ];
  }
  function layoutTime()                                   {
    const ys = [...new Set(N.map((n) => n.it.y))].sort((a, b) => (a ?? 99999) - (b ?? 99999));
    const eras = ys.map((y) => ({ t: y === null ? S.undated ?? '' : String(y), items: N.filter((n) => n.it.y === y), cols: 0, w: 0, h: 0 }));
    eras.forEach((b) => { b.cols = Math.max(3, Math.ceil(Math.sqrt(b.items.length))); b.w = b.cols * CELL; b.h = Math.ceil(b.items.length / b.cols) * CELL + 46; });
    const area = eras.reduce((s, b) => s + (b.w + 70) * (b.h + 60), 0), maxW = Math.max(Math.max(...eras.map((b) => b.w)), Math.sqrt(area * (W / H || 1.4)) * 1.1);
    let x = 0, y = 0, rowH = 0, X = 0; titles = [];
    eras.forEach((b) => {
      if (x && x + b.w > maxW) { x = 0; y += rowH + 60; rowH = 0; }
      titles.push({ x, y: y + 18, t: b.t });
      b.items.forEach((n, i) => (n.pos.time = [x + ((i % b.cols) + 0.5) * CELL, y + 46 + (Math.floor(i / b.cols) + 0.5) * CELL]));
      x += b.w + 70; rowH = Math.max(rowH, b.h); X = Math.max(X, x - 70);
    });
    return [0, 0, X, y + rowH];
  }
  function layoutColor()                                   {
    const key = (n      )         => (n.sig ? (n.chroma < 18 ? n.light - 1000 : (n.hue + 30) % 360) : 1500);
    const a = [...N].sort((p, q) => key(p) - key(q));
    const rows = Math.max(4, Math.round(Math.sqrt(a.length / (W / H || 1.4)))), cols = Math.ceil(a.length / rows);
    for (let c = 0; c < cols; c++) a.slice(c * rows, (c + 1) * rows).sort((p, q) => q.light - p.light).forEach((n, r) => (n.pos.color = [(c + 0.5) * CELL, (r + 0.5) * CELL]));
    return [0, 0, cols * CELL, rows * CELL];
  }
  // map: places stand where they are; their works gather in rings around them; crowded clusters are pushed apart and a
  // dashed line leads back to the real point. Places west of the Caspian (Moscow, Europe) are pinned to its eastern shore.
  const NOWHERE = 'none:';
  function proj(ll                  )                   {
    const G = geo ?? { LON0: 46, LAT0: 57, KX: 71, KY: 100 };
    return [(Math.max(ll[0], 50) - G.LON0) * G.KX, (G.LAT0 - clamp(ll[1], 36, 56)) * G.KY];
  }
  function layoutMap()                                   {
    const d = D ;
    const ids = [...new Set(N.map((n) => n.it.pl ?? NOWHERE))];
    const list = ids.map((id) => ({ id, at: id === NOWHERE ? proj([56, 36]) : proj(d.places[id] .ll) }));
    const step = CELL * 1.06;
    const cl = list.map((p) => {
      const items = N.filter((n) => (n.it.pl ?? NOWHERE) === p.id).sort((a, b) => (a.it.y ?? 9999) - (b.it.y ?? 9999)), rings                                 = [];
      let r = 92, k = 0;
      while (k < items.length) { const cap = Math.max(1, Math.floor((Math.PI * 2 * r) / step)), n = Math.min(cap, items.length - k); rings.push({ r, items: items.slice(k, k + n) }); k += n; r += step * 0.98; }
      return { id: p.id, rings, R: (rings.length ? rings[rings.length - 1] .r : 40) + SZ / 2, t: p.at, x: p.at[0], y: p.at[1], n: items.length };
    });
    for (let it = 0; it < 500; it++) {
      for (let i = 0; i < cl.length; i++) for (let j = i + 1; j < cl.length; j++) {
        const a = cl[i] , b = cl[j] ; const dx = b.x - a.x, dy = b.y - a.y; const dd = Math.hypot(dx, dy) || 0.01, need = a.R + b.R + 36;
        if (dd < need) { const m = (need - dd) / 2 / dd; a.x -= dx * m; a.y -= dy * m; b.x += dx * m; b.y += dy * m; }
      }
      cl.forEach((c) => { c.x += (c.t[0] - c.x) * 0.01; c.y += (c.t[1] - c.y) * 0.01; });
    }
    cl.forEach((c) => c.rings.forEach(({ r, items }) => items.forEach((n, j) => { const a = -Math.PI / 2 + (j / items.length) * Math.PI * 2 + r * 0.013; n.pos.map = [c.x + Math.cos(a) * r, c.y + Math.sin(a) * r]; })));
    hubs = cl.map((c) => ({ id: c.id, name: c.id === NOWHERE ? S.cvNoPlace ?? '' : L(d.places[c.id] .n), x: c.x, y: c.y, tx: c.t[0], ty: c.t[1], n: c.n, a: 0 }));
    return [Math.min(...cl.map((c) => c.x - c.R)), Math.min(...cl.map((c) => c.y - c.R)), Math.max(...cl.map((c) => c.x + c.R)), Math.max(...cl.map((c) => c.y + c.R))];
  }
  function relayout()       {
    if (mode === 'map' && !geo) loadGeo();
    bounds = mode === 'links' ? layoutLinks() : mode === 'time' ? layoutTime() : mode === 'color' ? layoutColor() : layoutMap();
  }
  function loadGeo()       {
    if (geoAsked || !D) return;
    geoAsked = true;
    fetch(D.geo).then((r) => r.json()).then((x     ) => { geo = x; shapes = { land: new Path2D(x.land), lakes: new Path2D(x.lakes), riv: new Path2D(x.rivers) }; draw(); }).catch(() => {});
  }

  // ---------- camera ----------
  const sx = (x        )         => (x - cam.x) * cam.k + W / 2, sy = (y        )         => (y - cam.y) * cam.k + H / 2;
  const wx = (x        )         => (x - W / 2) / cam.k + cam.x, wy = (y        )         => (y - H / 2) / cam.k + cam.y;
  const barH = ()         => (W < 700 ? (mode === 'links' ? 92 : 56) : 64);
  /** Free space above the works: below the view tabs («Обзор / Хронология / Полотно»), measured, since they wrap lower on a phone. */
  const topH = ()         => {
    const v = box.querySelector             ('.cv-views');
    return v ? Math.max(30, Math.ceil(v.getBoundingClientRect().bottom - box.getBoundingClientRect().top) + 8) : 30;
  };
  function fit()       {
    const [x0, y0, x1, y1] = bounds ;
    const top = topH(), bot = barH();
    fitK = Math.min((W - 24) / (x1 - x0), (H - top - bot) / (y1 - y0));
    cam = { k: fitK, x: (x0 + x1) / 2, y: (y0 + y1) / 2 + (bot - top) / 2 / fitK };
  }
  function zoom(f        , px = W / 2, py = H / 2)       {
    const x = wx(px), y = wy(py);
    cam.k = clamp(cam.k * f, fitK * 0.6, Math.max(6, fitK * 14));
    cam.x = x - (px - W / 2) / cam.k; cam.y = y - (py - H / 2) / cam.k; dur = 0; draw();
  }
  const clampCam = ()       => { const [x0, y0, x1, y1] = bounds ; cam.x = clamp(cam.x, x0, x1); cam.y = clamp(cam.y, y0, y1); };

  // ---------- where each tile is on screen: [x, y, w, h, alpha] ----------
  const sized = (n      , s        )                   => (n.a >= 1 ? [s, s / n.a] : [s * n.a, s]);
  const inHub = (n      , id        )          => (mode === 'map' ? (n.it.pl ?? NOWHERE) === id : aboutOf(n).includes(id));
  function target(n      )       {
    if (focus) { if (n === focus && frect) return [frect.x, frect.y, frect.w, frect.h, 1]; const s = slots.get(n); if (s) return [s[0], s[1], ...sized(n, s[2]), 1]; }
    const p = n.pos[mode] ?? [0, 0], [w, h] = sized(n, SZ * cam.k);
    return [sx(p[0]), sy(p[1]), w, h, focus ? 0.07 : hubOn && !inHub(n, hubOn) ? 0.1 : 1];
  }
  function move(ms = 650)       { N.forEach((n) => (n.from = n.r ? (n.r.slice()        ) : target(n))); t0 = performance.now(); dur = calm() ? 0 : ms; draw(); }
  const draw = ()       => { if (!raf) raf = requestAnimationFrame(paint); };

  function paint(now        )       {
    raf = 0;
    if (!bounds || !W) return;
    let k = dur ? clamp((now - t0) / dur, 0, 1) : 1;
    if (k >= 1) dur = 0;
    k = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
    N.forEach((n) => { const t = target(n); n.r = k < 1 && n.from ? (t.map((x, i) => lerp(n.from [i] , x, k))        ) : t; });
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.globalAlpha = 1; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    if (mode === 'links' && !focus) lines(k);
    if (mode === 'map') mapUnder(k);
    if (mode === 'time' && !focus) {
      const fs = clamp(30 * cam.k, 11, 30); g.fillStyle = '#000'; g.globalAlpha = k; g.font = `500 ${fs}px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      titles.forEach((t) => g.fillText(t.t, sx(t.x), sy(t.y)));
    }
    const top = new Set(focus ? [focus, ...near] : []);
    N.forEach((n) => { if (!top.has(n) && n !== hover) tile(n); });
    if (focus) {
      g.globalAlpha = 0.45 * k; g.strokeStyle = '#000'; g.lineWidth = 1; g.setLineDash([3, 5]); g.beginPath();
      near.forEach((n) => { g.moveTo(focus .r [0], focus .r [1]); g.lineTo(n.r [0], n.r [1]); }); g.stroke(); g.setLineDash([]);
      near.forEach((n) => { if (n !== hover) tile(n); });
      if (!card.classList.contains('on')) tile(focus);
      if (k >= 1) card.classList.add('on');
    }
    if (mode === 'map') mapNames(k);
    const h = hover || cursor;
    if (h && h !== focus && h.r) {
      tile(h, 1.12); const [x, y, , hh] = h.r;
      g.globalAlpha = 1; g.font = `14px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      const label = h.title.length > 70 ? h.title.slice(0, 68) + '…' : h.title;
      const tw = g.measureText(label).width + 12, tx = clamp(x, tw / 2 + 4, W - tw / 2 - 4), ty = clamp(y + hh * 0.56 + 15, 12, H - 12);
      g.fillStyle = '#000'; g.fillRect(tx - tw / 2, ty - 11, tw, 22); g.fillStyle = '#fff'; g.fillText(label, tx, ty);
    }
    if (dur) draw();
  }
  // background: countries, lakes, rivers — in the same units as the places
  function mapUnder(k        )       {
    if (geo && shapes) {
      const m = cam.k, tx = -cam.x * cam.k + W / 2, ty = -cam.y * cam.k + H / 2;
      g.save(); g.setTransform(dpr * m, 0, 0, dpr * m, dpr * tx, dpr * ty); g.lineCap = 'round'; g.lineJoin = 'round';
      g.globalAlpha = k * (focus ? 0.5 : 1); g.fillStyle = '#f3f3f3'; g.fill(shapes.land); g.strokeStyle = '#d0d0d0'; g.lineWidth = 1.4 / m; g.stroke(shapes.land);
      g.fillStyle = '#fff'; g.fill(shapes.lakes); g.strokeStyle = '#c8c8c8'; g.lineWidth = 1.2 / m; g.stroke(shapes.lakes);
      g.strokeStyle = '#cfcfcf'; g.lineWidth = 1.8 / m; g.setLineDash([8 / m, 4 / m]); g.stroke(shapes.riv); g.setLineDash([]);
      g.restore();
    }
    if (focus) return;
    const r = clamp(13 * cam.k, 5, 22), hot = hubOn || hubHover || ((hover || cursor) ? (hover || cursor) .it.pl ?? NOWHERE : null);
    hubs.forEach((h) => {
      const x = sx(h.x), y = sy(h.y), px = sx(h.tx), py = sy(h.ty);
      g.globalAlpha = (hubOn && h.id !== hubOn ? 0.3 : 1) * k; g.strokeStyle = '#000'; g.fillStyle = '#000';
      if (h.id !== NOWHERE && Math.hypot(x - px, y - py) > 6) { g.globalAlpha *= 0.5; g.lineWidth = 1; g.setLineDash([2, 4]); g.beginPath(); g.moveTo(x, y); g.lineTo(px, py); g.stroke(); g.setLineDash([]); g.globalAlpha *= 2; g.beginPath(); g.arc(px, py, 3.5, 0, 7); g.fill(); }
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = h.id === hot ? '#000' : '#fff'; g.fill(); g.lineWidth = 1.5; g.stroke();
    });
  }
  function mapNames(k        )       {
    if (focus || !hubs.length) return;
    const r = clamp(13 * cam.k, 5, 22), fs = clamp(21 * cam.k, 11, 24);
    g.font = `500 ${fs}px ${FONT}`; g.textBaseline = 'middle'; g.textAlign = 'left'; g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = '#fff'; g.fillStyle = '#000';
    hubs.forEach((h) => { g.globalAlpha = (hubOn && h.id !== hubOn ? 0.3 : 1) * k; const t = `${h.name} ${h.n}`; g.strokeText(t, sx(h.x) + r + 7, sy(h.y)); g.fillText(t, sx(h.x) + r + 7, sy(h.y)); });
  }
  // links: from each work an arc to every hub (artist / collection / source) it belongs to
  function lines(k        )       {
    const at = new Map(hubs.map((h) => [h.id, h])); g.lineWidth = 1;
    const link = (n      , h     )       => { const [x, y] = n.r , hx = sx(h.x), hy = sy(h.y), c = [sx(Math.cos(h.a) * 300), sy(Math.sin(h.a) * 300)]         ; g.moveTo(hx, hy); g.quadraticCurveTo(c[0], c[1], x, y); };
    const hv = hover || cursor;
    const hot = hubOn || hubHover || (hv ? aboutOf(hv)[0]  : null);
    g.strokeStyle = '#000'; g.globalAlpha = 0.2 * k; g.beginPath();
    N.forEach((n) => { if (n.r) aboutOf(n).forEach((id) => { const h = at.get(id); if (h && id !== hot && id !== 'o:') link(n, h); }); }); g.stroke();
    if (hot && at.has(hot)) { g.globalAlpha = 0.7 * k; g.beginPath(); N.forEach((n) => { if (n.r && aboutOf(n).includes(hot)) link(n, at.get(hot) ); }); g.stroke(); }
    const r = clamp(13 * cam.k, 5, 24), fs = clamp(21 * cam.k, 11, 26);
    g.font = `500 ${fs}px ${FONT}`; g.textBaseline = 'middle';
    hubs.forEach((h) => {
      g.globalAlpha = (hubOn && h.id !== hubOn ? 0.35 : 1) * k;
      g.beginPath(); g.arc(sx(h.x), sy(h.y), r, 0, 7); g.fillStyle = h.id === hot ? '#000' : '#fff'; g.fill(); g.strokeStyle = '#000'; g.lineWidth = 1.5; g.stroke();
      // a name is shown when it fits between its hub and the centre (or its hub is the one in focus)
      if (h.id !== hot && g.measureText(h.name).width > 220 * cam.k) return;
      const left = Math.cos(h.a) < 0;
      g.save(); g.translate(sx(h.x), sy(h.y)); g.rotate(left ? h.a + Math.PI : h.a); g.textAlign = left ? 'left' : 'right';
      g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = '#fff'; g.strokeText(h.name, left ? r + 7 : -r - 7, 0);
      g.fillStyle = '#000'; g.fillText(h.name, left ? r + 7 : -r - 7, 0); g.restore();
    });
    g.lineWidth = 1;
  }
  function tile(n      , grow = 1)       {
    if (!n.r) return;
    let [x, y, w, h, a] = n.r; w *= grow; h *= grow;
    if (x + w / 2 < 0 || x - w / 2 > W || y + h / 2 < 0 || y - h / 2 > H || a <= 0.01) return;
    g.globalAlpha = a; const l = x - w / 2, t = y - h / 2;
    const plain = mode === 'color' && !focus && n !== hover && n !== cursor;
    const st = plain ? streak(n) : null;
    if (st) { g.imageSmoothingEnabled = false; g.drawImage(st, l, t, w, h); g.imageSmoothingEnabled = true; }
    else if (n.loaded && n.img) g.drawImage(n.img, l, t, w, h);
    else { g.fillStyle = n.it.col?.avg ?? '#f2f2f2'; g.fillRect(l, t, w, h); }
    if (!n.loaded && Math.max(w, h) >= 12) want(n);
    if (n === cursor && n !== focus) { g.fillStyle = '#000'; g.fillRect(l, t + h + 3, w, 3); }
  }

  // ---------- open work ----------
  function score(f      , n      )         {
    let shared = 0;
    for (const gk of GROUPS) shared += n.about[gk].filter((p) => f.about[gk].includes(p)).length;
    const yr = f.it.y !== null && n.it.y !== null && Math.abs(n.it.y - f.it.y) <= 1 ? 1 : 0, pl = f.it.pl && n.it.pl === f.it.pl ? 1 : 0;
    let s = 200 - shared * 60 - yr * 8 - pl * 12;
    if (f.sig && n.sig && f.avg && n.avg) {
      let q = 0; for (let i = 0; i < 48; i++) q += (f.sig[i]  - n.sig[i] ) ** 2;
      s = Math.sqrt(q / 48) + Math.hypot(...f.avg.map((x, i) => x - n.avg [i] )) * 0.35 + s - 100;
    }
    return s;
  }
  function rng(seed        )               { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
  function frame()       {
    const f = focus ;
    const narrow = W < 700, info = narrow ? 120 : 128;
    const maxW = narrow ? W * 0.8 : Math.min(W * 0.44, 720), maxH = Math.max(120, (H - info) * (narrow ? 0.58 : 0.72));
    const w = Math.min(maxW, maxH * f.a, 560), h = w / f.a, cw = Math.max(w, Math.min(narrow ? W * 0.86 : 380, W - 24));
    const top = Math.max(8, (H - 44 - h - info) / 2);
    frect = { x: W / 2, y: top + h / 2, w, h };
    const cell = clamp(Math.min(W, H) * 0.15, 54, 128), gap = cell * 0.12, step = cell + gap;
    const cols = Math.max(1, Math.floor((W - 8) / step)), rows = Math.max(1, Math.floor((H - 52) / step));
    const ox = (W - cols * step) / 2 + step / 2, oy = 4 + (H - 52 - rows * step) / 2 + step / 2;
    const hole = (x        , y        )          => Math.abs(x - W / 2) < cw / 2 + cell / 2 + 4 && y > top - cell / 2 - 4 && y < top + h + info + cell / 2;
    const free                                     = [];
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { const x = ox + i * step, y = oy + j * step; if (!hole(x, y)) free.push([x, y, cell, Math.hypot((x - W / 2) / W, (y - (top + h / 2)) / H)]); }
    free.sort((p, q) => p[3] - q[3]);
    const ranked = N.filter((n) => n !== f).map((n) => [score(f, n), n]         ).sort((p, q) => p[0] - q[0]);
    near = ranked.slice(0, Math.min(free.length, narrow ? 18 : 22)).map((x) => x[1]);
    const r = rng(f.seed);
    slots = new Map(near.map((n, i) => [n, [free[i] [0] + (r() - 0.5) * gap, free[i] [1] + (r() - 0.5) * gap, cell * (1 - (i / near.length) * 0.22)]]));
    near.forEach(want);
    Object.assign(card.style, { left: (W - cw) / 2 + 'px', top: top + 'px', width: cw + 'px' });
    card.style.setProperty('--mw', w + 'px'); card.style.setProperty('--mh', h + 'px');
  }
  function el(tag        , cls        , text         )              { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function open(n      , push = true)       {
    focus = n; cursor = null; hover = null; hubOn = null;
    card.className = 'cv-card'; card.hidden = false; frame();
    card.replaceChildren();
    const media = el('a', 'cv-media')                     ; media.href = n.href;
    if (n.it.big || n.it.th) { const img = document.createElement('img'); img.alt = n.title; img.src = n.it.big ?? n.it.th ; if (n.it.col) img.style.background = n.it.col.avg; media.append(img); }
    const info = el('div', 'cv-info');
    const line = el('div', 'cv-line');
    const tl = el('a', 'cv-title', n.title)                     ; tl.href = n.href;
    const x = el('button', 'cv-x'); x.setAttribute('aria-label', S.close ?? 'Close'); x.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m5 5 14 14M19 5 5 19"/></svg>';
    x.onclick = () => close();
    line.append(tl, x);
    const place = n.it.pl ? L(D .places[n.it.pl]?.n) : '';
    const meta = [n.date, place].filter(Boolean).join(' · ');
    info.append(line);
    if (n.by) info.append(el('p', 'cv-by', n.by));
    if (meta) info.append(el('span', 'cv-meta', meta));
    if (n.it.pw === 'country' || n.it.pw === 'author') info.append(el('span', 'cv-why', n.it.pw === 'country' ? S.cvWhyCountry : S.cvWhyAuthor));
    const go = el('a', 'cv-go', `${S.cvOpen ?? ''} →`)                     ; go.href = n.href;
    info.append(go);
    card.append(media, info);
    live.textContent = n.title;
    if (push) setUrl();
    move();
  }
  function close()       {
    if (!focus) return;
    const was = focus; focus = null; near = []; slots.clear(); card.hidden = true; card.className = 'cv-card'; card.replaceChildren();
    cursor = was; setUrl(); move(); cv.focus({ preventScroll: true });
  }

  // ---------- modes and URL ----------
  function setUrl()       {
    const p = new URLSearchParams(location.search);
    p.set('m', mode);
    if (mode === 'links') p.set('g', group); else p.delete('g');
    if (focus) p.set('w', focus.key); else p.delete('w');
    history.replaceState(null, '', `${location.pathname}?${p}`);
  }
  function paintButtons()       {
    box.querySelectorAll                   ('[data-m]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.m === mode)));
    box.querySelectorAll                   ('[data-g]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.g === group)));
    groupsBar.hidden = mode !== 'links';
    box.dataset.mode = mode;
  }
  function setMode(m      , g2        = group)       {
    if (!D || (m === mode && g2 === group)) return;
    mode = m; group = g2; paintButtons(); if (focus) close();
    if (countEl) countEl.textContent = countText;
    hubOn = null; cursor = null; relayout(); fit(); move(900); setUrl();
  }
  box.querySelectorAll                   ('[data-m]').forEach((b) => (b.onclick = () => setMode(b.dataset.m        )));
  box.querySelectorAll                   ('[data-g]').forEach((b) => (b.onclick = () => setMode(mode, b.dataset.g         )));
  box.querySelectorAll                   ('[data-zoom]').forEach((b) => (b.onclick = () => {
    if (!bounds || focus) return;
    if (b.dataset.zoom === 'fit') { hubOn = null; move(); fit(); draw(); } else zoom(b.dataset.zoom === 'in' ? 1.4 : 1 / 1.4);
  }));

  // ---------- mouse and finger ----------
  const at = (e                                      )                   => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function hit([x, y]                  , pad = 0)              {
    const pool = focus ? near : N; let best              = null, bd = 1e9;
    for (const n of pool) { if (!n.r) continue; const [cx, cy, w, h] = n.r, dx = Math.abs(x - cx), dy = Math.abs(y - cy); if (dx <= w / 2 + pad && dy <= h / 2 + pad && Math.hypot(dx, dy) <= bd) { bd = Math.hypot(dx, dy); best = n; } }
    return best;
  }
  const hubAt = ([x, y]                  )             => ((mode === 'map' || mode === 'links') && !focus ? hubs.find((h) => Math.hypot(x - sx(h.x), y - sy(h.y)) < Math.max(18, 20 * cam.k)) ?? null : null);
  function pickHub(id        )       {
    hubOn = hubOn === id ? null : id;
    if (hubOn) {
      const pts = N.filter((n) => inHub(n, hubOn )).map((n) => n.pos[mode] ).concat(hubs.filter((h) => h.id === hubOn).map((h) => [h.x, h.y]                    ));
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), x0 = Math.min(...xs) - SZ, x1 = Math.max(...xs) + SZ, y0 = Math.min(...ys) - SZ, y1 = Math.max(...ys) + SZ;
      const top = topH(), bot = barH(), k = Math.min(W / (x1 - x0), (H - top - bot) / (y1 - y0), fitK * 4);
      move(); cam = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 + (bot - top) / 2 / k, k };
      const h = hubs.find((x) => x.id === hubOn);
      live.textContent = h?.name ?? '';
      if (countEl) countEl.textContent = h ? `${h.name} · ${h.n}` : countText;
    } else { move(); fit(); if (countEl) countEl.textContent = countText; }
    draw();
  }
  const P = new Map                          (); let startPt                   = [0, 0], dragged = false, pd = 0;
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); P.set(e.pointerId, at(e)); if (P.size === 1) { startPt = at(e); dragged = false; } pd = 0; cv.focus({ preventScroll: true }); });
  cv.addEventListener('pointermove', (e) => {
    const p = at(e), q = P.get(e.pointerId);
    if (!q) {
      if (e.pointerType !== 'mouse') return;
      const h = hit(p), hb = h ? null : hubAt(p);
      cv.style.cursor = h || hb ? 'pointer' : focus ? 'default' : 'grab';
      if ((hb?.id ?? null) !== hubHover) { hubHover = hb?.id ?? null; draw(); }
      if (h !== hover) { hover = h; if (h) { cursor = null; want(h); } draw(); }
      return;
    }
    P.set(e.pointerId, p);
    if (P.size === 2) { const [a, b] = [...P.values()]                                        , d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pd && !focus) zoom(d / pd, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pd = d; dragged = true; return; }
    if (!dragged && Math.hypot(p[0] - startPt[0], p[1] - startPt[1]) < 7) return;
    dragged = true; hover = null; if (focus || !bounds) return;
    cv.style.cursor = 'grabbing'; cam.x -= (p[0] - q[0]) / cam.k; cam.y -= (p[1] - q[1]) / cam.k; clampCam(); dur = 0; draw();
  });
  const up = (e              )       => {
    const had = P.delete(e.pointerId); pd = 0;
    if (!had || P.size || dragged || e.type === 'pointercancel') return;
    const p = at(e), n = hit(p, e.pointerType === 'mouse' ? 0 : 6);
    if (n) return open(n);
    if (focus) return close();
    const h = hubAt(p); if (h) return pickHub(h.id);
    if (hubOn) pickHub(hubOn);
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { if (hover || hubHover) { hover = null; hubHover = null; draw(); } });
  cv.addEventListener('wheel', (e) => { e.preventDefault(); if (focus || !bounds) return; const [x, y] = at(e); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0018)), x, y); }, { passive: false });
  cv.addEventListener('dblclick', (e) => { if (bounds && !focus && !hit(at(e)) && !hubAt(at(e))) { move(); fit(); draw(); } });
  const DIR                                   = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  function stepTo(d                  )       {
    const pool = focus ? near : N, from = cursor?.r || (focus ? focus.r  : [W / 2, H / 2]); let best              = null, bs = 1e9;
    for (const n of pool) {
      if (n === cursor || !n.r) continue;
      const dx = n.r[0] - from[0] , dy = n.r[1] - from[1] , along = dx * d[0] + dy * d[1], across = Math.abs(dx * d[1] - dy * d[0]);
      if (along <= 1 && cursor) continue;
      const s = cursor ? along + across * 2.2 : Math.hypot(dx, dy); if (s < bs) { bs = s; best = n; }
    }
    if (!best) return;
    cursor = best; hover = null; live.textContent = best.title; want(best);
    if (!focus && best.r) { const [x, y] = best.r; if (x < 40 || x > W - 40 || y < 40 || y > H - 70) { move(300); const p = best.pos[mode] ; cam.x = p[0]; cam.y = p[1]; } }
    draw();
  }
  cv.addEventListener('keydown', (e) => {
    const k = e.key, d = DIR[k];
    if (d) { e.preventDefault(); stepTo(d); }
    else if (k === 'Enter' && cursor) { e.preventDefault(); open(cursor); }
    else if (k === 'Escape') { if (focus) close(); else if (hubOn) pickHub(hubOn); }
    else if (k === '+' || k === '=') { if (!focus) zoom(1.3); } else if (k === '-') { if (!focus) zoom(1 / 1.3); }
    else if (/^[1-4]$/.test(k)) setMode(MODES[+k - 1] );
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && focus && document.activeElement !== cv) close(); });

  // ---------- size ----------
  function size()       {
    const r = box.getBoundingClientRect(); if (!r.width || !D) return;
    const first = !W; W = r.width; H = r.height; dpr = devicePixelRatio || 1;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    relayout(); if (first || !focus) fit(); if (focus) frame(); move(0);
  }
  new ResizeObserver(size).observe(box);
}
