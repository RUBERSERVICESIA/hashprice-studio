/* Genera los JSON estáticos que sirve GitHub Pages (los ejecuta GitHub Actions). */
'use strict';
const fs = require('fs');
const path = require('path');
const { getMarket } = require('./market');

const ORIGIN = 'https://data.hashrateindex.com';
const UA = 'HashPriceStudio/1.9 (+pages snapshot)';
const OUT = path.join(__dirname, 'public', 'snapshot');

const EP = [
  '/hi-api/hashrateindex/network/overview',
  '/hi-api/hashrateindex/hashprice?currency=USD&hashunit=THS&span=3M',
  '/hi-api/hashrateindex/network/difficulty?span=1Y',
  '/hi-api/hashrateindex/network/hashrate?sma=7D&span=1Y',
  '/hi-api/hashrateindex/coin/bitcoin/price?span=1M',
  '/hi-api/hashrateindex/asic/models',
  '/hi-api/hashrateindex/asic/roi?currency=USD',
  '/hi-api/hashrateindex/network/difficulty-adjustment',
  '/hi-api/hashrateindex/asic/price-index?currency=USD&span=1Y',
  '/hi-api/hashrateindex/asic/price-index?currency=USD&span=3M'
];

/* nombre de archivo estable para una ruta con query */
function fileFor(p) {
  return p.replace(/^\//, '').replace(/\?/g, '__').replace(/[&=]/g, m => (m === '&' ? '_' : '-')) + '.json';
}

async function fetchJson(p) {
  const res = await fetch(ORIGIN + p, {
    headers: { accept: 'application/json', 'user-agent': UA },
    signal: AbortSignal.timeout(25000)
  });
  if (!res.ok) throw new Error(p + ' -> HTTP ' + res.status);
  return res.json();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  let okCount = 0;
  const errors = [];

  const results = await Promise.all(EP.map(async (p) => {
    try { return { p, data: await fetchJson(p) }; }
    catch (e) { return { p, error: String((e && e.message) || e) }; }
  }));

  for (const r of results) {
    const file = path.join(OUT, fileFor(r.p));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (r.error) {
      errors.push(r.error);
      console.log('  ERR', r.p, r.error);
      continue;
    }
    fs.writeFileSync(file, JSON.stringify(r.data));
    okCount++;
    console.log('  ok ', r.p);
  }

  /* mercado (marketplaces + lotes OTC) */
  let marketInfo = { ok: false };
  try {
    const market = await getMarket({ force: true });
    fs.writeFileSync(path.join(OUT, 'market.json'), JSON.stringify(market));
    marketInfo = {
      ok: market.ok,
      items: market.items.length,
      sources: (market.sources || []).map((s) => ({ label: s.label, count: s.count, ok: s.ok }))
    };
    console.log('  ok  /market ->', market.items.length, 'ofertas');
  } catch (e) {
    errors.push('/market -> ' + String((e && e.message) || e));
    console.log('  ERR /market', e && e.message);
  }

  const status = {
    generatedAt: new Date().toISOString(),
    endpoints: okCount,
    endpointsTotal: EP.length,
    market: marketInfo,
    errors
  };
  fs.writeFileSync(path.join(__dirname, 'public', 'status.json'), JSON.stringify(status, null, 2));
  console.log('\nstatus.json:', JSON.stringify(status.market));
  if (!okCount) process.exitCode = 1;
})();
