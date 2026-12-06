/* ==========================================================================
   HashPrice Studio — Lógica de interfaz
   Depende de: calc.js (motor de cálculo), preload.js (puente api)
   ========================================================================== */
(function () {
  'use strict';

  /* ---------------------------------------------------------------- */
  /* Utilidades                                                        */
  /* ---------------------------------------------------------------- */
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const fnumCache = {};

  window.addEventListener('error', (e) => {
    console.error('[app] ' + e.message + '\n' + ((e.error && e.error.stack) || ''));
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason || {};
    console.error('[app:promise] ' + (r.message || r) + '\n' + (r.stack || ''));
  });

  function fnum(v, dec) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    const d = dec === undefined ? 2 : dec;
    if (!fnumCache[d]) {
      fnumCache[d] = new Intl.NumberFormat('es-VE', {
        minimumFractionDigits: d,
        maximumFractionDigits: d
      });
    }
    return fnumCache[d].format(v);
  }

  function usd(v, dec) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return (v < 0 ? '-$' : '$') + fnum(Math.abs(v), dec === undefined ? 2 : dec);
  }

  function usdSmart(v) {
    if (!isFinite(v)) return '—';
    const a = Math.abs(v);
    if (a >= 1000) return usd(v, 0);
    if (a >= 10) return usd(v, 2);
    return usd(v, 4);
  }

  function btc(v) {
    if (!isFinite(v)) return '—';
    const a = Math.abs(v);
    const d = a >= 1 ? 4 : a >= 0.01 ? 6 : 8;
    return fnum(v, d) + ' BTC';
  }

  function pct(v, dec) {
    if (!isFinite(v)) return '—';
    return fnum(v, dec === undefined ? 1 : dec) + '%';
  }

  function signed(v, dec) {
    return (v > 0 ? '+' : '') + fnum(v, dec);
  }

  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  const dateShort = (d) => d.toLocaleDateString('es', { day: '2-digit', month: 'short' });
  const dateLong = (d) => d.toLocaleDateString('es', { day: '2-digit', month: 'short', year: 'numeric' });
  const numOr = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
  const norm = (s) => String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9+ ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  /* ---------------------------------------------------------------- */
  /* Estado                                                            */
  /* ---------------------------------------------------------------- */
  const BRANDS = [
    { key: 'bitmain', label: 'Bitmain', sub: 'Antminer' },
    { key: 'canaan', label: 'Avalon', sub: 'Canaan' },
    { key: 'microbt', label: 'Whatsminer', sub: 'MicroBT' }
  ];

  const S = {
    view: 'panel',
    brand: 'bitmain',
    search: '',
    only85: true,
    loading: false,
    lastUpdate: 0,
    errors: [],
    meta: null,
    catalog: [],
    selected: null,
    settings: {
      mode: 'rigs', selectedSlug: '', count: 1, manualTH: 100, energy: 0.05,
      poolFee: 1, capexPerTH: 0, otherDay: 0, revenueSource: 'difficulty',
      diffGrowth: 0, priceGrowth: 0, showAllModels: false, refreshSec: 60,
      capexSource: 'manual', scanMinutes: 30, smartPick: true, dismissed: []
    },
    data: {
      overview: null, hashprice: [], difficulty: [], hashrate: [], price: [], adj: [],
      roi: {}, priceIndex: [], priceSnapLast: null, priceSnapPrev: null
    },
    market: {
      items: [], sources: [], ts: 0, loading: false, error: null, fx: null,
      history: [], dropped: 0, smartNote: '', venues: null
    },
    rigSort: 'hash',
    mktTab: 'vendidos',
    mktCountry: null,
    charts: {}
  };

  /* ---------------------------------------------------------------- */
  /* Capa de datos                                                     */
  /* ---------------------------------------------------------------- */
  const EP = {
    overview: '/hi-api/hashrateindex/network/overview',
    hashprice: '/hi-api/hashrateindex/hashprice?currency=USD&hashunit=THS&span=3M',
    difficulty: '/hi-api/hashrateindex/network/difficulty?span=1Y',
    hashrate: '/hi-api/hashrateindex/network/hashrate?sma=7D&span=1Y',
    price: '/hi-api/hashrateindex/coin/bitcoin/price?span=1M',
    models: '/hi-api/hashrateindex/asic/models',
    roi: '/hi-api/hashrateindex/asic/roi?currency=USD',
    adj: '/hi-api/hashrateindex/network/difficulty-adjustment',
    priceIndex: '/hi-api/hashrateindex/asic/price-index?currency=USD&span=1Y',
    priceSnap: '/hi-api/hashrateindex/asic/price-index?currency=USD&span=3M'
  };

  async function api(path) {
    if (!window.api) throw new Error('Puente de escritorio no disponible');
    const res = await window.api.get(path);
    if (!res || !res.ok) throw new Error((res && res.error) || 'respuesta inválida');
    const body = res.data || {};
    return body.data !== undefined ? body.data : body;
  }

  /** Normaliza una serie temporal a orden ascendente. */
  function series(rows, key, timeKey) {
    const out = [];
    (rows || []).forEach((r) => {
      const t = new Date(r[timeKey || 'timestamp']).getTime();
      const v = r[key];
      if (isFinite(t) && typeof v === 'number' && isFinite(v) && v !== null) out.push({ t: t, v: v });
    });
    out.sort((a, b) => a.t - b.t);
    // deduplicar timestamps
    const seen = new Set();
    return out.filter((p) => (seen.has(p.t) ? false : (seen.add(p.t), true)));
  }

  /** Serie del índice ASIC normalizada y ordenada de más antigua a más reciente. */
  function mapIndexRows(raw) {
    const rows = [];
    (raw || []).forEach((r) => {
      const t = new Date(r.timestamp || r.openTime).getTime();
      if (!isFinite(t)) return;
      rows.push({
        t: t,
        under14: numOr(r.under14),
        '14to19': numOr(r['14to19']),
        '19to25': numOr(r['19to25']),
        '25to38': numOr(r['25to38']),
        '38to68': numOr(r['38to68']),
        above68: numOr(r.above68),
        btc: numOr(r.close)
      });
    });
    rows.sort((a, b) => a.t - b.t);
    return rows;
  }

  async function loadAll(opts) {
    const silent = opts && opts.silent;
    if (!silent) setLive('Cargando datos…', '');
    const jobs = [
      ['overview', EP.overview],
      ['hashprice', EP.hashprice],
      ['difficulty', EP.difficulty],
      ['hashrate', EP.hashrate],
      ['price', EP.price],
      ['models', EP.models],
      ['roi', EP.roi],
      ['adj', EP.adj],
      ['priceIndex', EP.priceIndex],
      ['priceSnap', EP.priceSnap]
    ];
    const results = await Promise.allSettled(jobs.map((j) => api(j[1])));
    S.errors = [];
    const got = {};
    results.forEach((r, i) => {
      const name = jobs[i][0];
      if (r.status === 'fulfilled') got[name] = r.value;
      else S.errors.push(jobs[i][1].split('?')[0].replace('/hi-api/hashrateindex/', '') + ' — ' + r.reason.message);
    });

    if (got.overview) S.data.overview = got.overview;
    if (got.hashprice) S.data.hashprice = series(got.hashprice, 'price');
    if (got.difficulty) S.data.difficulty = series(got.difficulty, 'difficulty');
    if (got.hashrate) S.data.hashrate = series(got.hashrate, 'hashrate');
    if (got.price) S.data.price = series(got.price, 'closePrice', 'openTime');
    if (got.adj) {
      S.data.adj = (got.adj || [])
        .map((r) => ({ t: new Date(r.timestamp).getTime(), v: r.difficulty }))
        .filter((r) => isFinite(r.t) && isFinite(r.v))
        .sort((a, b) => b.t - a.t);
    }
    if (got.roi) {
      const map = {};
      (got.roi || []).forEach((r) => {
        if (r && r.slug && isFinite(r.capexPerTH) && r.capexPerTH > 0 && !map[r.slug]) map[r.slug] = r.capexPerTH;
      });
      S.data.roi = map;
    }
    if (got.priceIndex) {
      S.data.priceIndex = mapIndexRows(got.priceIndex);
    }
    if (got.priceSnap) {
      const snap = mapIndexRows(got.priceSnap);
      if (snap.length) {
        S.data.priceSnapLast = snap[snap.length - 1];
        S.data.priceSnapPrev = snap.length > 30 ? snap[snap.length - 31] : snap[0];
      }
    }
    if (got.models) {
      try {
        buildCatalog(got.models);
        fillRigSelect();
        renderBrandTabs();
        renderRigGrid();
      } catch (err) {
        console.error('[catálogo] ' + err.message);
      }
    }

    S.lastUpdate = Date.now();
    renderAll();
  }

  /* ---------------------------------------------------------------- */
  /* Catálogo de equipos                                               */
  /* ---------------------------------------------------------------- */
  function cleanName(model, brand) {
    let n = String(model || '');
    n = n.replace(/^(antminer|avalonminer|avalon|whatsminer|miner)\s+/i, '');
    if (brand === 'Canaan' && /^avalon/i.test(n)) n = n.replace(/^avalon\s*/i, '');
    return n.trim();
  }

  function buildCatalog(models) {
    const seen = new Set();
    const list = [];
    (models || []).forEach((m) => {
      const man = String(m.manufacturer || '').toLowerCase();
      const brand = BRANDS.filter((b) => b.key === man)[0];
      if (!brand) return;
      const algo = String(m.algorithm || '');
      if (algo && !/sha-?\s*256/i.test(algo)) return;
      const th = Number(m.hashrate);
      const w = Number(m.power);
      if (!isFinite(th) || !isFinite(w) || th <= 0 || w <= 0) return;
      const jth = w / th;
      if (jth < 4 || jth > 70) return;
      const name = cleanName(m.model, brand.label);
      const key = man + '|' + name + '|' + th + '|' + w;
      if (seen.has(key)) return;
      seen.add(key);
      list.push({
        slug: m.slug || key,
        brand: brand.key,
        brandLabel: brand.label,
        brandSub: brand.sub,
        name: name,
        th: th,
        watts: w,
        jth: jth,
        released: m.releaseDate ? String(m.releaseDate).slice(0, 10) : ''
      });
    });
    list.sort((a, b) => b.th - a.th);
    S.catalog = list;
    const wanted = S.settings.selectedSlug;
    const exact = list.filter((r) => r.name.toLowerCase() === 's21 xp')[0];
    const named = list.filter((r) => r.brand === 'bitmain' && /s21 xp/i.test(r.name))[0];
    S.selected = list.filter((r) => r.slug === wanted)[0] || exact || named ||
      list.filter((r) => r.brand === 'bitmain' && r.th >= 200)[0] || list[0] || null;
    if (S.selected) S.settings.selectedSlug = S.selected.slug;
  }

  /* ---------------------------------------------------------------- */
  /* Contexto de red y económicos                                      */
  /* ---------------------------------------------------------------- */
  function netCtx() {
    const ov = S.data.overview || {};
    const price = S.data.price.length ? S.data.price[S.data.price.length - 1].v : 0;
    const diff = Number(ov.networkDiff) || 0;
    const reward = Number(ov.coinbaseRewards24h) || Calc.SUBSIDY;
    const hashrateEH = S.data.hashrate.length ? S.data.hashrate[S.data.hashrate.length - 1].v : 0;
    const hpSeries = S.data.hashprice;
    const hpIdx = hpSeries.length ? hpSeries[hpSeries.length - 1].v : 0;
    const hpCalc = Calc.hashpriceFromDifficulty(diff, reward, price);
    const rewardFees = Math.max(0, reward - Calc.SUBSIDY);
    const hp24h = hpSeries.length > 24 ? hpSeries[hpSeries.length - 25].v : 0;
    return {
      ov: ov,
      price: price,
      diff: diff,
      reward: reward,
      subsidy: Calc.SUBSIDY,
      fees: rewardFees,
      hashrateEH: hashrateEH,
      hashpriceIdx: hpIdx,
      hashpriceCalc: hpCalc,
      hashpriceDelta: hp24h > 0 ? ((hpIdx / hp24h) - 1) * 100 : 0
    };
  }

  /* ---------------------------------------------------------------- */
  /* Límites de los supuestos editables                                */
  /* ---------------------------------------------------------------- */
  const LIMITS = {
    energy: [0, 2],            // USD/kWh
    poolFee: [0, 20],          // %
    otherDay: [0, 10000],      // USD/día
    capexPerTH: [0, 1000],     // USD/TH
    diffGrowth: [-20, 20],     // %/mes
    priceGrowth: [-95, 300],   // %/año
    count: [1, 100000],
    manualTH: [1, 5000000],
    refreshSec: [15, 3600],
    scanMinutes: [5, 240]
  };

  function clampVal(k, v) {
    const lim = LIMITS[k];
    const n = Number(v);
    if (!isFinite(n)) return lim ? lim[0] : 0;
    return lim ? Math.min(lim[1], Math.max(lim[0], n)) : n;
  }

  function rawOr(k, fallback) {
    const n = Number(S.settings[k]);
    return isFinite(n) ? n : (fallback || 0);
  }

  /** Configuración derivada: TH, potencia, eficiencia. */
  function rigCtx() {
    const st = S.settings;
    const rig = S.selected;
    const jthRef = rig ? rig.jth : 25;
    let th = 0, watts = 0;
    if (st.mode === 'rigs' && rig) {
      const count = Math.max(1, Math.round(clampVal('count', st.count)));
      th = count * rig.th;
      watts = count * rig.watts;
    } else {
      th = clampVal('manualTH', st.manualTH);
      watts = th * jthRef;
    }
    return {
      rig: rig,
      th: th,
      watts: watts,
      kw: watts / 1000,
      jth: th > 0 ? watts / th : jthRef,
      count: st.mode === 'rigs' ? Math.max(1, Math.round(clampVal('count', st.count))) : 0
    };
  }

  /* ---------------------------------------------------------------- */
  /* Mercado ASIC                                                      */
  /* ---------------------------------------------------------------- */
  const BUCKETS = [
    { key: 'under14', label: '< 14 J/TH', max: 14, color: '#1B4A3B' },
    { key: '14to19', label: '14–19 J/TH', max: 19, color: '#2A6450' },
    { key: '19to25', label: '19–25 J/TH', max: 25, color: '#B0803A' },
    { key: '25to38', label: '25–38 J/TH', max: 38, color: '#A8442F' },
    { key: '38to68', label: '38–68 J/TH', max: 68, color: '#8C7F68' },
    { key: 'above68', label: '> 68 J/TH', max: Infinity, color: '#A2967F' }
  ];

  const MARKET_LINKS = [
    { label: 'Altair Tech · EE.UU.', url: 'https://altairtech.io/' },
    { label: 'AsicMarketPlace · HK', url: 'https://www.asicmarketplace.com/' },
    { label: 'D-Central · CA', url: 'https://d-central.tech/marketplace/' },
    { label: 'Compass Mining', url: 'https://compassmining.io/hardware' },
    { label: 'Kaboomracks · Telegram', url: 'https://t.me/kaboomracks' }
  ];

  const VENUE_LABEL = { altairtech: 'altair tech', asicmarketplace: 'asicmarketplace', 'd-central': 'd-central', miningstore: 'miningstore', kaboomracks: 'kaboomracks' };

  const CHANNELS = ['kaboomracks', 'luxor', 'auctions'];
  const MODEL_STOP = /^(antminer|whatsminer|avalonminer|avalon|bitmain|microbt|canaan|sealminer|bitcoin|miner|mining|asic|hashrate|machine|the|for|sale|new|used|refurbished|edition|price|unit|units)$/;

  function modelTokens(name) {
    return norm(name)
      .split(' ')
      .map((t) => (t === 'hyd' ? 'hydro' : t))
      .filter((t) => t && t.length > 1 && !MODEL_STOP.test(t) && !/^\d+(th|t|w|kw)?$/.test(t));
  }

  function listingHashrate(name) {
    const m = String(name || '').match(/(\d{2,4}(?:[.,]\d+)?)\s*(th|t)\b/i);
    if (!m) return null;
    const v = parseFloat(m[1].replace(',', '.'));
    return isFinite(v) && v >= 1 ? v : null;
  }

  function bucketFor(jth) {
    for (let i = 0; i < BUCKETS.length; i++) if (jth < BUCKETS[i].max) return BUCKETS[i];
    return BUCKETS[BUCKETS.length - 1];
  }

  function marketLast() {
    if (S.data.priceSnapLast) return S.data.priceSnapLast;
    const rows = S.data.priceIndex;
    return rows && rows.length ? rows[rows.length - 1] : null;
  }

  /** USD/TH del índice secundario para una eficiencia dada. */
  function marketPerTh(jth) {
    const last = marketLast();
    if (!last) return null;
    return numOr(last[bucketFor(jth || 0).key]);
  }

  /**
   * Asigna cada listado a UN solo modelo del catálogo: la variante más cercana
   * por tokens y, si el título declara hashrate, con ±15 % de tolerancia.
   * Evita que un S21 de 151 TH se muestre como el S21 de 200 TH.
   */
  function assignListings() {
    if (S.market._assignStamp === S.market.ts && S.market._assign) return S.market._assign;
    const map = {};
    if (!S.catalog.length || !S.market.items.length) {
      S.market._assign = map;
      S.market._assignStamp = S.market.ts;
      return map;
    }
    const cands = S.catalog.map((rig) => {
      const tokens = modelTokens(rig.name);
      return {
        rig: rig,
        tokens: tokens,
        model: tokens.filter((t) => /^[stma]\d{1,4}[a-z+]*$/.test(t))[0] || null
      };
    });

    S.market.items.forEach((it, idx) => {
      let best = null;
      let bestD = Infinity;
      for (let i = 0; i < cands.length; i++) {
        const c = cands[i];
        if (c.model && it.tokens.indexOf(c.model) === -1) continue;
        if (!it.tokens.every((t) => c.tokens.indexOf(t) !== -1)) continue;
        let d;
        if (it.th && c.rig.th) {
          d = Math.abs(it.th / c.rig.th - 1);
          if (d > 0.15) continue;
        } else {
          d = 0.2;
        }
        const better = d < bestD - 1e-9 ||
          (Math.abs(d - bestD) < 1e-9 && best && c.rig.th > best.th);
        if (better) {
          best = c.rig;
          bestD = d;
        }
      }
      if (best) map[idx] = best.slug;
    });

    S.market._assign = map;
    S.market._assignStamp = S.market.ts;
    return map;
  }

  /** Todas las ofertas asignadas a la variante exacta del equipo. */
  function offersFor(rig) {
    if (!rig) return [];
    if (rig._offersStamp === S.market.ts && rig._offers) return rig._offers;
    const assign = assignListings();
    const list = [];
    for (let i = 0; i < S.market.items.length; i++) {
      if (assign[i] !== rig.slug) continue;
      list.push(S.market.items[i]);
    }
    list.sort((a, b) => (b.stock - a.stock) || ((a.perTh || 9e9) - (b.perTh || 9e9)));
    rig._offers = list;
    rig._offersStamp = S.market.ts;
    return list;
  }

  /** Mejor listado de marketplace para un equipo del catálogo. */
  function matchListing(rig) {
    if (!rig) return null;
    const list = offersFor(rig);
    if (!list.length) return null;
    const it = list[0];
    return {
      venue: it.venue, name: it.name, priceUsd: it.priceUsd, url: it.url,
      stock: it.stock, condition: it.condition, moq: it.moq,
      perTh: it.perTh || (it.priceUsd / (it.th || rig.th)),
      th: it.th || rig.th, thSource: it.thSource, country: it.country, cc: it.cc
    };
  }

  /** $/TH efectivo: listado si existe, si no el índice del tramo. */
  function effectivePerTh(rig) {
    const mt = matchListing(rig);
    if (mt && mt.perTh) return { value: mt.perTh, source: 'listing', listing: mt };
    const idx = marketPerTh(rig ? rig.jth : 0);
    return idx ? { value: idx, source: 'index', listing: null } : { value: null, source: 'none', listing: null };
  }

  async function loadMarket(opts) {
    if (!window.api || !window.api.market || S.market.loading) return;
    S.market.loading = true;
    renderMarket();
    try {
      const res = await window.api.market({ force: !!(opts && opts.force) });
      applyMarket(res);
    } catch (err) {
      S.market.error = String((err && err.message) || err);
      S.market.loading = false;
      renderAll();
    }
  }

  function normalizeMarketItems(raw) {
    const dismissed = Array.isArray(S.settings.dismissed) ? S.settings.dismissed : [];
    return (raw || []).filter((it) => !it.url || dismissed.indexOf(it.url) === -1).map((it) => {
      const titleTh = listingHashrate(it.name);
      const th = it.th || titleTh;
      const fallback = it.venue === 'd-central' ? 'D-Central'
        : it.venue === 'asicmarketplace' ? 'AsicMarketPlace'
          : it.venue === 'altairtech' ? 'Altair Tech'
            : it.venue === 'miningstore' ? 'MiningStore' : String(it.venue || '');
      return {
        venue: it.venue,
        venueLabel: it.venueLabel || fallback,
        name: it.name,
        priceUsd: it.priceUsd,
        priceCad: it.priceCad,
        url: it.url,
        stock: !!it.stock,
        condition: it.condition || null,
        moq: it.moq || 1,
        moqSource: it.moqSource || 'unit',
        country: it.country || '',
        cc: it.cc || '',
        shipFrom: it.shipFrom || '',
        payments: it.payments || [],
        shipToFL: it.shipToFL || '',
        duty: it.duty || '',
        venueUrl: it.venueUrl || '',
        th: th,
        thSource: titleTh ? 'title' : (th ? 'ficha' : 'none'),
        perTh: it.perTh || (th ? it.priceUsd / th : null),
        tokens: modelTokens(it.name)
      };
    });
  }

  /** Aplica un paquete de mercado (respuesta IPC o aviso push) y recalcula. */
  function applyMarket(res) {
    S.market.loading = false;
    if (!res) return;
    if (res.items && res.ok !== false) {
      S.market.items = normalizeMarketItems(res.items);
      S.market.sources = res.sources || S.market.sources;
      S.market.ts = res.ts || Date.now();
      S.market.fx = res.fx || null;
      S.market.dropped = res.dropped || 0;
      S.market.error = null;
    } else {
      S.market.error = res.error || 'sin datos';
    }
    if (Array.isArray(res.history)) S.market.history = res.history;
    if (res.venues) S.market.venues = res.venues;
    S.catalog.forEach((r) => { r._match = undefined; r._offers = undefined; r._offersStamp = 0; });
    S.market._rows = null;
    smartPickTick();
    renderAll();
  }

  function renderMarket() {
    const host = $('#marketBuckets');
    if (!host) return;
    const rows = S.data.priceIndex;
    const last = marketLast();
    const prev = S.data.priceSnapPrev || (rows.length > 30 ? rows[rows.length - 31] : null);

    const note = $('#marketNote');
    if (note) {
      if (!last) note.textContent = 'Sin índice ASIC';
      else note.textContent = 'Índice $/TH · ' + dateLong(new Date(last.t)) +
        (S.market.loading ? ' · actualizando ofertas…' : '');
    }

    host.innerHTML = BUCKETS.map((b) => {
      const v = last ? numOr(last[b.key]) : null;
      const p = prev ? numOr(prev[b.key]) : null;
      const delta = v !== null && p ? ((v / p) - 1) * 100 : null;
      const deltaHtml = v === null
        ? '<span class="b-delta">sin cotización</span>'
        : delta === null
          ? '<span class="b-delta">—</span>'
          : '<span class="b-delta ' + (delta >= 0 ? 'up' : 'down') + '">' +
            signed(delta, 1) + '% · 30 d</span>';
      return '<div class="bucket' + (v === null ? ' is-none' : '') + '">' +
        '<span class="b-lab">' + b.label + '</span>' +
        '<span class="b-val">' + (v === null ? 's/c' : usd(v, 2)) + '<em>/TH</em></span>' +
        deltaHtml + '</div>';
    }).join('');

    drawAsicChart();
    renderMarketLinks();
  }

  function drawAsicChart() {
    const host = $('#chartAsic');
    if (!host || host.offsetParent === null) return;
    const rows = S.data.priceIndex;
    if (!rows.length) { chart(host, [], {}); return; }
    const step = Math.max(1, Math.floor(rows.length / 150));
    const sample = rows.filter((r, i) => i % step === 0 || i === rows.length - 1);
    const series = BUCKETS.slice(0, 4).map((b) => ({
      name: b.label,
      color: b.color,
      points: sample.filter((r) => numOr(r[b.key]) !== null).map((r) => ({ t: r.t, v: r[b.key] }))
    })).filter((s) => s.points.length > 1);
    if (!series.length) { chart(host, [], {}); return; }
    chart(host, null, {
      series: series,
      height: 214,
      fmtY: (v) => usd(v, 1),
      fmtTip: (v) => usd(v, 2) + '/TH'
    });
  }

  function renderMarketLinks() {
    const host = $('#marketLinks');
    if (!host) return;
    const src = S.market.sources || [];
    const status = src.length
      ? src.map((s) => '<span class="msrc ' + (s.ok ? '' : 'bad') + '">' +
          esc(s.label) + ' · ' + (s.ok ? s.count + ' listados' + (s.cached ? ' (caché)' : '') : 'sin respuesta') +
          '</span>').join('')
      : '<span class="msrc">' + (S.market.loading ? 'consultando marketplaces…' : 'sin ofertas cargadas') + '</span>';
    const links = MARKET_LINKS.map((l) =>
      '<a href="#" data-action="open" data-url="' + l.url + '">' + esc(l.label) + ' ↗</a>').join('');
    host.innerHTML = status + '<span class="mlinks">' + links + '</span>';
  }

  /* ---------------------------------------------------------------- */
  /* Marketplace · ranking, índice de aceptación y selección automática */
  /* ---------------------------------------------------------------- */
  const MKT_TABS = [
    { id: 'vendidos', label: 'Más vendidos' },
    { id: 'eficientes', label: 'Más eficientes' },
    { id: 'aceptados', label: 'Aceptación' },
    { id: 'evitar', label: 'Evitar' },
    { id: 'menor', label: 'Compra 1–10' },
    { id: 'pais', label: 'Por país' }
  ];

  const MKT_COLS = {
    vendidos: ['Modelo', 'Ofertas', 'Mejor precio', '$/TH', 'País', 'J/TH', 'Neto/día'],
    eficientes: ['Modelo', 'J/TH', 'TH', 'Mejor precio', '$/TH', 'Ofertas', 'Neto/día'],
    aceptados: ['Modelo', 'Índice', 'J/TH', '$/TH', 'Ofertas', 'Veredicto'],
    evitar: ['Modelo', 'Motivo', 'J/TH', '$/TH', 'Neto/día'],
    menor: ['Modelo', 'Precio unidad', 'Mín.', 'Stock', 'País', '$/TH']
  };

  function scanMinutes() {
    const n = Number(S.settings.scanMinutes) || 30;
    return Math.min(240, Math.max(5, Math.round(n)));
  }

  function scoreRows(rows) {
    const withOffer = rows.filter((r) => r.count > 0);
    const maxList = Math.max(1, withOffer.reduce((m, r) => Math.max(m, r.count), 0));
    const jths = rows.map((r) => r.jth);
    const nets = rows.map((r) => r.netDay);
    const pers = withOffer.map((r) => r.bestPerTh).filter((v) => typeof v === 'number' && isFinite(v));
    const minJ = Math.min.apply(null, jths), maxJ = Math.max.apply(null, jths);
    const minN = Math.min.apply(null, nets), maxN = Math.max.apply(null, nets);
    const minP = pers.length ? Math.min.apply(null, pers) : 0;
    const maxP = pers.length ? Math.max.apply(null, pers) : 0;

    rows.forEach((r) => {
      const sNet = maxN > minN ? (r.netDay - minN) / (maxN - minN) : 0.5;
      const sEff = maxJ > minJ ? 1 - (r.jth - minJ) / (maxJ - minJ) : 0.5;
      const sLiq = r.count / maxList;
      const sPrice = r.bestPerTh && maxP > minP ? 1 - (r.bestPerTh - minP) / (maxP - minP) : 0;
      r.score = Math.round(100 * (0.35 * sNet + 0.25 * sEff + 0.20 * sLiq + 0.20 * sPrice));
      if (!r.count) r.reason = 'Sin oferta en marketplaces';
      else if (r.netDay < 0) r.reason = 'Pérdida a tu tarifa';
      else if (r.jth > 30) r.reason = 'Eficiencia baja (J/TH alto)';
      else if (!r.idxPerTh && !r.bestPerTh) r.reason = 'Sin cotización de mercado';
      else if (r.score < 32) r.reason = 'Índice bajo (' + r.score + ')';
      else r.reason = '';
    });
  }

  function marketRows() {
    if (!S.catalog.length) return [];
    if (S.market._rows && S.market._rowsStamp === S.market.ts) return S.market._rows;
    const e = econ();
    const rows = S.catalog.map((rig) => {
      const offers = offersFor(rig);
      const unique = [];
      const seen = {};
      offers.forEach((o) => {
        const key = o.url || (o.venue + '|' + o.name);
        if (seen[key]) return;
        seen[key] = 1;
        unique.push(o);
      });
      const best = unique[0] || null;
      const idx = marketPerTh(rig.jth);
      const bestPerTh = best ? (best.perTh || (best.priceUsd / (best.th || rig.th))) : idx;
      return {
        rig: rig, jth: rig.jth, th: rig.th,
        offers: unique, count: unique.length,
        best: best, bestPerTh: bestPerTh || null, idxPerTh: idx,
        moq: unique.length ? Math.min.apply(null, unique.map((o) => o.moq || 1)) : null,
        country: best ? best.country : '',
        cc: best ? best.cc : '',
        netDay: profitFor(rig, e),
        score: 0, reason: ''
      };
    });
    scoreRows(rows);
    S.market._rows = rows;
    S.market._rowsStamp = S.market.ts;
    return rows;
  }

  /** Elige automáticamente el mejor equipo y abandona el modelo si queda obsoleto. */
  function smartPickTick() {
    if (!S.settings.smartPick) return;
    const rows = marketRows().filter((r) => r.count > 0 && r.netDay > 0);
    if (!rows.length) return;
    rows.sort((a, b) => b.score - a.score);
    const best = rows[0];
    const cur = S.selected ? marketRows().filter((r) => r.rig.slug === S.selected.slug)[0] : null;
    const curScore = cur ? cur.score : 0;
    const stale = cur && cur.count === 0;
    if (best.rig.slug !== S.settings.selectedSlug && (stale || best.score >= curScore * 1.08)) {
      S.selected = best.rig;
      S.settings.selectedSlug = best.rig.slug;
      S.market.smartNote = 'Selección automática: ' + best.rig.brandLabel + ' ' + best.rig.name +
        ' · índice ' + best.score;
      persist();
    }
  }

  function verdictChip(score, hasOffer, reason) {
    if (!hasOffer) return '<span class="verdict v-bad">Sin oferta</span>';
    if (reason) return '<span class="verdict v-bad">Evitar</span>';
    if (score >= 65) return '<span class="verdict v-good">Recomendado</span>';
    if (score >= 45) return '<span class="verdict v-mid">Neutral</span>';
    return '<span class="verdict v-bad">Débil</span>';
  }

  function mktTableRows(rows, tab) {
    const withOffer = rows.filter((r) => r.count > 0);
    if (tab === 'vendidos') {
      return withOffer.slice().sort((a, b) => b.count - a.count || a.bestPerTh - b.bestPerTh).slice(0, 18);
    }
    if (tab === 'eficientes') {
      return withOffer.slice().sort((a, b) => a.jth - b.jth || a.bestPerTh - b.bestPerTh).slice(0, 18);
    }
    if (tab === 'aceptados') {
      return withOffer.slice().sort((a, b) => b.score - a.score).slice(0, 18);
    }
    if (tab === 'evitar') {
      return rows.filter((r) => r.reason).sort((a, b) => a.score - b.score).slice(0, 18);
    }
    if (tab === 'menor') {
      return withOffer.filter((r) => r.moq && r.moq <= 10)
        .sort((a, b) => a.best.priceUsd - b.best.priceUsd).slice(0, 18);
    }
    return [];
  }

  function mktCells(r, tab) {
    const name = '<td class="strong">' + esc(r.rig.name) +
      '<span class="cell-sub">' + esc(r.rig.brandSub) + '</span></td>';
    const price = r.best ? usd(r.best.priceUsd, 0) : '—';
    const perTh = r.bestPerTh ? usd(r.bestPerTh, 2) : '—';
    const net = usd(r.netDay, 2);
    const netCls = r.netDay >= 0 ? 'pos' : 'neg';
    const country = r.cc ? '<td>' + esc(r.cc) + '</td>' : '<td>—</td>';

    if (tab === 'vendidos') {
      return name + '<td class="num">' + r.count + '</td>' +
        '<td class="num">' + price + '</td><td class="num">' + perTh + '</td>' +
        country + '<td class="num">' + fnum(r.jth, 1) + '</td>' +
        '<td class="num ' + netCls + '">' + net + '</td>';
    }
    if (tab === 'eficientes') {
      return name + '<td class="num">' + fnum(r.jth, 1) + '</td>' +
        '<td class="num">' + fnum(r.th, 0) + '</td>' +
        '<td class="num">' + price + '</td><td class="num">' + perTh + '</td>' +
        '<td class="num">' + r.count + '</td>' +
        '<td class="num ' + netCls + '">' + net + '</td>';
    }
    if (tab === 'aceptados') {
      return name +
        '<td class="num"><b>' + r.score + '</b><span class="score-bar"><i style="width:' + r.score + '%"></i></span></td>' +
        '<td class="num">' + fnum(r.jth, 1) + '</td><td class="num">' + perTh + '</td>' +
        '<td class="num">' + r.count + '</td>' +
        '<td>' + verdictChip(r.score, r.count > 0, r.reason) + '</td>';
    }
    if (tab === 'evitar') {
      return name + '<td>' + esc(r.reason || '—') + '</td>' +
        '<td class="num">' + fnum(r.jth, 1) + '</td>' +
        '<td class="num">' + perTh + '</td>' +
        '<td class="num ' + netCls + '">' + net + '</td>';
    }
    // menor
    return name + '<td class="num">' + price + '</td>' +
      '<td class="num">' + (r.moq || 1) + '</td>' +
      '<td>' + (r.best && r.best.stock ? '<span class="stock-yes">disponible</span>' : '<span class="stock-no">agotado</span>') + '</td>' +
      country + '<td class="num">' + perTh + '</td>';
  }

  function countryTable(rows) {
    const withOffer = rows.filter((r) => r.count > 0);
    const byCountry = {};
    withOffer.forEach((r) => {
      const key = r.cc || '—';
      const g = byCountry[key] || (byCountry[key] = { cc: key, country: r.country || '—', models: 0, offers: 0, prices: [], best: null });
      g.models++;
      g.offers += r.count;
      r.offers.forEach((o) => { if (o.perTh) g.prices.push(o.perTh); });
      if (!g.best || r.bestPerTh < g.best.perTh) g.best = { model: r.rig.name, perTh: r.bestPerTh, price: r.best.priceUsd };
    });
    const list = Object.keys(byCountry).map((k) => byCountry[k]).sort((a, b) => b.offers - a.offers);
    if (!list.length) return '<div class="empty-state">Sin ofertas con país identificado.</div>';
    return '<table><thead><tr><th>País</th><th class="num">Modelos</th><th class="num">Ofertas</th>' +
      '<th class="num">Mediana $/TH</th><th>Mejor opción</th><th class="num">Ver</th></tr></thead><tbody>' +
      list.map((g) => {
        const sorted = g.prices.slice().sort((a, b) => a - b);
        const med = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
        return '<tr class="is-clickable" data-action="country" data-cc="' + esc(g.cc) + '">' +
          '<td class="strong">' + esc(g.country) + ' <span class="cell-sub">' + esc(g.cc) + '</span></td>' +
          '<td class="num">' + g.models + '</td><td class="num">' + g.offers + '</td>' +
          '<td class="num">' + (med ? usd(med, 2) : '—') + '</td>' +
          '<td>' + (g.best ? esc(g.best.model) + ' · ' + usd(g.best.price, 0) : '—') + '</td>' +
          '<td class="num"><span class="row-go">›</span></td></tr>';
      }).join('') + '</tbody></table>';
  }

  /** Todas las ofertas individuales disponibles en un país. */
  function countryOffers(cc) {
    const out = [];
    marketRows().forEach((r) => {
      r.offers.forEach((o) => {
        if ((o.cc || '—') !== cc) return;
        out.push({ rig: r.rig, offer: o });
      });
    });
    out.sort((a, b) => (a.offer.perTh || 9e9) - (b.offer.perTh || 9e9));
    return out;
  }

  function countryOffersTable(cc) {
    const list = countryOffers(cc);
    const label = (BUCKETS && null) || cc;
    if (!list.length) {
      return '<div class="empty-state">Sin ofertas en ' + esc(cc) + '.</div>';
    }
    return '<table><thead><tr><th>Equipo</th><th>Vendedor</th><th class="num">Precio</th>' +
      '<th class="num">$/TH</th><th class="num">TH</th><th class="num">Mín.</th><th>Stock</th>' +
      '<th class="num">Ficha</th></tr></thead><tbody>' +
      list.map((x) => {
        const o = x.offer;
        return '<tr class="is-clickable" data-action="detail" data-slug="' + esc(x.rig.slug) +
          '" data-venue="' + esc(o.venue) + '" data-url="' + esc(o.url || '') + '">' +
          '<td class="strong">' + esc(x.rig.name) + '<span class="cell-sub">' + esc(x.rig.brandSub) + '</span></td>' +
          '<td>' + esc(o.venueLabel || o.venue) + '</td>' +
          '<td class="num">' + usd(o.priceUsd, 0) + '</td>' +
          '<td class="num">' + (o.perTh ? usd(o.perTh, 2) : '—') + '</td>' +
          '<td class="num">' + fnum(o.th || x.rig.th, 0) + '</td>' +
          '<td class="num">' + (o.moq || 1) + '</td>' +
          '<td>' + (o.stock ? '<span class="stock-yes">disponible</span>' : '<span class="stock-no">agotado</span>') + '</td>' +
          '<td class="num"><span class="row-go">›</span></td></tr>';
      }).join('') + '</tbody></table>';
  }

  function renderMarketplace() {
    const host = $('#mktKpis');
    if (!host) return;
    const rows = marketRows();
    const withOffer = rows.filter((r) => r.count > 0);
    const cheapest = withOffer.slice().sort((a, b) => a.bestPerTh - b.bestPerTh)[0];
    const cheapEff = withOffer.filter((r) => r.jth < 14).sort((a, b) => a.bestPerTh - b.bestPerTh)[0];
    const mostEff = withOffer.slice().sort((a, b) => a.jth - b.jth)[0];
    const cheapestUnit = withOffer.slice().sort((a, b) => a.best.priceUsd - b.best.priceUsd)[0];
    const minutes = scanMinutes();
    const nextMin = S.market.ts ? Math.max(0, Math.round((S.market.ts + minutes * 60000 - Date.now()) / 60000)) : null;

    host.innerHTML = [
      kpi('Mejor $/TH del mercado', cheapest ? usd(cheapest.bestPerTh, 2) : '—',
        cheapest ? esc(cheapest.rig.name) : 'sin ofertas'),
      kpi('Mejor $/TH ≤ 14 J/TH', cheapEff ? usd(cheapEff.bestPerTh, 2) : '—',
        cheapEff ? esc(cheapEff.rig.name) : '—'),
      kpi('Más eficiente con oferta', mostEff ? fnum(mostEff.jth, 1) + '<small>J/TH</small>' : '—',
        mostEff ? esc(mostEff.rig.name) : '—'),
      kpi('Oferta más barata', cheapestUnit ? usd(cheapestUnit.best.priceUsd, 0) : '—',
        cheapestUnit ? esc(cheapestUnit.rig.name) : '—'),
      kpi('Modelos con oferta', withOffer.length + '<small>/' + rows.length + '</small>',
        'cobertura del catálogo'),
      kpi('Próximo escaneo', nextMin !== null ? nextMin + '<small>min</small>' : '—',
        'cada ' + minutes + ' min')
    ].join('');

    const tabs = $('#mktTabs');
    if (tabs) {
      tabs.innerHTML = MKT_TABS.map((t) =>
        '<button class="tab ' + (S.mktTab === t.id ? 'is-active' : '') + '" data-action="mkt-tab" data-tab="' +
        t.id + '">' + esc(t.label) + '</button>').join('');
    }

    const table = $('#mktTable');
    if (table) {
      if (S.mktTab === 'pais') {
        if (S.mktCountry) {
          const sample = countryOffers(S.mktCountry)[0];
          const cname = sample ? (sample.offer.country || S.mktCountry) : S.mktCountry;
          const count = countryOffers(S.mktCountry).length;
          table.innerHTML = '<div class="filter-bar">' +
            '<button class="btn btn-ghost" data-action="clear-country">‹ Todos los países</button>' +
            '<span class="filter-chip">' + esc(cname) + ' · ' + count + ' ofertas disponibles</span>' +
            '<span class="filter-hint">Haz clic en un equipo para ver su carta de compra</span></div>' +
            countryOffersTable(S.mktCountry);
        } else {
          table.innerHTML = countryTable(rows);
        }
      } else {
        const list = mktTableRows(rows, S.mktTab);
        if (!list.length) {
          table.innerHTML = '<div class="empty-state">Sin resultados para esta vista con los datos actuales.</div>';
        } else {
          const cols = MKT_COLS[S.mktTab] || [];
          table.innerHTML = '<table><thead><tr>' + cols.map((c, i) =>
            '<th' + (i === 0 ? '' : ' class="num"') + '>' + esc(c) + '</th>').join('') +
            '</tr></thead><tbody>' +
            list.map((r) => '<tr class="is-clickable" data-action="detail" data-slug="' + esc(r.rig.slug) +
              '"' + (r.best ? ' data-venue="' + esc(r.best.venue) + '"' : '') + '>' +
              mktCells(r, S.mktTab) + '</tr>').join('') +
            '</tbody></table>';
        }
      }
    }

    renderMarketRanges(rows);
    renderScanChart();

    const meth = $('#mktMethod');
    if (meth) {
      meth.innerHTML = '<b>Cómo leer esta pestaña.</b> «Más vendidos» usa el número de ofertas activas por modelo ' +
        '(los marketplaces no publican ventas). «Aceptación» es un índice 0–100 que combina economía a tu tarifa (35 %), ' +
        'eficiencia J/TH (25 %), liquidez de ofertas (20 %) y precio por TH (20 %). «Evitar» lista lo que no tiene oferta, ' +
        'pierde dinero a tu tarifa o tiene eficiencia baja. «Compra 1–10» muestra unidades que se venden de a una. ' +
        'El país corresponde a la sede del vendedor (Altair Tech y MiningStore: EE.UU. · AsicMarketPlace: Hong Kong · ' +
        'D-Central: Canadá) y en los lotes OTC al origen que declara el aviso. **Haz clic en una fila o en una ' +
        'tarjeta de canal** para ver la ficha completa con medios de pago y envío a casillero en Florida. ' +
        'Escaneo automático cada ' + minutes + ' min; los precios imposibles se descartan solos' +
        (S.market.dropped ? ' (' + S.market.dropped + ' descartados en la última pasada)' : '') + '.';
    }

    const chk = $('#smartPick');
    if (chk) chk.checked = !!S.settings.smartPick;
    renderChannels();
    updateMktNote();
  }

  /** Canales OTC, mesas y subastas: se muestran aunque no publiquen precio unitario. */
  function renderChannels() {
    const host = $('#mktChannels');
    if (!host) return;
    const venues = S.market.venues || {};
    host.innerHTML = CHANNELS.map((id) => {
      const v = venues[id];
      if (!v) return '';
      const mine = S.market.items.filter((i) => i.venue === id);
      const moqTxt = mine.length
        ? 'MOQ por lote: ' + Math.min.apply(null, mine.map((l) => l.moq)) + '–' +
          Math.max.apply(null, mine.map((l) => l.moq)) + ' unidades'
        : (id === 'luxor' ? 'MOQ: lotes institucionales (100+ típico)' : 'MOQ: según el lote subastado');
      return '<article class="channel" data-action="venue" data-id="' + id + '">' +
        '<div class="channel-top"><span class="channel-name">' + esc(v.label) + '</span>' +
        '<span class="channel-cc">' + esc(v.cc) + '</span></div>' +
        '<p class="channel-moq">' + (mine.length
          ? mine.length + ' lote' + (mine.length > 1 ? 's' : '') + ' vivo' + (mine.length > 1 ? 's' : '') + ' · '
          : '') +
        '<b>' + esc(moqTxt) + '</b></p>' +
        '<p class="channel-line">' + esc((v.payments || []).join(' · ')) + '</p>' +
        '<p class="channel-line">' + esc(v.shipToFL || '') + '</p>' +
        '</article>';
    }).join('');
  }

  /** Carta del canal (sin producto concreto). */
  function openVenue(id) {
    const host = $('#detailModal');
    const body = $('#detailBody');
    const v = (S.market.venues || {})[id];
    if (!host || !body || !v) return;
    detailSeq++;
    const lots = S.market.items.filter((i) => i.venue === id);

    let html = '<p class="dh-venue">Canal OTC · ' + esc(v.country) + '</p>' +
      '<h2 class="dh-title" id="detailTitle">' + esc(v.label) + '</h2>' +
      '<p class="dh-price">' + (lots.length ? lots.length + ' lotes vivos' : 'Cotización privada') + '</p>';

    html += '<div class="detail-sec"><h3>Datos del canal</h3>';
    html += drow('País', esc(v.country));
    html += drow('Envía desde', esc(v.shipFrom));
    html += drow('Envío a casillero (Florida, EE.UU.)', esc(v.shipToFL));
    html += drow('Aranceles / impuestos', esc(v.duty));
    html += drow('Mínimo de compra', lots.length
      ? Math.min.apply(null, lots.map((l) => l.moq)) + '–' + Math.max.apply(null, lots.map((l) => l.moq)) + ' unidades (por lote)'
      : (id === 'luxor' ? 'lotes institucionales (100+ típico)' : 'según el lote subastado'));
    html += '<div class="paychips">' + (v.payments || [])
      .map((p) => '<span class="paychip">' + esc(p) + '</span>').join('') + '</div>';
    html += '<p class="detail-note">' + esc(v.notes || '') + '</p></div>';

    if (lots.length) {
      html += '<div class="detail-sec"><h3>Lotes publicados</h3>' +
        lots.slice(0, 8).map((l) => drow(
          l.name,
          'MOQ ' + l.moq + ' · ' + usd(l.priceUsd, 0) + (l.perTh ? ' · ' + usd(l.perTh, 2) + '/TH' : '') +
          (l.cc ? ' · ' + l.cc : '')
        )).join('') + '</div>';
    }

    html += '<div class="detail-foot">';
    if (v.source) {
      html += '<a class="btn btn-primary" href="#" data-action="open" data-url="' + esc(v.source) + '">Abrir canal ↗</a>';
    }
    html += '</div>';
    html += '<p class="detail-note">Los canales OTC operan por acuerdo: el precio y el mínimo se confirman ' +
      'con el bróker en cada lote.</p>';

    body.innerHTML = html;
    host.classList.remove('hidden');
  }

  function renderMarketRanges(rows) {
    const host = $('#mktRanges');
    if (!host) return;
    const groups = BUCKETS.slice(0, 4).map((b) => ({ b: b, vals: [] }));
    rows.forEach((r) => {
      const b = bucketFor(r.jth);
      const g = groups.filter((x) => x.b.key === b.key)[0];
      if (!g) return;
      r.offers.forEach((o) => { if (o.perTh) g.vals.push(o.perTh); });
    });
    const maxVal = Math.max(1, groups.reduce((m, g) => g.vals.length ? Math.max(m, Math.max.apply(null, g.vals)) : m, 0));

    host.innerHTML = groups.map((g) => {
      const n = g.vals.length;
      if (!n) {
        return '<div class="range-row is-empty"><span class="rr-lab">' + g.b.label + '</span>' +
          '<span class="rr-bar"></span><span class="rr-val">sin ofertas</span><span class="rr-n">0</span></div>';
      }
      const sorted = g.vals.slice().sort((a, b) => a - b);
      const min = sorted[0];
      const med = sorted[Math.floor(n / 2)];
      const max = sorted[n - 1];
      const left = (min / maxVal) * 100;
      const width = Math.max(1.5, ((max - min) / maxVal) * 100);
      return '<div class="range-row">' +
        '<span class="rr-lab">' + g.b.label + '</span>' +
        '<span class="rr-bar"><i style="left:' + left.toFixed(1) + '%;width:' + width.toFixed(1) + '%"></i>' +
        '<b style="left:' + ((med / maxVal) * 100).toFixed(1) + '%"></b></span>' +
        '<span class="rr-val">' + usd(min, 1) + '–' + usd(max, 1) + '</span>' +
        '<span class="rr-n">' + n + '</span></div>';
    }).join('');
  }

  function renderScanChart() {
    const host = $('#chartScan');
    if (!host || host.offsetParent === null) return;
    const hist = (S.market.history || []).slice(-72);
    const note = $('#scanNote');
    if (note) {
      note.textContent = hist.length
        ? hist.length + ' escaneos · mediana ' + (hist[hist.length - 1].median ? usd(hist[hist.length - 1].median, 2) + '/TH' : '—')
        : 'sin historial';
    }
    if (hist.length < 2) {
      host.innerHTML = '<div class="chart-empty">Se necesita más de un escaneo para trazar la evolución.<br>' +
        'Próxima pasada automática en ' + Math.max(0, Math.round((S.market.ts + scanMinutes() * 60000 - Date.now()) / 60000)) +
        ' min.</div>';
      return;
    }
    chart(host, hist.map((h) => ({ t: h.ts, v: h.median })).filter((p) => p.v), {
      color: '#2A6450', height: 214,
      fmtY: (v) => usd(v, 1),
      fmtTip: (v) => usd(v, 2) + '/TH'
    });
  }

  function updateMktNote() {
    const note = $('#mktNote');
    if (!note) return;
    if (!S.market.ts) { note.textContent = 'Sin datos de mercado'; return; }
    const minutes = scanMinutes();
    const nextMin = Math.max(0, Math.round((S.market.ts + minutes * 60000 - Date.now()) / 60000));
    const age = Math.max(0, Math.round((Date.now() - S.market.ts) / 60000));
    const parts = [
      S.market.items.length + ' ofertas',
      'hace ' + age + ' min',
      'próximo escaneo en ' + nextMin + ' min'
    ];
    if (S.market.smartNote) parts.push(S.market.smartNote);
    note.textContent = parts.join(' · ');
  }

  /* ---------------------------------------------------------------- */
  /* Ficha del vendedor                                                */
  /* ---------------------------------------------------------------- */
  function drow(k, v, cls) {
    return '<div class="detail-row"><span>' + esc(k) + '</span><span class="v ' + (cls || '') + '">' + v + '</span></div>';
  }

  let detailSeq = 0;

  function openDetail(rig, listing) {
    const host = $('#detailModal');
    const body = $('#detailBody');
    if (!host || !body) return;
    const seq = ++detailSeq;
    const e = econ();
    const idx = rig ? marketPerTh(rig.jth) : null;
    const perTh = listing ? (listing.perTh || listing.priceUsd / (listing.th || rig.th)) : idx;
    const price = listing ? listing.priceUsd : (idx && rig ? idx * rig.th : null);
    const diff = perTh && idx ? ((perTh / idx) - 1) * 100 : null;
    const net = rig ? profitFor(rig, e) : null;
    const payback = price && net > 0 ? price / net : null;
    const title = rig ? (rig.brandLabel + ' ' + rig.name) : (listing ? listing.name : 'Equipo');

    let html = '<p class="dh-venue">' +
      (listing ? esc(listing.venueLabel || listing.venue) + ' · ' + esc(listing.country || '') : 'Índice de mercado') +
      '</p>' +
      '<h2 class="dh-title" id="detailTitle">' + esc(title) + '</h2>' +
      '<p class="dh-price">' + (price ? usd(price, 0) : '—') +
      '<span> · ' + (perTh ? usd(perTh, 2) + '/TH' : 'sin $/TH') + '</span></p>' +
      '<div class="detail-grid">' +
        '<div class="mini"><p class="m-label">Hashrate</p><p class="m-value">' +
          fnum(listing && listing.th ? listing.th : (rig ? rig.th : 0), 0) + '</p>' +
          '<p class="m-sub">' + (listing && listing.th && rig && Math.abs(listing.th / rig.th - 1) > 0.02
            ? 'TH/s · catálogo ' + fnum(rig.th, 0) : 'TH/s') + '</p></div>' +
        '<div class="mini"><p class="m-label">Eficiencia</p><p class="m-value">' +
          (rig ? fnum(rig.jth, 1) : '—') + '</p><p class="m-sub">J/TH</p></div>' +
        '<div class="mini"><p class="m-label">Precio por TH</p><p class="m-value">' +
          (perTh ? usd(perTh, 2) : '—') + '</p><p class="m-sub">' +
          (listing ? 'oferta' : 'índice') + '</p></div>' +
      '</div>';

    html += '<div class="detail-sec"><h3>Vendedor, pago y envío</h3>';
    if (listing) {
      html += drow('Plataforma', esc(listing.venueLabel || listing.venue));
      html += drow('País', esc(listing.country || '—'));
      html += drow('Envía desde', esc(listing.shipFrom || '—'));
      html += drow('Envío a casillero (Florida, EE.UU.)', esc(listing.shipToFL || '—'));
      html += drow('Aranceles / impuestos', esc(listing.duty || '—'));
      html += drow('Disponibilidad', listing.stock ? '<span class="stock-yes">disponible</span>' : '<span class="stock-no">agotado</span>');
      html += drow('Mínimo de compra', (listing.moq || 1) + ' unidad' + ((listing.moq || 1) > 1 ? 'es' : ''));
      if (listing.condition) html += drow('Condición', esc(listing.condition));
      const pays = listing.payments && listing.payments.length
        ? listing.payments : ['Consultar con el vendedor'];
      html += '<div class="paychips">' + pays.map((p) => '<span class="paychip">' + esc(p) + '</span>').join('') + '</div>';
    } else {
      html += drow('Plataforma', 'Sin oferta activa');
      html += '<p class="detail-note">Este modelo no tiene listados vivos en los marketplaces conectados; ' +
        'el precio mostrado es la estimación del índice secundario para su tramo de eficiencia.</p>';
    }
    html += '</div>';

    html += '<div class="detail-sec"><h3>Comparación con tu operación</h3>';
    html += drow('Índice del tramo (' + (rig ? bucketFor(rig.jth).label : '—') + ')', idx ? usd(idx, 2) + '/TH' : '—');
    if (diff !== null) html += drow('Diferencia vs índice', signed(diff, 1) + '%', diff <= 0 ? 'pos' : 'neg');
    if (net !== null) {
      html += drow('Neto / día con tu configuración', usd(net, 2), net >= 0 ? 'pos' : 'neg');
    }
    if (payback !== null) html += drow('Payback con este precio', fnum(payback, 0) + ' días');
    html += '</div>';

    html += '<div class="detail-sec" id="detailCheck"><h3>Verificación en la ficha del vendedor</h3>' +
      '<p class="detail-note">Consultando la página del listado…</p></div>';

    html += '<div class="detail-foot">';
    if (listing && listing.url) {
      html += '<a class="btn btn-primary" href="#" data-action="open" data-url="' + esc(listing.url) + '">Abrir listado ↗</a>';
    }
    if (listing && listing.venueUrl) {
      html += '<a class="btn btn-ghost" href="#" data-action="open" data-url="' + esc(listing.venueUrl) + '">Política del vendedor ↗</a>';
    }
    if (rig) {
      html += '<button class="btn btn-soft" data-action="select-rig" data-slug="' + esc(rig.slug) + '">Usar este equipo</button>';
    }
    html += '</div>';

    html += '<p class="detail-note">Datos de pago, origen y envío verificados en la web de cada plataforma; ' +
      'los tiempos a casillero son estimaciones típicas: confirma peso, seguro y aranceles antes de pagar.</p>';

    body.innerHTML = html;
    host.classList.remove('hidden');

    if (listing && listing.url && window.api && window.api.listingCheck) {
      window.api.listingCheck(listing.url).then((res) => {
        if (seq !== detailSeq) return;
        const box = $('#detailCheck');
        if (!box) return;
        if (!res || !res.ok) {
          box.innerHTML = '<h3>Verificación en la ficha del vendedor</h3>' +
            '<p class="detail-note">No se pudo leer la página (' + esc((res && res.error) || 'sin respuesta') +
            '). Confirma el hashrate antes de pagar.</p>';
          return;
        }
        const pageTh = res.th;
        let verdict = '';
        let mismatch = false;
        if (pageTh && rig && rig.th) {
          const d = Math.abs(pageTh / rig.th - 1) * 100;
          mismatch = d > 15;
          verdict = d <= 5
            ? '<span class="verdict v-good">coincide ±5 %</span>'
            : d <= 15
              ? '<span class="verdict v-mid">difiere ' + fnum(d, 0) + ' %</span>'
              : '<span class="verdict v-bad">no coincide (' + fnum(d, 0) + ' %)</span>';
        }
        let extra = '';
        if (pageTh && listing && listing.priceUsd) {
          extra = drow('Precio por TH según la página', usd(listing.priceUsd / pageTh, 2));
        }
        const shipLine = res.policies && res.policies.shipping && res.policies.shipping.length
          ? drow('Envío según la página', esc(res.policies.shipping[0])) : '';
        const srcNote = listing && listing.thSource === 'ficha'
          ? '<p class="detail-note">El hashrate de este listado no está en el título: se tomó de la ficha ' +
            'del producto. Verifica la unidad exacta antes de pagar.</p>' : '';
        const dismissBtn = (mismatch || (listing && listing.thSource === 'ficha'))
          ? '<div class="detail-foot" style="margin-top:10px;border-top:0;padding-top:0">' +
            '<button class="btn btn-ghost" data-action="dismiss-listing" data-url="' + esc(listing.url || '') + '">' +
            'Descartar este listado</button></div>' : '';
        box.innerHTML = '<h3>Verificación en la ficha del vendedor</h3>' +
          drow('Hashrate declarado en la página', pageTh ? fnum(pageTh, 0) + ' TH' : 'no declarado') +
          (verdict ? drow('Contraste con el catálogo', verdict) : '') +
          extra + shipLine + srcNote + dismissBtn +
          '<p class="detail-note">Leído en vivo de la página del listado (' +
          (res.cached ? 'caché 6 h' : 'ahora') + ').</p>';
      });
    }
  }

  function closeDetail() {
    const host = $('#detailModal');
    if (host) host.classList.add('hidden');
  }

  /* ---------------------------------------------------------------- */
  /* Dinero                                                            */
  /* ---------------------------------------------------------------- */
  function econ() {
    const st = S.settings;
    const n = netCtx();
    const r = rigCtx();
    const source = st.revenueSource === 'hashprice' ? 'hashprice' : 'difficulty';

    const hp = source === 'hashprice' ? n.hashpriceIdx : n.hashpriceCalc;
    const revBtcDay = n.price > 0 ? (r.th * hp) / n.price : 0;
    const revUsdDay = r.th * hp;
    const energyRate = clampVal('energy', st.energy);
    const energyDay = Calc.energyUsdPerDay(r.th, r.jth, energyRate);
    const otherDay = clampVal('otherDay', st.otherDay);
    const kwhDay = Calc.kwhPerDay(r.th, r.jth);
    let capexPerTH = clampVal('capexPerTH', st.capexPerTH);
    let capexRef = 'manual';
    if (st.capexSource === 'market' && r.rig) {
      const eff = effectivePerTh(r.rig);
      if (eff.value) {
        capexPerTH = eff.value;
        capexRef = eff.source === 'listing' ? eff.listing.venue : 'index';
      }
    }
    const capex = capexPerTH * r.th;
    const effResale = r.rig ? effectivePerTh(r.rig) : { value: 0, source: 'none' };
    const resale = (effResale.value || 0) * r.th;
    const resaleRef = effResale.source;
    const poolFeePct = clampVal('poolFee', st.poolFee);
    const diffGrowthPctMonth = clampVal('diffGrowth', st.diffGrowth);
    const priceGrowthPctYear = clampVal('priceGrowth', st.priceGrowth);

    const opts = {
      revBtcDay: revBtcDay,
      btcPrice: n.price,
      energyDay: energyDay,
      otherDay: otherDay,
      poolFeePct: poolFeePct,
      diffGrowthPctMonth: diffGrowthPctMonth,
      priceGrowthPctYear: priceGrowthPctYear
    };

    const day = Calc.project(Object.assign({}, opts, { days: 1 }));
    const week = Calc.project(Object.assign({}, opts, { days: 7 }));
    const month = Calc.project(Object.assign({}, opts, { days: 30 }));
    const year = Calc.project(Object.assign({}, opts, { days: 365 }));

    const revNetDay = revUsdDay * (1 - poolFeePct / 100);
    const beEnergy = Calc.breakEvenEnergy(r.th, r.jth, revNetDay, otherDay);
    const beHashprice = r.th > 0 ? (energyDay + otherDay) / r.th : 0;
    const payback = capex > 0 ? Calc.paybackDays(capex, day.net) : null;

    return {
      net: n, rig: r, source: source, hashprice: hp,
      energyRate: energyRate, poolFeePct: poolFeePct,
      diffGrowthPctMonth: diffGrowthPctMonth, priceGrowthPctYear: priceGrowthPctYear,
      revBtcDay: revBtcDay, revUsdDay: revUsdDay, revNetDay: revNetDay,
      energyDay: energyDay, kwhDay: kwhDay, otherDay: otherDay,
      capex: capex, capexPerTH: capexPerTH, capexRef: capexRef, resale: resale, resaleRef: resaleRef,
      resaleNote: capexRef === 'manual' && capex > 0
        ? signed(((resale / capex) - 1) * 100, 0) + '% vs CAPEX'
        : (resaleRef === 'listing' ? 'mejor oferta actual' : resaleRef === 'index' ? 'índice ASIC' : 'sin cotización'),
      day: day, week: week, month: month, year: year,
      beEnergy: beEnergy, beHashprice: beHashprice, payback: payback,
      energyShare: revNetDay > 0 ? (energyDay / revNetDay) * 100 : Infinity
    };
  }

  /* ---------------------------------------------------------------- */
  /* Gráficos SVG                                                      */
  /* ---------------------------------------------------------------- */
  let chartSeq = 0;

  function chart(host, points, o) {
    if (!host) return;
    o = o || {};
    host.innerHTML = '';
    const series = (o.series && o.series.length)
      ? o.series.map((s) => ({ name: s.name || '', color: s.color || '#2A6450', points: s.points || [] }))
      : [{ name: o.name || '', color: o.color || '#2A6450', points: points || [] }];
    const all = [];
    series.forEach((s) => s.points.forEach((p) => all.push(p)));
    if (all.length < 2) {
      host.innerHTML = '<div class="chart-empty">Sin datos disponibles</div>';
      return;
    }
    const single = series.length === 1;
    const cs = window.getComputedStyle(host);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const W = Math.max(280, (host.clientWidth || 520) - padX);
    const H = o.height || 196;
    const legendH = single ? 0 : 20;
    const padL = 52, padR = 12, padT = 10, padB = 24;
    const iw = W - padL - padR;
    const ih = H - padT - padB - legendH;
    const xs = all.map((p) => p.t);
    const ys = all.map((p) => p.v);
    const t0 = Math.min.apply(null, xs);
    const t1 = Math.max.apply(null, xs);
    let v0 = Math.min.apply(null, ys);
    let v1 = Math.max.apply(null, ys);
    if (v0 === v1) { v0 = v0 * 0.98; v1 = (v1 * 1.02) || 1; }
    const span = v1 - v0;
    v0 -= span * 0.12;
    v1 += span * 0.12;
    if (Math.min.apply(null, ys) >= 0 && v0 < 0) v0 = 0;

    const X = (t) => padL + (t1 === t0 ? iw / 2 : ((t - t0) / (t1 - t0)) * iw);
    const Y = (v) => padT + ih - ((v - v0) / (v1 - v0)) * ih;

    const uid = 'g' + ++chartSeq;
    const color = o.color || '#2A6450';
    const fmtY = o.fmtY || ((v) => fnum(v, 2));

    const paths = series.map((s) => {
      let d = '';
      for (let i = 0; i < s.points.length; i++) {
        d += (i ? 'L' : 'M') + X(s.points[i].t).toFixed(2) + ' ' + Y(s.points[i].v).toFixed(2);
      }
      return d;
    });
    const area = single
      ? paths[0] + 'L' + X(t1).toFixed(2) + ' ' + (padT + ih) + 'L' + X(t0).toFixed(2) + ' ' + (padT + ih) + 'Z'
      : '';

    let grid = '';
    let labels = '';
    for (let i = 0; i <= 3; i++) {
      const v = v0 + ((v1 - v0) * i) / 3;
      const y = Y(v).toFixed(1);
      grid += '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y +
        '" stroke="#E9DFCD" stroke-width="1" stroke-dasharray="' + (i === 0 ? '0' : '3 4') + '"/>';
      labels += '<text class="yl" x="' + (padL - 9) + '" y="' + (Number(y) + 3.5) +
        '" text-anchor="end" font-size="9.5" fill="#9A8F7B" font-family="inherit">' + fmtY(v) + '</text>';
    }

    let xl = '';
    const ticks = 4;
    for (let i = 0; i < ticks; i++) {
      const t = t0 + ((t1 - t0) * i) / (ticks - 1);
      const anchor = i === 0 ? 'start' : i === ticks - 1 ? 'end' : 'middle';
      xl += '<text class="xl" x="' + X(t).toFixed(1) + '" y="' + (H - 7) +
        '" text-anchor="' + anchor + '" font-size="9.5" fill="#9A8F7B" font-family="inherit">' +
        (o.fmtX ? o.fmtX(t, i) : dateShort(new Date(t))) + '</text>';
    }

    let pathsSvg = '';
    series.forEach((s, i) => {
      const stroke = s.color || color;
      if (single) {
        pathsSvg += '<path d="' + area + '" fill="url(#' + uid + ')"/>';
      }
      pathsSvg += '<path d="' + paths[i] + '" fill="none" stroke="' + stroke + '" stroke-width="' +
        (single ? 1.9 : 1.5) + '" stroke-linejoin="round" stroke-linecap="round"/>';
    });

    const svg =
      '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" height="' + H + '" preserveAspectRatio="none">' +
      '<defs><linearGradient id="' + uid + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="' + (series[0].color || color) + '" stop-opacity="0.20"/>' +
      '<stop offset="100%" stop-color="' + (series[0].color || color) + '" stop-opacity="0.01"/>' +
      '</linearGradient></defs>' +
      grid + labels + xl + pathsSvg +
      '<line class="cx" x1="0" y1="' + padT + '" x2="0" y2="' + (padT + ih) + '" stroke="' + color +
      '" stroke-width="1" stroke-dasharray="3 3" opacity="0"/>' +
      (single ? '<circle class="cp" r="3.6" fill="#FFFDF7" stroke="' + color + '" stroke-width="2" opacity="0"/>' : '') +
      '<rect x="' + padL + '" y="' + padT + '" width="' + iw + '" height="' + ih + '" fill="transparent"/>' +
      '</svg>';

    host.innerHTML = svg;

    if (!single) {
      const lg = document.createElement('div');
      lg.className = 'chart-legend';
      lg.innerHTML = series.map((s) =>
        '<span><i style="background:' + s.color + '"></i>' + esc(s.name) + '</span>').join('');
      host.appendChild(lg);
    }

    const tip = document.createElement('div');
    tip.className = 'chart-tip';
    host.appendChild(tip);

    const svgEl = host.querySelector('svg');
    const cx = host.querySelector('.cx');
    const cp = host.querySelector('.cp');
    const overlay = host.querySelector('rect[fill="transparent"]');
    const base = series[0].points;

    function nearest(list, t) {
      let best = null, bd = Infinity;
      for (let i = 0; i < list.length; i++) {
        const d = Math.abs(list[i].t - t);
        if (d < bd) { bd = d; best = list[i]; }
      }
      return best;
    }

    function move(ev) {
      const box = svgEl.getBoundingClientRect();
      const scale = W / box.width;
      const mx = (ev.clientX - box.left) * scale;
      let best = 0, bd = Infinity;
      for (let i = 0; i < base.length; i++) {
        const d = Math.abs(X(base[i].t) - mx);
        if (d < bd) { bd = d; best = i; }
      }
      const t = base[best].t;
      const px = X(t);
      cx.setAttribute('x1', px); cx.setAttribute('x2', px); cx.setAttribute('opacity', '0.55');

      let text;
      if (single) {
        const p = base[best];
        const py = Y(p.v);
        if (cp) { cp.setAttribute('cx', px); cp.setAttribute('cy', py); cp.setAttribute('opacity', '1'); }
        text = (o.fmtTip || fmtY)(p.v) + ' · ' + dateLong(new Date(t));
        tip.style.top = (py / scale) + 'px';
      } else {
        text = series.map((s) => {
          const p = nearest(s.points, t);
          return p ? '<i style="background:' + s.color + '"></i>' + esc(s.name) + ': ' + (o.fmtTip || fmtY)(p.v) : '';
        }).filter(Boolean).join('<br>') + '<br><span class="tip-date">' + dateLong(new Date(t)) + '</span>';
        tip.style.top = '44px';
      }
      tip.innerHTML = text;
      tip.style.left = (px / scale) + 'px';
      tip.classList.add('is-on');
      if (!single) tip.classList.add('is-multi');
    }

    function leave() {
      cx.setAttribute('opacity', '0');
      if (cp) cp.setAttribute('opacity', '0');
      tip.classList.remove('is-on');
    }

    overlay.addEventListener('mousemove', move);
    overlay.addEventListener('mouseleave', leave);
  }

  function drawCharts() {
    if (!S.lastUpdate) return;
    chart($('#chartHashprice'), S.data.hashprice.slice(-220), {
      color: '#2A6450', fmtY: (v) => usd(v, 4), fmtTip: (v) => usd(v, 5)
    });
    chart($('#chartDifficulty'), S.data.difficulty, {
      color: '#B0803A', fmtY: (v) => fnum(v / 1e12, 0) + 'T', fmtTip: (v) => fnum(v / 1e12, 2) + ' T'
    });
    chart($('#chartHashrate'), S.data.hashrate, {
      color: '#2A6450', fmtY: (v) => fnum(v, 0) + ' EH', fmtTip: (v) => fnum(v, 1) + ' EH/s'
    });
    chart($('#chartPrice'), S.data.price, {
      color: '#8A5A2B', fmtY: (v) => '$' + fnum(v / 1000, 0) + 'k', fmtTip: (v) => usd(v, 0)
    });
    if ($('#chartEnergy').offsetParent !== null) drawEnergyChart();
  }

  function drawEnergyChart() {
    const host = $('#chartEnergy');
    if (!host || host.offsetParent === null) return;
    const e = econ();
    const pts = [];
    for (let k = 2; k <= 20; k++) {
      const rate = k / 100;
      const energyDay = Calc.energyUsdPerDay(e.rig.th, e.rig.jth, rate);
      pts.push({ t: rate * 100, v: e.revNetDay - energyDay - e.otherDay });
    }
    chart(host, pts, {
      color: '#1B4A3B',
      height: 300,
      fmtY: (v) => usd(v, 0),
      fmtTip: (v) => usd(v, 2) + '/día',
      fmtX: (t) => usd(t / 100, 2)
    });
  }

  /* ---------------------------------------------------------------- */
  /* Render — estado del encabezado                                    */
  /* ---------------------------------------------------------------- */
  function setLive(text, cls) {
    const el = $('#liveText');
    const chip = $('#liveChip');
    if (el) el.textContent = text;
    if (chip) {
      const dot = $('.dot', chip);
      if (dot) dot.className = 'dot ' + (cls || '');
    }
  }

  function tickLive() {
    if (!S.lastUpdate) return;
    const sec = Math.round((Date.now() - S.lastUpdate) / 1000);
    const txt = sec < 5 ? 'Datos en vivo' : sec < 60 ? 'Hace ' + sec + ' s' : 'Hace ' + Math.round(sec / 60) + ' min';
    setLive(txt, S.errors.length ? 'is-warn' : 'is-live');
    const src = $('#sourceText');
    if (src) {
      src.textContent = S.errors.length
        ? S.errors.length + ' fuente(s) con error'
        : 'data.hashrateindex.com · ' + (S.meta ? 'v' + S.meta.version : 'HashPrice Studio');
    }
    const dot = $('#sourceDot');
    if (dot) dot.className = 'dot ' + (S.errors.length ? 'is-error' : 'is-live');
    updateMktNote();

    const bar = $('#errorBar');
    if (bar) {
      if (S.errors.length) {
        bar.className = 'alert';
        bar.innerHTML = '<b>No se pudieron cargar:</b> ' + esc(S.errors.join(' · ')) +
          '<br>La app conserva los últimos datos válidos y reintenta en el próximo ciclo.';
      } else {
        bar.className = 'alert hidden';
      }
    }
  }

  /* ---------------------------------------------------------------- */
  /* Render — navegación                                               */
  /* ---------------------------------------------------------------- */
  const VIEW_TITLES = {
    panel: ['Panel general', 'Estado de la red y rentabilidad de tu operación en tiempo real.'],
    rentabilidad: ['Rentabilidad', 'Proyección de ingresos, costo energético y ganancia neta.'],
    equipos: ['Equipos', 'Catálogo de ASIC SHA-256 de Bitmain, Avalon y Whatsminer.'],
    marketplace: ['Marketplace', 'Qué se mueve, qué conviene y dónde comprar con los precios de hoy.'],
    energia: ['Energía', 'Consumo eléctrico, factura mensual y tarifas de equilibrio.'],
    red: ['Red Bitcoin', 'Dificultad, hashrate, precio y ajustes de la red.'],
    ajustes: ['Ajustes', 'Preferencias de cálculo y origen de los datos.']
  };

  function goView(view) {
    S.view = view;
    document.body.setAttribute('data-view', view);
    $$('.nav-item').forEach((b) => b.classList.toggle('is-active', b.dataset.view === view));
    $$('.view').forEach((v) => v.classList.toggle('hidden', v.id !== 'view-' + view));
    const t = VIEW_TITLES[view] || ['', ''];
    $('#pageTitle').textContent = t[0];
    $('#pageSub').textContent = t[1];
    const content = $('.content');
    if (content) content.scrollTop = 0;
    if (view === 'energia') drawEnergyChart();
    if (view === 'rentabilidad') drawProjectionChart();
    if (view === 'equipos') { renderBrandTabs(); renderRigGrid(); renderMarket(); }
    if (view === 'marketplace') renderMarketplace();
    if (view === 'panel' || view === 'red') drawCharts();
  }

  /* ---------------------------------------------------------------- */
  /* Render — KPI y panel                                              */
  /* ---------------------------------------------------------------- */
  function kpi(label, value, sub, extra, key, cls) {
    return '<article class="kpi" ' + (key ? 'data-kpi="' + key + '"' : '') + '>' +
      '<p class="kpi-label">' + esc(label) + '</p>' +
      '<p class="kpi-value ' + (cls || '') + '">' + value + '</p>' +
      '<p class="kpi-sub">' + (sub || '') + '</p>' +
      (extra || '') + '</article>';
  }

  function renderPanel() {
    const n = netCtx();
    const e = econ();
    const ov = n.ov || {};

    const adj = Number(ov.estDiffAdj);
    const adjDate = ov.estDiffAdjDate ? new Date(ov.estDiffAdjDate) : null;
    const halvingDays = isFinite(ov.nextHalvingCount) ? Math.round((ov.nextHalvingCount * 600) / 86400) : null;

    const grid = $('#panelKpis');
    if (grid) {
      grid.innerHTML = [
        kpi('Hashprice', usd(n.hashpriceIdx, 5) + '<small>/TH·día</small>',
          '<span class="delta ' + (n.hashpriceDelta >= 0 ? 'up' : 'down') + '">' + signed(n.hashpriceDelta, 2) + '%</span> 24 h',
          '', 'hashprice'),
        kpi('Ganancia neta', usd(e.day.net, 2),
          btc(e.day.netBtc) + ' · por día',
          '', 'netday', e.day.net >= 0 ? 'is-pos' : 'is-neg'),
        kpi('Precio BTC', usd(n.price, 0), n.price ? 'Último cierre diario' : 'Sin datos'),
        kpi('Dificultad', fnum(n.diff / 1e12, 2) + '<small>T</small>', 'Ajuste estimado ' + signed(adj, 2) + '%'),
        kpi('Hashrate red', fnum(n.hashrateEH, 1) + '<small>EH/s</small>', 'Media móvil 7 días'),
        kpi('Recompensa/bloque', fnum(n.reward, 4) + '<small>BTC</small>',
          'Subsidio ' + fnum(n.subsidy, 3) + ' + ' + fnum(n.fees, 4) + ' comisiones')
      ].join('');
    }

    const note = $('#summaryNote');
    if (note) {
      note.textContent = e.rig.rig
        ? (e.rig.count > 1 ? e.rig.count + ' × ' : '') + e.rig.rig.brandLabel + ' ' + e.rig.rig.name
        : 'Configuración manual';
    }

    const body = $('#panelSummaryBody');
    if (body) {
      const pos = e.day.net >= 0;
      const share = isFinite(e.energyShare) ? Math.min(100, Math.max(0, e.energyShare)) : 100;
      body.innerHTML =
        '<div class="summary-hero">' +
          '<div class="hero-main">' +
            '<span class="hero-label">Ganancia neta diaria</span>' +
            '<span class="hero-value ' + (pos ? 'is-pos' : 'is-neg') + '">' + usd(e.day.net, 2) + '</span>' +
            '<span class="hero-btc">' + btc(e.day.grossBtc) + ' brutos · ' + fnum(e.rig.th, 0) + ' TH/s · ' +
              fnum(e.rig.kw, 1) + ' kW</span>' +
          '</div>' +
          '<span class="hero-badge ' + (pos ? '' : 'is-neg') + '">' +
            (pos ? 'Margen ' + pct(e.day.marginPct, 0) : 'Operación en pérdida') + '</span>' +
        '</div>' +
        '<div class="bar" style="margin-top:14px">' +
          '<i class="b-nrg" style="width:' + share + '%"></i>' +
          '<i class="b-net" style="width:' + Math.max(0, 100 - share) + '%"></i>' +
        '</div>' +
        '<div class="legend"><span><i style="background:#C98A3E"></i>Energía ' + usd(e.energyDay, 2) + '</span>' +
        '<span><i style="background:#1B4A3B"></i>Neto ' + usd(Math.max(0, e.day.net), 2) + '</span>' +
        '<span style="margin-left:auto;color:#8A7F6C">Ingreso bruto ' + usd(e.revNetDay, 2) + '</span></div>' +
        '<div class="stat-list" style="margin-top:12px">' +
          statRow('Ingreso bruto (después de pool)', usd(e.revNetDay, 2), 'pos') +
          statRow('Costo de energía', e.energyDay > 0 ? '-' + usd(e.energyDay, 2) : 'Sin costo', 'neg') +
          statRow('Ganancia neta / semana', usd(e.week.net, 2), e.week.net >= 0 ? 'pos' : 'neg') +
          statRow('Ganancia neta / año (proyectada)', usd(e.year.net, 2), e.year.net >= 0 ? 'pos' : 'neg') +
          (e.resale > 0
            ? statRow('Valor de flota (mercado)', usd(e.resale, 0), e.resale >= e.capex ? 'pos' : 'neg',
                e.resaleNote)
            : '') +
          statRow('Ajuste de dificultad', signed(adj, 2) + '%', null,
            adjDate ? 'en ' + dateShort(adjDate) : '') +
          statRow('Próximo halving', halvingDays !== null ? fnum(halvingDays, 0) + ' días' : '—', null,
            isFinite(ov.nextHalvingCount) ? fnum(ov.nextHalvingCount, 0) + ' bloques' : '') +
        '</div>';
    }

    renderAdjTable($('#panelAdj'), enrichAdj(S.data.adj.slice(0, 8)), $('#adjNote'));
  }

  function statRow(k, v, cls, hint) {
    return '<div class="stat-row"><span class="k">' + esc(k) + '</span>' +
      '<span class="v ' + (cls || '') + '">' + v +
      (hint ? '<span class="hint">' + esc(hint) + '</span>' : '') + '</span></div>';
  }

  function renderAdjTable(host, rows, note) {
    if (!host) return;
    if (!rows || !rows.length) {
      host.innerHTML = '<div class="chart-empty">Sin historial disponible</div>';
      if (note) note.textContent = '—';
      return;
    }
    if (note) note.textContent = 'Últimos ' + rows.length + ' retargets';
    host.innerHTML = '<table><thead><tr><th>Fecha</th><th class="num">Variación</th>' +
      '<th class="num">Dificultad resultante</th></tr></thead><tbody>' +
      rows.map((r) => {
        const dir = r.v >= 0 ? 'pos' : 'neg';
        const arrow = r.v >= 0 ? '▲' : '▼';
        return '<tr><td class="strong">' + dateLong(new Date(r.t)) + '</td>' +
          '<td class="num ' + dir + '">' + arrow + ' ' + signed(r.v, 2) + '%</td>' +
          '<td class="num">' + fnum(r.diff ? r.diff / 1e12 : 0, 2) + ' T</td></tr>';
      }).join('') + '</tbody></table>';
  }

  /* ---------------------------------------------------------------- */
  /* Render — carga de ajustes (dificultad resultante)                 */
  /* ---------------------------------------------------------------- */
  function enrichAdj(rows) {
    // calcula dificultad absoluta aproximada a partir del porcentaje acumulado
    const diffNow = netCtx().diff || 0;
    let acc = diffNow;
    return rows.map((r) => {
      const row = { t: r.t, v: r.v, diff: acc };
      acc = r.v !== 0 ? acc / (1 + r.v / 100) : acc;
      return row;
    });
  }

  /* ---------------------------------------------------------------- */
  /* Render — equipos                                                  */
  /* ---------------------------------------------------------------- */
  function renderBrandTabs() {
    const host = $('#brandTabs');
    if (!host) return;
    host.innerHTML = BRANDS.map((b) => {
      const count = S.catalog.filter((r) => r.brand === b.key && r.th >= 85).length;
      return '<button class="tab ' + (S.brand === b.key ? 'is-active' : '') +
        '" data-action="brand" data-brand="' + b.key + '">' + esc(b.label) +
        ' <span style="color:#8A7F6C;font-weight:400">' + esc(b.sub) + '</span>' +
        '<span class="tab-count">' + count + '</span></button>';
    }).join('');
  }

  function visibleRigs() {
    const q = S.search.trim().toLowerCase();
    return S.catalog.filter((r) => {
      if (r.brand !== S.brand) return false;
      if (S.only85 && r.th < 85) return false;
      if (q && (r.name + ' ' + r.brandLabel + ' ' + r.slug).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
  }

  function renderRigGrid() {
    const host = $('#rigGrid');
    if (!host) return;
    const e = econ();
    let list = visibleRigs();
    if (S.rigSort === 'market') {
      list = list.slice().sort((a, b) => {
        const pa = effectivePerTh(a).value;
        const pb = effectivePerTh(b).value;
        const d = (pa === null ? 1e9 : pa) - (pb === null ? 1e9 : pb);
        return d !== 0 ? d : b.th - a.th;
      });
    } else if (S.rigSort === 'profit') {
      list = list.slice().sort((a, b) => profitFor(b, e) - profitFor(a, e));
    }
    const cnt = $('#rigCount');
    const suffix = S.rigSort === 'market' ? 'por $/TH de mercado'
      : S.rigSort === 'profit' ? 'por ganancia diaria' : 'por hashrate';
    if (cnt) cnt.textContent = list.length + ' equipos · ' + suffix;
    if (!list.length) {
      host.innerHTML = '<div class="empty-state">No hay equipos que coincidan con el filtro.<br>' +
        'Prueba con otro término o activa “Ocultar equipos &lt; 85 TH”.</div>';
      return;
    }
    host.innerHTML = list.map((r) => {
      const profit = profitFor(r, e);
      const active = S.selected && S.selected.slug === r.slug;
      const idx = marketPerTh(r.jth);
      const mt = matchListing(r);
      const unit = idx ? idx * r.th : null;
      const marketRow =
        '<div class="rig-market">' +
          '<span class="rm-idx">Índice <b>' + (idx ? usd(idx, 2) + '/TH' : '—') + '</b></span>' +
          '<span class="rm-unit">' + (unit ? '≈ ' + usd(unit, 0) : 'sin cotización') + '</span>' +
        '</div>' +
        (mt
          ? '<div class="rig-offer"><span class="ro-name">' + esc(VENUE_LABEL[mt.venue] || mt.venue) + '</span>' +
            '<span class="ro-price">' + usd(mt.priceUsd, 0) + '</span>' +
            '<span class="ro-th">' + fnum(mt.th, 0) + 'TH' + (mt.thSource === 'ficha' ? '*' : '') + '</span>' +
            '<a class="ro-go" href="#" data-action="detail" data-slug="' + esc(r.slug) +
            '" data-venue="' + esc(mt.venue) + '" title="Ver ficha del vendedor">↗</a></div>'
          : '<div class="rig-offer is-empty">Sin oferta activa</div>');
      return '<article class="rig-card ' + (active ? 'is-active' : '') + '" data-action="pick" data-slug="' +
        esc(r.slug) + '" data-rig data-th="' + r.th + '" data-watts="' + r.watts + '">' +
        '<div class="rig-top"><span class="rig-badge">' + esc(r.brandSub) + '</span>' +
        '<span class="rig-name">' + esc(r.name) + '</span></div>' +
        '<div class="rig-specs">' +
          '<div><span class="lab">Hashrate</span><b>' + fnum(r.th, r.th % 1 ? 1 : 0) + '</b> TH</div>' +
          '<div><span class="lab">Potencia</span><b>' + fnum(r.watts, 0) + '</b> W</div>' +
          '<div><span class="lab">Eficiencia</span><b>' + fnum(r.jth, 1) + '</b> J/TH</div>' +
        '</div>' +
        marketRow +
        '<div class="rig-profit"><span class="p-lab">Neto por unidad / día</span>' +
          '<span class="p-val ' + (profit >= 0 ? 'pos' : 'neg') + '">' + usd(profit, 2) + '</span></div>' +
        '</article>';
    }).join('');
  }

  function profitFor(rig, e) {
    const rev = rig.th * e.hashprice;
    const fee = 1 - clampVal('poolFee', S.settings.poolFee) / 100;
    const energy = Calc.energyUsdPerDay(rig.th, rig.jth, clampVal('energy', S.settings.energy));
    return rev * fee - energy;
  }

  function updateRigProfits() {
    const e = econ();
    $$('.rig-card').forEach((card) => {
      const th = Number(card.dataset.th);
      const watts = Number(card.dataset.watts);
      const profit = profitFor({ th: th, jth: watts / th }, e);
      const el = $('.p-val', card);
      if (el) {
        el.textContent = usd(profit, 2);
        el.className = 'p-val ' + (profit >= 0 ? 'pos' : 'neg');
      }
    });
  }

  /* ---------------------------------------------------------------- */
  /* Render — formulario de cálculo                                    */
  /* ---------------------------------------------------------------- */
  function renderCalcForm() {
    const host = $('#calcForm');
    if (!host) return;
    host.innerHTML =
      '<div class="field"><label for="rigSelect">Equipo activo</label>' +
        '<select id="rigSelect" data-select="rig"></select>' +
        '<span class="help" id="rigSelectHelp">—</span></div>' +

      '<div class="field"><label>Base del cálculo</label>' +
        '<div class="segmented" data-group="mode">' +
          '<button data-action="mode" data-mode="rigs">Cantidad de equipos</button>' +
          '<button data-action="mode" data-mode="hash">TH/s manuales</button>' +
        '</div></div>' +

      '<div class="field" id="grpRigs"><label for="inpCount">Número de equipos</label>' +
        '<div class="stepper">' +
          '<button data-action="step" data-delta="-1" aria-label="Restar">−</button>' +
          '<input id="inpCount" data-bind="count" type="number" min="1" step="1" inputmode="numeric">' +
          '<button data-action="step" data-delta="1" aria-label="Sumar">+</button>' +
        '</div><span class="help" id="helpCount">—</span></div>' +

      '<div class="field hidden" id="grpHash"><label for="inpTH">Hashrate total (TH/s)</label>' +
        '<input id="inpTH" data-bind="manualTH" type="number" min="1" step="10" inputmode="decimal">' +
        '<span class="help" id="helpHash">—</span></div>' +

      '<div class="row-2">' +
        '<div class="field"><label for="inpEnergy">Energía (USD/kWh)</label>' +
          '<input id="inpEnergy" data-bind="energy" type="number" min="0" step="0.005" inputmode="decimal"></div>' +
        '<div class="field"><label for="inpFee">Comisión pool (%)</label>' +
          '<input id="inpFee" data-bind="poolFee" type="number" min="0" max="20" step="0.1" inputmode="decimal"></div>' +
      '</div>' +

      '<div class="row-2">' +
        '<div class="field"><label for="inpOther">Otros costos (USD/día)</label>' +
          '<input id="inpOther" data-bind="otherDay" type="number" min="0" step="0.5"></div>' +
        '<div class="field"><label for="inpCapex">CAPEX (USD/TH)</label>' +
          '<input id="inpCapex" data-bind="capexPerTH" type="number" min="0" step="1"></div>' +
      '</div>' +

      '<div class="field" style="margin-top:-4px"><label>Origen del CAPEX</label>' +
        '<div class="segmented" data-group="capex">' +
          '<button data-action="capex-source" data-source="manual">Manual</button>' +
          '<button data-action="capex-source" data-source="market">Mercado automático</button>' +
        '</div></div>' +
      '<p class="help" id="capexHint" style="margin-top:-8px">—</p>' +

      '<div class="field"><label>Escenario de dificultad (%/mes)</label>' +
        '<input data-bind="diffGrowth" type="number" step="0.5" min="-20" max="20">' +
        '<span class="help">Positivo = más competencia, menos ingreso por TH. Rango admitido: −20 % a +20 % mensual.</span></div>' +

      '<div class="field"><label>Escenario de precio BTC (%/año)</label>' +
        '<input data-bind="priceGrowth" type="number" step="1" min="-95" max="300">' +
        '<span class="help">Solo afecta las proyecciones, no el dato de hoy. Rango admitido: −95 % a +300 % anual.</span></div>' +

      '<button class="btn btn-ghost btn-block" data-action="reset">Restablecer supuestos</button>';

    const sel = $('#rigSelect');
    if (sel) {
      fillRigSelect();
    }
    syncForms();
  }

  /** Rellena el selector de equipos sin tocar el resto del formulario. */
  function fillRigSelect() {
    const sel = $('#rigSelect');
    if (!sel) return;
    const groups = BRANDS.map((b) => {
      const items = S.catalog.filter((r) => r.brand === b.key)
        .map((r) => '<option value="' + esc(r.slug) + '">' + esc(r.name) + ' · ' +
          fnum(r.th, 0) + ' TH</option>')
        .join('');
      return items ? '<optgroup label="' + esc(b.label) + ' · ' + esc(b.sub) + '">' + items + '</optgroup>' : '';
    }).join('');
    sel.innerHTML = groups;
    if (S.selected) sel.value = S.selected.slug;
  }

  function syncForms() {
    const st = S.settings;
    $$('[data-bind]').forEach((el) => {
      if (el === document.activeElement) return;
      const k = el.dataset.bind;
      el.value = st[k];
    });
    $$('[data-group="mode"] button').forEach((b) => b.classList.toggle('is-active', b.dataset.mode === st.mode));
    const gr = $('#grpRigs'), gh = $('#grpHash');
    if (gr) gr.classList.toggle('hidden', st.mode !== 'rigs');
    if (gh) gh.classList.toggle('hidden', st.mode !== 'hash');

    const sel = $('#rigSelect');
    if (sel && S.selected) sel.value = S.selected.slug;

    const e = econ();
    const hc = $('#helpCount');
    if (hc) hc.textContent = S.selected
      ? fnum(e.rig.th, 0) + ' TH/s · ' + fnum(e.rig.kw, 2) + ' kW · ' + fnum(e.rig.jth, 1) + ' J/TH'
      : '—';
    const hh = $('#helpHash');
    if (hh) hh.textContent = S.selected
      ? 'Potencia estimada con la eficiencia del ' + S.selected.name + ': ' + fnum(S.selected.jth, 1) + ' J/TH'
      : '—';
    const rh = $('#rigSelectHelp');
    if (rh) {
      rh.textContent = S.selected
        ? S.selected.brandLabel + ' ' + S.selected.name + ' · ' + fnum(S.selected.th, 0) + ' TH · ' +
          fnum(S.selected.watts, 0) + ' W'
        : 'Sin equipos cargados';
    }
    const ch = $('#capexHint');
    if (ch && S.selected) {
      if (st.capexSource === 'market') {
        ch.innerHTML = 'CAPEX automático: <b>' + usd(e.capexPerTH, 2) + '/TH</b> · ' +
          (e.capexRef === 'index'
            ? 'índice ASIC, tramo ' + bucketFor(S.selected.jth).label
            : 'mejor oferta en ' + esc(e.capexRef)) + '.';
      } else {
        const ref = S.data.roi[S.selected.slug];
        ch.innerHTML = ref
          ? 'Referencia histórica: ' + usd(ref, 0) + '/TH · ' +
            '<a href="#" data-action="use-capex" style="color:#2A6450">usar</a> · ' +
            '<a href="#" data-action="capex-source" data-source="market" style="color:#2A6450">precio de mercado</a>'
          : 'Introduce tu costo real de compra para estimar el retorno.';
      }
    }

    const cx = $('[data-bind="capexPerTH"]');
    if (cx) {
      const useMarket = st.capexSource === 'market';
      cx.disabled = useMarket;
      if (useMarket) cx.value = Math.round(e.capexPerTH * 100) / 100;
    }
    $$('[data-group="capex"] button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.source === (st.capexSource || 'manual'));
    });
  }

  /* ---------------------------------------------------------------- */
  /* Render — resultados de rentabilidad                               */
  /* ---------------------------------------------------------------- */
  function renderCalcResults() {
    const host = $('#calcResults');
    if (!host) return;
    const e = econ();
    const pos = e.day.net >= 0;
    const limitApplied = rawOr('diffGrowth') !== e.diffGrowthPctMonth ||
      rawOr('priceGrowth') !== e.priceGrowthPctYear ||
      rawOr('poolFee') !== e.poolFeePct ||
      rawOr('energy') !== e.energyRate;
    const periods = [
      ['1 día', e.day], ['7 días', e.week], ['30 días', e.month], ['Año 1 · 365 d', e.year]
    ];

    const capexRow = e.capex > 0
      ? statRow('Inversión (CAPEX)', usd(e.capex, 0), null,
          usd(e.capexPerTH, 2) + '/TH · ' +
          (e.capexRef === 'manual' ? 'manual' : e.capexRef === 'index' ? 'índice ASIC' : esc(e.capexRef)))
      : statRow('Inversión (CAPEX)', 'No definida', null, 'Activa el CAPEX de mercado o introdúcelo');

    const resaleRow = e.resale > 0
      ? statRow('Valor de reventa hoy', usd(e.resale, 0), e.resale >= e.capex ? 'pos' : 'neg', e.resaleNote)
      : '';

    const paybackRow = e.payback !== null
      ? statRow('Retorno de inversión', fnum(e.payback, 0) + ' días', e.payback < 400 ? 'pos' : 'neg',
          fnum(e.payback / 30, 1) + ' meses')
      : statRow('Retorno de inversión', '—', null, pos ? 'Define el CAPEX' : 'Sin ganancia neta');

    host.innerHTML =
      '<div class="result-hero">' +
        '<p class="rh-label">Ganancia neta diaria</p>' +
        '<p class="rh-value ' + (pos ? '' : 'is-neg') + '">' + usd(e.day.net, 2) + '</p>' +
        '<p class="rh-sub">' + btc(e.day.netBtc) + ' · margen ' + pct(e.day.marginPct, 1) +
          ' · ' + fnum(e.rig.th, 0) + ' TH/s</p>' +
        '<div class="rh-chips">' +
          '<span class="rh-chip">Semana ' + usd(e.week.net, 2) + '</span>' +
          '<span class="rh-chip">Mes ' + usd(e.month.net, 2) + '</span>' +
          '<span class="rh-chip">Año 1 ' + usd(e.year.net, 0) + '</span>' +
        '</div>' +
      '</div>' +

      '<article class="card"><header class="card-head"><h2>Proyección de resultados</h2>' +
        '<span class="card-note">Dificultad ' + signed(e.diffGrowthPctMonth, 1) + '%/mes · precio ' +
        signed(e.priceGrowthPctYear, 0) + '%/año' +
        (limitApplied ? ' · límite aplicado' : '') + '</span></header>' +
        '<div class="table-wrap"><table><thead><tr>' +
          '<th>Periodo</th><th class="num">Ingreso bruto</th><th class="num">Energía</th>' +
          '<th class="num">Otros</th><th class="num">Ganancia neta</th><th class="num">BTC</th>' +
        '</tr></thead><tbody>' +
        periods.map((p) => {
          const r = p[1];
          const eCell = r.energy > 0
            ? '<td class="num neg">-' + usd(r.energy, 2) + '</td>'
            : '<td class="num">' + usd(0, 2) + '</td>';
          return '<tr><td class="strong">' + p[0] + '</td>' +
            '<td class="num">' + usd(r.grossUsd, 2) + '</td>' +
            eCell +
            '<td class="num">' + (r.other ? '-' + usd(r.other, 2) : '—') + '</td>' +
            '<td class="num ' + (r.net >= 0 ? 'pos' : 'neg') + '">' + usd(r.net, 2) + '</td>' +
            '<td class="num">' + fnum(r.grossBtc, 6) + '</td></tr>';
        }).join('') +
        '</tbody></table></div></article>' +

      '<article class="card"><header class="card-head"><h2>Ganancia acumulada · 12 meses</h2>' +
        '<span class="card-note">Con el escenario configurado</span></header>' +
        '<div class="chart-host" id="chartProjection"></div></article>' +

      '<div class="grid-3">' +
        '<div class="mini"><p class="m-label">Ingreso bruto / día</p>' +
          '<p class="m-value">' + usd(e.revNetDay, 2) + '</p>' +
          '<p class="m-sub">' + fnum(e.hashprice * 1000, 2) + ' $/PH·día</p></div>' +
        '<div class="mini"><p class="m-label">Energía / día</p>' +
          '<p class="m-value">' + usd(e.energyDay, 2) + '</p>' +
          '<p class="m-sub">' + fnum(e.kwhDay, 1) + ' kWh · ' + fnum(e.rig.kw, 2) + ' kW</p></div>' +
        '<div class="mini"><p class="m-label">Ganancia neta / año</p>' +
          '<p class="m-value ' + (e.year.net >= 0 ? 'pos' : 'neg') + '">' + usd(e.year.net, 0) + '</p>' +
          '<p class="m-sub">Proyección con escenario</p></div>' +
      '</div>' +

      '<article class="card"><header class="card-head"><h2>Desglose técnico</h2>' +
        '<span class="card-note">' + (e.source === 'hashprice' ? 'Índice hashprice' : 'Cálculo por dificultad') +
        '</span></header><div class="card-body"><div class="stat-list">' +
        statRow('Hashrate configurado', fnum(e.rig.th, 0) + ' TH/s', null,
          e.rig.count ? e.rig.count + ' equipos' : 'manual') +
        statRow('Potencia total', fnum(e.rig.kw, 2) + ' kW', null, fnum(e.rig.watts, 0) + ' W') +
        statRow('Eficiencia', fnum(e.rig.jth, 2) + ' J/TH', null, fnum(e.kwhDay, 1) + ' kWh/día') +
        statRow('Hashprice usado', usd(e.hashprice, 5) + ' /TH·día', null,
          e.source === 'hashprice' ? 'índice de la fuente' : 'derivado de dificultad') +
        statRow('Ingreso bruto / día', usd(e.revUsdDay, 2), 'pos', fnum(e.revBtcDay, 8) + ' BTC') +
        statRow('Comisión de pool', '-' + usd(e.revUsdDay - e.revNetDay, 2), 'neg',
          pct(e.poolFeePct, 1)) +
        (e.energyDay > 0
          ? statRow('Costo de energía / día', '-' + usd(e.energyDay, 2), 'neg', usd(e.energyRate, 3) + '/kWh')
          : statRow('Costo de energía / día', 'Sin costo eléctrico', null, 'tarifa 0')) +
        statRow('Ganancia neta / día', usd(e.day.net, 2), pos ? 'pos' : 'neg') +
        statRow('Tarifa de equilibrio', usd(e.beEnergy, 3) + '/kWh', null, 'para no perder dinero') +
        statRow('Hashprice de equilibrio', usd(e.beHashprice, 5), null, 'cubre energía y otros') +
        capexRow + resaleRow + paybackRow +
        '</div></div></article>' +

      '<div class="note-box">La fila «Año 1» acumula 365 días aplicando la dificultad mes a mes y la ' +
        'variación de precio configurada: no es «ganancia diaria × 365». Con dificultad y precio ' +
        'constantes, el año equivale a 365 veces el día. Los cálculos usan la dificultad y la ' +
        'recompensa por bloque de Hashrate Index y no descuentan impuestos ni depreciación.</div>';

    drawProjectionChart();
  }

  /** Curva de ganancia acumulada a 12 meses con el escenario vigente. */
  function drawProjectionChart() {
    const host = $('#chartProjection');
    if (!host || host.offsetParent === null) return;
    const e = econ();
    const st = S.settings;
    const g = e.diffGrowthPctMonth / 100;
    const pg = e.priceGrowthPctYear / 100;
    const fee = 1 - e.poolFeePct / 100;
    const price = e.net.price;
    const pts = [];
    let acc = 0;
    for (let d = 1; d <= 365; d++) {
      const df = g !== 0 ? Math.pow(1 + g, -d / 30) : 1;
      const pf = pg !== 0 ? Math.pow(1 + pg, d / 365) : 1;
      acc += e.revBtcDay * df * fee * price * pf - e.energyDay - e.otherDay;
      if (d % 7 === 0) pts.push({ t: d, v: acc });
    }
    chart(host, pts, {
      color: acc >= 0 ? '#1B4A3B' : '#A8442F',
      height: 220,
      fmtY: (v) => usd(v, 0),
      fmtTip: (v) => usd(v, 0),
      fmtX: (t) => Math.round(t) + ' d'
    });
  }

  /* ---------------------------------------------------------------- */
  /* Render — energía                                                  */
  /* ---------------------------------------------------------------- */
  function renderEnergy() {
    const host = $('#energyOut');
    if (!host) return;
    const e = econ();
    const rate = e.energyRate;
    const monthlyKwh = e.kwhDay * 30;
    const monthlyUsd = monthlyKwh * rate;
    const yearlyUsd = e.energyDay * 365;
    const share = isFinite(e.energyShare) ? e.energyShare : 0;

    host.innerHTML =
      '<div class="summary-hero">' +
        '<div class="hero-main">' +
          '<span class="hero-label">Factura eléctrica mensual</span>' +
          '<span class="hero-value">' + usd(monthlyUsd, 2) + '</span>' +
          '<span class="hero-btc">' + fnum(monthlyKwh, 0) + ' kWh · ' + usd(rate, 3) + '/kWh</span>' +
        '</div>' +
        '<span class="hero-badge ' + (share < 60 ? '' : 'is-neg') + '">' + pct(share, 0) + ' del ingreso</span>' +
      '</div>' +
      '<div class="bar" style="margin-top:14px"><i class="b-nrg" style="width:' +
        Math.min(100, Math.max(0, share)) + '%"></i>' +
        '<i class="b-net" style="width:' + Math.max(0, 100 - share) + '%"></i></div>' +
      '<div class="legend"><span><i style="background:#C98A3E"></i>Energía</span>' +
        '<span><i style="background:#1B4A3B"></i>Margen</span></div>' +
      '<div class="stat-list" style="margin-top:12px">' +
        statRow('Potencia contratada', fnum(e.rig.kw, 2) + ' kW', null, fnum(e.rig.watts, 0) + ' W') +
        statRow('Consumo diario', fnum(e.kwhDay, 1) + ' kWh', null, usd(e.energyDay, 2)) +
        statRow('Consumo mensual', fnum(monthlyKwh, 0) + ' kWh', null, usd(monthlyUsd, 2)) +
        statRow('Consumo anual', fnum(e.kwhDay * 365, 0) + ' kWh', null, usd(yearlyUsd, 2)) +
        statRow('Costo por TH/día', usd(e.rig.th > 0 ? e.energyDay / e.rig.th : 0, 4), null, 'solo energía') +
        statRow('Tarifa de equilibrio', usd(e.beEnergy, 3) + '/kWh', e.beEnergy > rate ? 'pos' : 'neg',
          e.beEnergy > rate ? 'margen disponible' : 'estás por encima') +
        statRow('Margen después de energía', usd(e.day.net, 2), e.day.net >= 0 ? 'pos' : 'neg') +
        statRow('Valor de reventa (flota)', e.resale > 0 ? usd(e.resale, 0) : '—', null, e.resaleNote) +
      '</div>';

    const en = $('#energyNote');
    if (en) {
      const perCent = e.kwhDay * 30 * 0.01;
      en.innerHTML = '<div class="note-box">Tu tarifa es <b>' + usd(rate, 3) + '/kWh</b> y el ' +
        'punto de equilibrio está en <b>' + usd(e.beEnergy, 3) + '/kWh</b>. ' +
        'Cada <b>$0,01/kWh</b> adicional reduce la ganancia mensual en <b>' + usd(perCent, 2) + '</b>. ' +
        'Con ' + fnum(e.rig.th, 0) + ' TH/s, mover la tarifa de $0,04 a $0,06 cambia el resultado anual en ' +
        usd(perCent * 24, 0) + '.</div>';
    }

    const table = $('#energyTable');
    if (table) {
      const rates = [0.03, 0.04, 0.05, 0.06, 0.07, 0.08, 0.10, 0.12, 0.15];
      const rows = rates.map((r) => {
        const energyDay = Calc.energyUsdPerDay(e.rig.th, e.rig.jth, r);
        const net = e.revNetDay - energyDay - e.otherDay;
        return { rate: r, energyDay: energyDay, net: net, month: net * 30 };
      });
      table.innerHTML = '<table><thead><tr><th>Tarifa</th><th class="num">Energía/día</th>' +
        '<th class="num">Neto/día</th><th class="num">Neto/mes</th><th>Estado</th></tr></thead><tbody>' +
        rows.map((r) => {
          const active = Math.abs(r.rate - rate) < 0.004;
          return '<tr' + (active ? ' style="background:#FBF6EB"' : '') + '>' +
            '<td class="strong">' + usd(r.rate, 3) + '/kWh' + (active ? ' · actual' : '') + '</td>' +
            '<td class="num">-' + usd(r.energyDay, 2) + '</td>' +
            '<td class="num ' + (r.net >= 0 ? 'pos' : 'neg') + '">' + usd(r.net, 2) + '</td>' +
            '<td class="num ' + (r.net >= 0 ? 'pos' : 'neg') + '">' + usd(r.month, 0) + '</td>' +
            '<td class="' + (r.net >= 0 ? 'pos' : 'neg') + '">' + (r.net >= 0 ? 'Rentable' : 'Pérdida') + '</td></tr>';
        }).join('') + '</tbody></table>';
    }
    drawEnergyChart();
  }

  /* ---------------------------------------------------------------- */
  /* Render — red                                                      */
  /* ---------------------------------------------------------------- */
  function renderNetwork() {
    const host = $('#netKpis');
    if (!host) return;
    const n = netCtx();
    const ov = n.ov || {};
    const adj = Number(ov.estDiffAdj);
    const adjDate = ov.estDiffAdjDate ? new Date(ov.estDiffAdjDate) : null;
    const tToAdj = adjDate ? adjDate.getTime() - Date.now() : null;
    const hours = tToAdj !== null ? Math.max(0, tToAdj / 3600000) : null;
    const halvingDays = isFinite(ov.nextHalvingCount) ? Math.round((ov.nextHalvingCount * 600) / 86400) : null;

    host.innerHTML = [
      kpi('Dificultad actual', fnum(n.diff / 1e12, 2) + '<small>T</small>',
        'Próximo ajuste ' + signed(adj, 2) + '%'),
      kpi('Hashrate (7 d)', fnum(n.hashrateEH, 1) + '<small>EH/s</small>', 'Media móvil de 7 días'),
      kpi('Precio BTC', usd(n.price, 0), 'Cierre diario · fuente Luxor'),
      kpi('Recompensa / bloque', fnum(n.reward, 4) + '<small>BTC</small>',
        'Comisiones ' + fnum(n.fees, 4) + ' BTC'),
      kpi('Próximo retargeting', hours !== null ? fnum(hours, 1) + '<small>h</small>' : '—',
        isFinite(ov.blocksToAdj) ? fnum(ov.blocksToAdj, 0) + ' bloques restantes' : ''),
      kpi('Próximo halving', halvingDays !== null ? fnum(halvingDays, 0) + '<small>días</small>' : '—',
        isFinite(ov.nextHalvingCount) ? fnum(ov.nextHalvingCount, 0) + ' bloques' : '')
    ].join('');

    const rows = enrichAdj(S.data.adj.slice(0, 12));
    renderAdjTable($('#netAdj'), rows, null);

    const pn = $('#priceNote');
    if (pn && S.data.price.length) {
      const first = S.data.price[0].v, last = S.data.price[S.data.price.length - 1].v;
      pn.textContent = (last >= first ? '+' : '') + pct(((last / first) - 1) * 100, 2) + ' en el periodo';
    }
  }

  /* ---------------------------------------------------------------- */
  /* Render — ajustes / acerca de                                       */
  /* ---------------------------------------------------------------- */
  function renderSettingsForm() {
    const host = $('#settingsForm');
    if (!host) return;
    host.innerHTML =
      '<div class="field"><label>Fuente del ingreso</label>' +
        '<div class="segmented" data-group="source">' +
          '<button data-action="source" data-source="difficulty">Dificultad</button>' +
          '<button data-action="source" data-source="hashprice">Índice hashprice</button>' +
        '</div>' +
        '<span class="help">El cálculo por dificultad usa hashrate de red y recompensa por bloque.</span></div>' +
      '<div class="row-2">' +
        '<div class="field"><label>Refresco de datos (s)</label>' +
          '<input data-bind="refreshSec" type="number" min="15" max="3600" step="15"></div>' +
        '<div class="field"><label>Escaneo de marketplaces (min)</label>' +
          '<input data-bind="scanMinutes" type="number" min="5" max="240" step="5"></div>' +
      '</div>' +
      '<div class="field"><label class="switch" style="text-transform:none;letter-spacing:0;font-size:12.5px;color:#544C3F">' +
        '<input type="checkbox" data-check="smartPick"> Elegir el mejor equipo automáticamente (Marketplace)</label></div>' +
      ((S.settings.dismissed || []).length
        ? '<div class="field"><label>Listados descartados</label>' +
          '<p class="help">' + S.settings.dismissed.length + ' ofertas ocultas por no coincidir con su ficha · ' +
          '<a href="#" data-action="restore-dismissed" style="color:#2A6450">restaurar todas</a></p></div>'
        : '') +
      '<div class="field"><label class="switch" style="text-transform:none;letter-spacing:0;font-size:12.5px;color:#544C3F">' +
        '<input type="checkbox" data-check="showAllModels"> Mostrar equipos por debajo de 85 TH</label></div>' +
      '<button class="btn btn-ghost btn-block" data-action="reset-all">Restablecer todas las preferencias</button>';
    syncSettingsForm();
  }

  function syncSettingsForm() {
    $$('[data-group="source"] button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.source === (S.settings.revenueSource || 'difficulty'));
    });
    const chk = $('[data-check="showAllModels"]');
    if (chk) chk.checked = !!(S.settings.showAllModels || !S.only85);
    const sp = $('[data-check="smartPick"]');
    if (sp) sp.checked = !!S.settings.smartPick;
  }

  function renderAbout() {
    const host = $('#about');
    if (!host) return;
    const m = S.meta || {};
    host.innerHTML =
      '<div class="about-list">' +
        '<div><b>Fuente de datos:</b> Hashrate Index (Luxor) · ' +
          '<a href="#" data-action="open" data-url="https://data.hashrateindex.com/bitcoin-compute-data/bitcoin-hashprice-index">' +
          'panel público</a></div>' +
        '<div><b>Series usadas:</b> hashprice, dificultad, hashrate (SMA 7 d), precio BTC, ' +
          'recompensa por bloque, ajustes de dificultad y catálogo ASIC.</div>' +
        '<div><b>Modelo de cálculo:</b> ingreso = TH/s × 86.400 s ÷ (dificultad × 2³²) × recompensa × precio, ' +
          'con comisión de pool y costo energético (J/TH × USD/kWh).</div>' +
        '<div><b>Precio de mercado:</b> índice ASIC de Hashrate Index ($/TH por eficiencia) + ' +
          'ofertas en vivo de AsicMarketPlace (WooCommerce) y D-Central (API abierta, CAD→USD). ' +
          'Caché de 15 min.</div>' +
        '<div><b>Versión:</b> ' + esc(m.version || '1.1.0') + ' · Electron ' + esc(m.electron || '—') +
          ' · Chromium ' + esc((m.chrome || '').split('.')[0]) + '</div>' +
        '<div><b>Nota:</b> herramienta de simulación. No es asesoría financiera; verifica las tarifas, ' +
          'el uptime y los impuestos de tu jurisdicción.</div>' +
      '</div>' +
      '<div class="note-box" style="margin-top:14px">Los precios y la dificultad cambian cada bloque. ' +
        'Las proyecciones usan el escenario que definas y no predicen el mercado.</div>';
    const v = $('#aboutVersion');
    if (v) v.textContent = 'v' + (m.version || '1.0.0');
  }

  /* ---------------------------------------------------------------- */
  /* Render global                                                     */
  /* ---------------------------------------------------------------- */
  function renderAll() {
    if (!S.lastUpdate && !S.catalog.length) return;
    if (!S.charts.hashprice) S.charts.hashprice = true;
    renderPanel();
    renderCalcResults();
    renderEnergy();
    renderNetwork();
    renderMarket();
    renderMarketplace();
    syncForms();
    updateRigProfits();
    updateSidebar();
    drawCharts();
    tickLive();
  }

  function updateSidebar() {
    const host = $('#activeRig');
    if (!host) return;
    const e = econ();
    if (!S.selected) {
      host.innerHTML = '<span class="active-rig-name">Sin seleccionar</span>' +
        '<span class="active-rig-meta">—</span>';
      return;
    }
    host.innerHTML = '<span class="active-rig-name">' + esc(S.selected.brandLabel + ' ' + S.selected.name) +
      '</span><span class="active-rig-meta">' + fnum(e.rig.th, 0) + ' TH/s · ' +
      fnum(e.rig.kw, 2) + ' kW</span>';
  }

  /* ---------------------------------------------------------------- */
  /* Persistencia                                                      */
  /* ---------------------------------------------------------------- */
  let saveTimer = null;
  function persist(patch) {
    if (!window.api) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      window.api.setSettings(patch || S.settings).catch(() => {});
    }, 260);
  }

  /* ---------------------------------------------------------------- */
  /* Eventos                                                           */
  /* ---------------------------------------------------------------- */
  function bind() {
    document.addEventListener('click', (ev) => {
      const nav = ev.target.closest('[data-view]');
      if (nav && nav.classList.contains('nav-item')) {
        ev.preventDefault();
        goView(nav.dataset.view);
        return;
      }
      const el = ev.target.closest('[data-action]');
      if (!el) return;
      const act = el.dataset.action;

      if (act === 'brand') {
        S.brand = el.dataset.brand;
        renderBrandTabs();
        renderRigGrid();
        return;
      }
      if (act === 'pick') {
        const rig = S.catalog.filter((r) => r.slug === el.dataset.slug)[0];
        if (rig) {
          S.selected = rig;
          S.settings.selectedSlug = rig.slug;
          persist();
          renderRigGrid();
          syncForms();
          renderAll();
        }
        return;
      }
      if (act === 'mode') {
        S.settings.mode = el.dataset.mode;
        persist();
        syncForms();
        renderAll();
        return;
      }
      if (act === 'step') {
        const d = Number(el.dataset.delta);
        S.settings.count = Math.max(1, Math.round((Number(S.settings.count) || 1) + d));
        persist();
        syncForms();
        renderAll();
        return;
      }
      if (act === 'source') {
        S.settings.revenueSource = el.dataset.source;
        persist();
        syncSettingsForm();
        renderAll();
        return;
      }
      if (act === 'use-capex') {
        ev.preventDefault();
        const ref = S.selected && S.data.roi[S.selected.slug];
        if (ref) {
          S.settings.capexPerTH = ref;
          persist();
          syncForms();
          renderAll();
        }
        return;
      }
      if (act === 'reset') {
        S.settings.energy = 0.05;
        S.settings.poolFee = 1;
        S.settings.otherDay = 0;
        S.settings.capexPerTH = 0;
        S.settings.diffGrowth = 0;
        S.settings.priceGrowth = 0;
        persist();
        syncForms();
        renderAll();
        return;
      }
      if (act === 'reset-all') {
        S.settings = Object.assign({}, S.settings, {
          mode: 'rigs', count: 1, manualTH: 100, energy: 0.07, poolFee: 1, capexPerTH: 0,
          otherDay: 0, revenueSource: 'difficulty', diffGrowth: 0, priceGrowth: 0,
          refreshSec: 60, showAllModels: false
        });
        S.only85 = true;
        $('#only85') && ($('#only85').checked = true);
        persist();
        syncForms();
        syncSettingsForm();
        renderAll();
        return;
      }
      if (act === 'open') {
        ev.preventDefault();
        if (window.api && el.dataset.url) window.api.open(el.dataset.url);
        return;
      }
      if (act === 'capex-source') {
        S.settings.capexSource = el.dataset.source === 'market' ? 'market' : 'manual';
        persist();
        syncForms();
        renderAll();
        return;
      }
      if (act === 'detail') {
        const rig = S.catalog.filter((r) => r.slug === el.dataset.slug)[0];
        if (!rig) return;
        const list = offersFor(rig);
        let chosen = null;
        if (el.dataset.url) chosen = list.filter((o) => o.url === el.dataset.url)[0] || null;
        if (!chosen && el.dataset.venue) chosen = list.filter((o) => o.venue === el.dataset.venue)[0] || null;
        if (!chosen) chosen = list[0];
        openDetail(rig, chosen || null);
        return;
      }
      if (act === 'country') {
        S.mktCountry = el.dataset.cc || null;
        S.mktTab = 'pais';
        renderMarketplace();
        return;
      }
      if (act === 'clear-country') {
        S.mktCountry = null;
        renderMarketplace();
        return;
      }
      if (act === 'restore-dismissed') {
        ev.preventDefault();
        S.settings.dismissed = [];
        persist();
        loadMarket({ force: true });
        renderSettingsForm();
        renderAll();
        return;
      }
      if (act === 'venue') {
        openVenue(el.dataset.id);
        return;
      }
      if (act === 'dismiss-listing') {
        const url = el.dataset.url;
        if (url) {
          S.settings.dismissed = (S.settings.dismissed || []).concat([url]).slice(-500);
          persist();
          closeDetail();
          applyMarket({ ok: true, items: S.market.items, sources: S.market.sources, ts: S.market.ts, dropped: S.market.dropped, history: S.market.history });
        }
        return;
      }
      if (act === 'close-detail') {
        closeDetail();
        return;
      }
      if (act === 'select-rig') {
        const rig = S.catalog.filter((r) => r.slug === el.dataset.slug)[0];
        if (rig) {
          S.selected = rig;
          S.settings.selectedSlug = rig.slug;
          persist();
          closeDetail();
          syncForms();
          renderAll();
        }
        return;
      }
      if (act === 'mkt-tab') {
        S.mktTab = el.dataset.tab;
        S.mktCountry = null;
        renderMarketplace();
        return;
      }
      if (act === 'scan') {
        if (window.api && window.api.marketScan) {
          window.api.marketScan();
          S.market.smartNote = 'Escaneo manual en curso…';
          updateMktNote();
        }
        return;
      }
      if (act === 'refresh') {
        loadAll();
        loadMarket({ force: true });
      }
    });

    document.addEventListener('input', (ev) => {
      const el = ev.target.closest('[data-bind]');
      if (el) {
        const k = el.dataset.bind;
        const v = parseFloat(String(el.value).replace(',', '.'));
        S.settings[k] = isFinite(v) ? v : 0;
        persist();
        renderAll();
        return;
      }
      if (ev.target.id === 'rigSearch') {
        S.search = ev.target.value;
        renderRigGrid();
        return;
      }
      if (ev.target.id === 'inpCount' || ev.target.id === 'inpTH') {
        return;
      }
    });

    document.addEventListener('change', (ev) => {
      const bound = ev.target.closest('[data-bind]');
      if (bound) {
        const k = bound.dataset.bind;
        let c = clampVal(k, bound.value);
        if (k === 'count' || k === 'refreshSec') c = Math.round(c);
        S.settings[k] = c;
        bound.value = c;
        persist();
        syncForms();
        renderAll();
        return;
      }
      if (ev.target.id === 'only85') {
        S.only85 = ev.target.checked;
        S.settings.showAllModels = !ev.target.checked;
        persist();
        renderBrandTabs();
        renderRigGrid();
        return;
      }
      if (ev.target.id === 'rigSort') {
        S.rigSort = ev.target.value;
        renderRigGrid();
        return;
      }
      if (ev.target.id === 'smartPick') {
        S.settings.smartPick = ev.target.checked;
        if (!ev.target.checked) S.market.smartNote = '';
        persist();
        smartPickTick();
        renderAll();
        return;
      }
      if (ev.target.dataset && ev.target.dataset.check === 'showAllModels') {
        S.settings.showAllModels = ev.target.checked;
        S.only85 = !ev.target.checked;
        const c = $('#only85');
        if (c) c.checked = S.only85;
        persist();
        renderBrandTabs();
        renderRigGrid();
        return;
      }
      if (ev.target.dataset && ev.target.dataset.check === 'smartPick') {
        S.settings.smartPick = ev.target.checked;
        if (!ev.target.checked) S.market.smartNote = '';
        persist();
        smartPickTick();
        renderAll();
        return;
      }
      if (ev.target.id === 'rigSelect') {
        const rig = S.catalog.filter((r) => r.slug === ev.target.value)[0];
        if (rig) {
          S.selected = rig;
          S.settings.selectedSlug = rig.slug;
          persist();
          renderRigGrid();
          syncForms();
          renderAll();
        }
      }
    });

    $('#btnRefresh') && $('#btnRefresh').addEventListener('click', () => {
      loadAll();
      loadMarket({ force: true });
    });
    $('#btnRefreshSide') && $('#btnRefreshSide').addEventListener('click', () => {
      loadAll();
      loadMarket({ force: true });
    });

    const modal = $('#detailModal');
    if (modal) {
      modal.addEventListener('click', (ev) => { if (ev.target === modal) closeDetail(); });
    }
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeDetail(); });

    let rts = null;
    window.addEventListener('resize', () => {
      clearTimeout(rts);
      rts = setTimeout(drawCharts, 140);
    });
  }

  /* ---------------------------------------------------------------- */
  /* Arranque                                                          */
  /* ---------------------------------------------------------------- */
  async function boot() {
    try {
      if (window.api) {
        S.meta = await window.api.meta();
        const saved = await window.api.getSettings();
        if (saved) S.settings = Object.assign(S.settings, saved);
        S.only85 = !S.settings.showAllModels;
      }
    } catch (_) { /* modo degradado */ }

    const only = $('#only85');
    if (only) only.checked = S.only85;

    // Saneamiento: cualquier supuesto fuera de rango se corrige y se guarda.
    let changed = false;
    Object.keys(LIMITS).forEach((k) => {
      if (S.settings[k] === undefined) return;
      let c = clampVal(k, S.settings[k]);
      if (k === 'count' || k === 'refreshSec') c = Math.round(c);
      if (String(c) !== String(S.settings[k])) {
        S.settings[k] = c;
        changed = true;
      }
    });
    if (changed) persist();

    renderCalcForm();
    renderSettingsForm();
    renderAbout();
    renderBrandTabs();
    bind();
    goView('panel');

    await loadAll();
    loadMarket();
    if (window.api && window.api.onMarketUpdate) {
      window.api.onMarketUpdate((payload) => {
        if (payload && payload.market) {
          applyMarket({
            ok: payload.market.ok,
            items: payload.market.items,
            sources: payload.market.sources,
            ts: payload.market.ts,
            fx: payload.market.fx,
            dropped: payload.market.dropped,
            history: payload.history
          });
        }
      });
    }
    renderSettingsForm();
    syncForms();
    syncSettingsForm();
    tickLive();

    setInterval(tickLive, 10000);
    setInterval(() => {
      if (document.hidden) return;
      loadMarket();
    }, 15 * 60 * 1000);
    setInterval(() => {
      if (document.hidden) return;
      loadAll({ silent: true });
    }, Math.max(20, Number(S.settings.refreshSec) || 60) * 1000);
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
