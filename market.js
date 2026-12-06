/* ============================================================
   HashPrice Studio - Adaptadores de mercado ASIC
   Fuentes (todas pÒºblicas, sin clave):
     - AsicMarketPlace - WooCommerce Store API (USD, Hong Kong)
     - D-Central       - API abierta dc/v1 (CAD, CC BY 4.0)
   Reglas: cachÒ© de 15 min, una peticiÒ³n secuencial por pÒ¡gina,
   filtrado de accesorios y normalizaciÒ³n a USD.
   ============================================================ */
'use strict';

const UA = 'HashPriceStudio/1.1 (+desktop; market adapter)';
const TTL = 15 * 60 * 1000;
const FX_TTL = 12 * 60 * 60 * 1000;

/** País, origen, medios de pago y envío a casillero (verificado en cada web). */
const VENUES = {
  asicmarketplace: {
    label: 'AsicMarketPlace',
    country: 'Hong Kong',
    cc: 'HK',
    shipFrom: 'Hong Kong',
    payments: ['Transferencia bancaria (T/T)', 'Cripto (pasarela NowPayments: BTC, USDT…)'],
    shipToFL: '5–12 días hábiles (DHL/FedEx) + despacho aduanal',
    duty: 'Impuestos y aranceles de importación a cargo del comprador',
    notes: 'Mayorista; confirma stock y peso antes de pagar. Envío internacional.',
    source: 'https://www.asicmarketplace.com/'
  },
  'd-central': {
    label: 'D-Central',
    country: 'Canadá',
    cc: 'CA',
    shipFrom: 'Canadá',
    payments: ['Bitcoin (−3 % en el carrito)', 'Visa / Mastercard', 'Klarna / Affirm'],
    shipToFL: '3–7 días hábiles',
    duty: 'Sin arancel para EE.UU. (USMCA); revisar seguro',
    notes: 'Tienda propia; condición new/refurbished indicada por unidad.',
    source: 'https://d-central.tech/ways-to-pay/'
  },
  altairtech: {
    label: 'Altair Tech',
    country: 'Estados Unidos',
    cc: 'US',
    shipFrom: 'Missouri, EE.UU.',
    payments: ['Checkout con tarjeta', 'Consultar pago en cripto'],
    shipToFL: '2–5 días hábiles (UPS/USPS doméstico)',
    duty: 'Venta doméstica: sin aduana',
    notes: 'Bodega en EE.UU.; despacho el mismo día o el siguiente hábil.',
    source: 'https://altairtech.io/shipping/'
  },
  miningstore: {
    label: 'MiningStore',
    country: 'Estados Unidos',
    cc: 'US',
    shipFrom: 'Iowa, EE.UU.',
    payments: ['Checkout con tarjeta', 'Cripto / financiamiento a consultar'],
    shipToFL: '2–5 días hábiles (doméstico)',
    duty: 'Venta doméstica: sin aduana',
    notes: 'Operador con centros de datos propios; hardware y hosting.',
    source: 'https://miningstore.com/cryptocurrency-mining-machines/'
  },
  kaboomracks: {
    label: 'Kaboomracks (OTC)',
    country: 'Estados Unidos',
    cc: 'US',
    shipFrom: 'EE.UU. o Hong Kong según el lote',
    payments: ['Transferencia bancaria (wire)', 'Cripto (BTC/USDC) a convenir'],
    shipToFL: '2–5 días si el lote está en EE.UU. · 5–12 días si sale de Hong Kong',
    duty: 'Según origen del lote (EE.UU. sin aduana; Hong Kong con aranceles)',
    notes: 'Bróker OTC: cada lote declara su mínimo de compra. Contacto @kaboomracksCEO.',
    source: 'https://t.me/kaboomracks'
  },
  luxor: {
    label: 'Luxor · Hashrate Index Desk',
    country: 'Estados Unidos',
    cc: 'US',
    shipFrom: 'Según la operación (OTC / FOB)',
    payments: ['Wire', 'USDC / BTC (escrow)'],
    shipToFL: 'Por acuerdo (típico 5–15 días, logística del desk)',
    duty: 'A convenir según origen',
    notes: 'Mesa institucional: cotización privada y lotes grandes, sin listado público de precios.',
    source: 'https://hashrateindex.com/'
  },
  auctions: {
    label: 'Subastas y liquidaciones',
    country: 'Estados Unidos',
    cc: 'US',
    shipFrom: 'Depende del lote subastado',
    payments: ['Wire', 'Depósito de garantía (típico 10 %)'],
    shipToFL: 'Según el calendario de retiro del lote',
    duty: 'A cargo del comprador',
    notes: 'Liquidaciones con precios bajo mercado y plazos de retiro cortos.',
    source: 'https://t.me/kaboomracks'
  }
};

const cache = {
  asicmarketplace: { ts: 0, items: [] },
  'd-central': { ts: 0, items: [] },
  altairtech: { ts: 0, items: [] },
  miningstore: { ts: 0, items: [] },
  kaboomracks: { ts: 0, items: [] },
  fx: { ts: 0, rate: 0 }
};

async function fetchJson(url, timeoutMs) {
  const res = await fetch(url, {
    headers: { 'user-agent': UA, accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs || 25000)
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

const norm = (s) => String(s || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

const ACCESSORY = /\b(psu|power supply|fuente|control board|hashboard|fan|ventilador|cable|adapter|adaptador|connector|pcie|shroud|duct|heatsink|thermal|pump|tubing|oil|kit|replacement|repuesto|spare|shell|case|cooler|radiator)\b/i;
const MINER = /\b(antminer|whatsminer|avalon|sealminer|miner|s19|s21|s23|t21|m3\d|m5\d|m6\d|m7\d|a1\d{3})\b/i;
const ALT_ALGO = /\b(scrypt|equihash|blake2b?|siacoin|dogecoin|doge|litecoin|ltc|kadena|kaspa|handshake|hns|etchash|ethash|zalman|alephium|ironfish|nexa|conflux|cortex|ckb|kheavyhash|karlsen|pyrin|radiant|zcash|z15|z11|\bl7\b|\bl9\b|\bl3\b)\b/i;
const MICRO = /\b(bitaxe|nerdminer|nerd\w*axe|hex|lotto|usb|lucky miner|ice river|thor|gekko|gekkoscience|hammer|nano)\b/i;
const HEATER = /\b(space heater|heater|calefactor)\b/i;
const OTHER_BRAND = /\b(iceriver|goldshell|jasminer|ipollo|bombax|pinecone|innosilicon|ebang)\b/i;

/** Hashrate declarado en el título del listado (TH). */
function listingHashrate(name) {
  const m = String(name || '').match(/(\d{2,4}(?:[.,]\d+)?)\s*(th|t)\b/i);
  if (!m) return null;
  const v = parseFloat(m[1].replace(',', '.'));
  return isFinite(v) && v >= 1 ? v : null;
}

/** Hashrate desde la ficha del producto cuando el título no lo declara. */
function listingHashrateDeep(p) {
  const direct = listingHashrate(p.name);
  if (direct) return { th: direct, source: 'title' };
  const text = String(p.description || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
  const m = text.match(/(?:hashrate|hash rate|hashing power)[^0-9]{0,40}(\d{1,4}(?:[.,]\d+)?)\s*(th|t)\b/i) ||
    text.match(/\b(\d{2,4}(?:[.,]\d+)?)\s*(?:th\/s|th)\b/i);
  if (!m) return { th: null, source: 'none' };
  const v = parseFloat(m[1].replace(',', '.'));
  return isFinite(v) && v >= 1 ? { th: v, source: 'description' } : { th: null, source: 'none' };
}

/** Cantidad mínima de compra: explícita en el texto o venta unitaria. */
function detectMoq(p) {
  const text = [p.name, p.short_description, String(p.description || '').replace(/<[^>]+>/g, ' ')]
    .filter(Boolean).join(' ');
  const m = text.match(/\b(?:moq|minimum order|min\.? order|minimum of|minimum qty|lot of|qty min)\D{0,12}(\d{1,4})\b/i);
  if (m) return { moq: Math.max(1, parseInt(m[1], 10)), source: 'explicit' };
  if (p.sold_individually) return { moq: 1, source: 'unit' };
  return { moq: 1, source: 'unit' };
}

/** Descarta precios imposibles (errores de listado, accesorios mal clasificados). */
function dropOutliers(items) {
  const kept = [];
  let dropped = 0;
  for (const it of items) {
    if (it.th && it.th < 40) { dropped++; continue; }
    if (it.perTh === null || it.perTh === undefined) { kept.push(it); continue; }
    if (it.perTh < 0.2 || it.perTh > 400) { dropped++; continue; }
    kept.push(it);
  }
  return { items: kept, dropped: dropped };
}
function looksLikeMiner(name, cats) {
  const s = String(name || '');
  const c = String(cats || '');
  if (ACCESSORY.test(s) || ALT_ALGO.test(s) || MICRO.test(s) || HEATER.test(s) || OTHER_BRAND.test(s)) return false;
  if (MINER.test(s)) return true;
  return /asic[- ]miners?/i.test(c) && /\b(s|t|m|a)\d{2,4}\b/i.test(s);
}

/* ---------------------------------------------------------------- */
/* AsicMarketPlace - WooCommerce Store API                            */
/* ---------------------------------------------------------------- */
async function loadAsicMarketplace() {
  const items = [];
  for (let page = 1; page <= 5; page++) {
    const arr = await fetchJson('https://www.asicmarketplace.com/wp-json/wc/store/products?per_page=100&page=' + page);
    if (!Array.isArray(arr) || arr.length === 0) break;
    for (const p of arr) {
      const pr = p.prices;
      if (!pr || pr.currency_code !== 'USD') continue;
      const price = Number(pr.price) / Math.pow(10, pr.currency_minor_unit || 2);
      if (!isFinite(price) || price < 150) continue;
      if (!looksLikeMiner(p.name || '', (p.categories || []).map(function(c){return c.name || c;}).join(' '))) continue;
      const hr = listingHashrateDeep(p);
      const th = hr.th;
      const moq = detectMoq(p);
      items.push({
        venue: 'asicmarketplace',
        name: String(p.name || '').trim(),
        priceUsd: price,
        th: th,
        perTh: th ? price / th : null,
        moq: moq.moq,
        moqSource: moq.source,
        url: p.permalink || null,
        stock: !!p.is_in_stock,
        condition: null,
        country: VENUES.asicmarketplace.country,
        cc: VENUES.asicmarketplace.cc,
        normName: norm(p.name)
      });
    }
    if (arr.length < 100) break;
  }
  return items;
}

/* ---------------------------------------------------------------- */
/* D-Central - API abierta dc/v1 (catalogo propio, CAD)               */
/* ---------------------------------------------------------------- */
async function cadRate() {
  if (cache.fx.rate && Date.now() - cache.fx.ts < FX_TTL) return cache.fx.rate;
  try {
    const j = await fetchJson('https://open.er-api.com/v6/latest/USD', 12000);
    const r = j && j.rates && j.rates.CAD;
    if (isFinite(r) && r > 0) {
      cache.fx = { ts: Date.now(), rate: r };
      return r;
    }
  } catch (_) { /* se usa la Òºltima tasa conocida */ }
  return cache.fx.rate || 1.42;
}

async function loadDCentral() {
  const j = await fetchJson('https://d-central.tech/wp-json/dc/v1/price-index');
  const rate = await cadRate();
  const items = [];
  for (const p of j.products || []) {
    const cad = Number(p.price_cad);
    if (!isFinite(cad) || cad < 150) continue;
    const cats = (p.categories || []).join(' ');
    if (!looksLikeMiner(p.name || '', cats)) continue;
    const usd = Math.round(cad / rate);
    if (usd < 150) continue;
    const hr = listingHashrateDeep(p);
    const th = hr.th;
    items.push({
      venue: 'd-central',
      name: String(p.name || '').trim(),
      priceUsd: usd,
      priceCad: Math.round(cad),
      th: th,
      perTh: th ? usd / th : null,
      moq: 1,
      moqSource: 'unit',
      url: p.url || null,
      stock: !!p.in_stock,
      condition: p.condition || null,
      country: VENUES['d-central'].country,
      cc: VENUES['d-central'].cc,
      normName: norm(p.name)
    });
  }
  return items;
}

/* ---------------------------------------------------------------- */
/* OrquestaciÒ³n                                                      */
/* ---------------------------------------------------------------- */
/* ---------------------------------------------------------------- */
/* Altair Tech - WooCommerce Store API (EE.UU., envio domestico)     */
/* ---------------------------------------------------------------- */
async function loadAltairTech() {
  const items = [];
  for (let page = 1; page <= 3; page++) {
    const arr = await fetchJson('https://altairtech.io/wp-json/wc/store/products?per_page=100&page=' + page);
    if (!Array.isArray(arr) || arr.length === 0) break;
    for (const p of arr) {
      const pr = p.prices;
      if (!pr || pr.currency_code !== 'USD') continue;
      const price = Number(pr.price) / Math.pow(10, pr.currency_minor_unit || 2);
      if (!isFinite(price) || price < 150) continue;
      const cats = (p.categories || []).map(function (c) { return c.name || c; }).join(' ');
      if (!looksLikeMiner(p.name || '', cats)) continue;
      const hr = listingHashrateDeep(p);
      const th = hr.th;
      const moq = detectMoq(p);
      items.push({
        venue: 'altairtech',
        name: String(p.name || '').trim(),
        priceUsd: price,
        th: th,
        perTh: th ? price / th : null,
        moq: moq.moq,
        moqSource: moq.source,
        url: p.permalink || null,
        stock: !!p.is_in_stock,
        condition: null,
        country: VENUES.altairtech.country,
        cc: VENUES.altairtech.cc,
        normName: norm(p.name)
      });
    }
    if (arr.length < 100) break;
  }
  return items;
}

/* ---------------------------------------------------------------- */
/* MiningStore - catalogo JSON propio (EE.UU., Iowa)                  */
/* ---------------------------------------------------------------- */
async function loadMiningStore() {
  const raw = await fetchJson('https://miningstore.com/products.json?limit=250');
  const list = Array.isArray(raw) ? raw : (raw.products || []);
  const items = [];
  for (const p of list) {
    if (p.isAccessory) continue;
    // El propio feed marca filas desincronizadas: sus precios no son reales.
    if (p.staleOutOfStock === true) continue;
    if (p.stockQuantity === 0) continue;
    const algo = String(p.algorithm || '').toLowerCase();
    if (algo && algo.indexOf('sha') === -1) continue;
    const price = Number(p.price);
    if (!isFinite(price) || price < 150) continue;
    if (!looksLikeMiner(p.name || '', '')) continue;
    const parsedTh = parseFloat(String(p.hashrate || '').replace(',', '.'));
    const hr = isFinite(parsedTh) && parsedTh > 0 ? { th: parsedTh, source: 'spec' } : listingHashrateDeep(p);
    const th = hr.th;
    if (th && th < 40) continue;
    const slug = String(p.slug || p.id || '').trim();
    items.push({
      venue: 'miningstore',
      name: String(p.name || '').trim(),
      priceUsd: price,
      th: th,
      perTh: th ? price / th : null,
      moq: 1,
      moqSource: 'unit',
      url: slug ? 'https://miningstore.com/cryptocurrency-mining-machines/' + slug + '/' : null,
      stock: !!p.inStock,
      condition: p.condition || p.conditionLabel || null,
      country: VENUES.miningstore.country,
      cc: VENUES.miningstore.cc,
      normName: norm(p.name)
    });
  }
  return items;
}

/* ---------------------------------------------------------------- */
/* Kaboomracks - canal OTC publico (t.me/s) con lotes y MOQ           */
/* ---------------------------------------------------------------- */
const TG_CACHE_TTL = 20 * 60 * 1000;
let tgCache = { ts: 0, items: [] };

function tgText(chunk) {
  return chunk
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#036;/g, '$')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseKaboomPost(text, link) {
  if (/^\s*(wtb|want to buy|we want to buy|seeking|we are looking)/i.test(text)) return null;
  if (/we want to buy|want to buy|seeking/i.test(text.slice(0, 80))) return null;
  // Solo SHA-256 (Bitcoin): descarta Scrypt, Kaspa, Equihash y equipos en Gh/s
  if (/scrypt|siacoin|dogecoin|kaspa|equihash|kheavyhash|blake|litecoin|\d+(\.\d+)?\s*(?:gh|ksol)\/s/i.test(text)) return null;

  const qtyGroups = Array.from(text.matchAll(/(\d{1,4})\s*(?:qty|units?|pcs)\b/gi)).map((m) => parseInt(m[1], 10));
  const qtyFirst = qtyGroups.length ? qtyGroups[0] : 1;
  const modelMatch = text.match(/((?:bitmain\s+)?antminer\s+[a-z0-9+\-\.\/ ]{1,26}|(?:microbt\s+)?whatsminer\s+[a-z0-9+\-\.\/ ]{1,26}|avalon\s+[a-z0-9+\-\.\/ ]{1,20})/i);
  if (!modelMatch) return null;

  const name = modelMatch[1].replace(/\s+/g, ' ').trim();
  const thMatch = text.match(/\b(\d{2,4}(?:\.\d+)?)\s*(?:t|th)\b/i);
  const th = thMatch ? parseFloat(thMatch[1]) : null;

  const unitMatch = text.match(/\$\s?([\d,]+(?:\.\d+)?)\s*(?:each|per unit|\/unit)/i);
  const lotMatch = text.match(/\$\s?([\d,]+(?:\.\d+)?)\s*for the lot/i);
  const perThMatch = text.match(/\$\s?([\d.]+)\s*per\s*(?:th|t)\b/i) || text.match(/([\d.]+)\s*per\s*Th\/s/i);

  // Si el precio es por lote, se reparte entre todas las unidades del lote.
  const qtyTotal = qtyGroups.length ? qtyGroups.reduce((a, b) => a + b, 0) : qtyFirst;
  let unitPrice = null;
  if (unitMatch) unitPrice = parseFloat(unitMatch[1].replace(/,/g, ''));
  else if (lotMatch && qtyTotal > 0) unitPrice = parseFloat(lotMatch[1].replace(/,/g, '')) / qtyTotal;
  const perTh = perThMatch ? parseFloat(perThMatch[1]) : null;
  if (!unitPrice && perTh && th) unitPrice = perTh * th;
  if (!unitPrice) return null;

  const moqMatch = text.match(/minimum order (?:of|qty of)\s*(\d+)\s*units?/i);
  let moq = moqMatch ? parseInt(moqMatch[1], 10) : 1;
  if (/sold as one lot only|one lot only|as a lot/i.test(text) && qtyTotal > moq) moq = qtyTotal;

  const fromHK = /ships from hong kong|hong kong/i.test(text);
  const cond = /brand new/i.test(text) ? 'new' : (/used/i.test(text) ? 'used' : null);
  const grade = text.match(/\b([ABC][+-]?)\b/);

  return {
    venue: 'kaboomracks',
    name: name + (th ? ' · ' + th + ' TH' : ''),
    priceUsd: Math.round(unitPrice * 100) / 100,
    th: th,
    perTh: th ? unitPrice / th : (perTh || null),
    moq: Math.max(1, moq),
    moqSource: 'declared',
    qty: qtyTotal,
    lotPrice: lotMatch ? parseFloat(lotMatch[1].replace(/,/g, '')) : null,
    url: link,
    stock: true,
    condition: cond ? cond + (grade ? ' ' + grade[1] : '') : null,
    country: fromHK ? 'Hong Kong' : 'Estados Unidos',
    cc: fromHK ? 'HK' : 'US',
    normName: norm(name)
  };
}

async function loadKaboomracks() {
  if (tgCache.items.length && Date.now() - tgCache.ts < TG_CACHE_TTL) return tgCache.items;
  const res = await fetch('https://t.me/s/kaboomracks', {
    headers: { 'user-agent': UA, 'accept-language': 'en' },
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const html = await res.text();
  const parts = html.split('tgme_widget_message_text js-message_text');
  const items = [];
  for (let i = 1; i < parts.length; i++) {
    const chunk = parts[i].slice(0, 2500);
    const cut = chunk.indexOf('</div>');
    const text = tgText(chunk.slice(0, cut > 0 ? cut : 1200));
    const before = parts[i - 1];
    const postMatch = before.match(/data-post="([^"]+)"\s*>/g);
    const post = postMatch ? postMatch[postMatch.length - 1].replace(/data-post="|"\s*>/g, '') : null;
    const link = post ? 'https://t.me/' + post : 'https://t.me/kaboomracks';
    let it = null;
    try { it = parseKaboomPost(text, link); } catch (_) { it = null; }
    if (!it) continue;
    if (items.some((x) => x.url === it.url && x.name === it.name)) continue;
    items.push(it);
  }
  tgCache = { ts: Date.now(), items: items };
  return items;
}

/* ---------------------------------------------------------------- */
/* Orquestación                                                      */
/* ---------------------------------------------------------------- */
const SOURCES = [
  { id: 'altairtech', label: 'Altair Tech (US)', load: loadAltairTech },
  { id: 'miningstore', label: 'MiningStore (US)', load: loadMiningStore },
  { id: 'asicmarketplace', label: 'AsicMarketPlace', load: loadAsicMarketplace },
  { id: 'd-central', label: 'D-Central', load: loadDCentral },
  { id: 'kaboomracks', label: 'Kaboomracks (OTC)', load: loadKaboomracks }
];

async function getMarket(opts) {
  const force = !!(opts && opts.force);
  const items = [];
  const sources = [];

  for (const src of SOURCES) {
    const slot = cache[src.id];
    if (!force && slot.items.length && Date.now() - slot.ts < TTL) {
      items.push.apply(items, slot.items);
      sources.push({ id: src.id, label: src.label, ok: true, cached: true, count: slot.items.length, ts: slot.ts });
      continue;
    }
    try {
      const data = await src.load();
      cache[src.id] = { ts: Date.now(), items: data };
      items.push.apply(items, data);
      sources.push({ id: src.id, label: src.label, ok: true, cached: false, count: data.length, ts: cache[src.id].ts });
    } catch (err) {
      items.push.apply(items, slot.items || []);
      sources.push({
        id: src.id, label: src.label, ok: false,
        error: String((err && err.message) || err),
        count: (slot.items || []).length, ts: slot.ts || 0
      });
    }
  }

  const clean = dropOutliers(items);
  const withVenue = clean.items.map((it) => {
    const v = VENUES[it.venue] || {};
    return Object.assign({}, it, {
      venueLabel: v.label || it.venue,
      shipFrom: v.shipFrom || '',
      payments: v.payments || [],
      shipToFL: v.shipToFL || '',
      duty: v.duty || '',
      venueUrl: v.source || ''
    });
  });

  return {
    ok: sources.some((s) => s.ok),
    ts: Date.now(),
    items: withVenue,
    dropped: clean.dropped,
    sources: sources,
    venues: VENUES,
    fx: { cadUsd: cache.fx.rate || null, ts: cache.fx.ts }
  };
}

module.exports = { getMarket };

