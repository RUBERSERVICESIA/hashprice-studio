/* ============================================================================
   HashPrice Studio — servidor para iOS / web
   Sirve la PWA y hace de proxy con la fuente de datos (que no permite CORS).

   Uso local:      node server.js            → http://localhost:8787
   Uso en hosting: PORT lo asigna el proveedor (Render/Railway/Fly)

   Rutas:
     GET /hi-api/hashrateindex/...   proxy a data.hashrateindex.com (caché 60 s)
     GET /market[?force=1]           ofertas de marketplaces (caché 15 min)
     GET /listing-check?url=...      verificación en vivo de una ficha
     GET /*                          archivos estáticos de /public
   ============================================================================ */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { getMarket } = require('./market');

const PORT = Number(process.env.PORT) || 8787;
const ROOT = path.join(__dirname, 'public');
const ORIGIN = 'https://data.hashrateindex.com';
const UA = 'HashPriceStudio/1.7 (+ios; web)';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml'
};

/* ---------- caché simple ---------- */
const cache = new Map();
function cached(key, ttlMs, producer) {
  const hit = cache.get(key);
  const now = Date.now();
  if (hit && now - hit.ts < ttlMs) return Promise.resolve({ data: hit.data, cached: true, ts: hit.ts });
  return producer().then((data) => {
    cache.set(key, { data: data, ts: Date.now() });
    return { data: data, cached: false, ts: Date.now() };
  });
}

/* ---------- proxy de la API ---------- */
async function proxyApi(pathname) {
  if (!/^\/hi-api\/hashrateindex\//.test(pathname)) throw new Error('ruta no permitida');
  return cached('api:' + pathname, 60 * 1000, async () => {
    const res = await fetch(ORIGIN + pathname, {
      headers: { accept: 'application/json', 'user-agent': UA },
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  });
}

/* ---------- verificación de ficha ---------- */
function extractHashrate(text) {
  const pats = [
    /hashrate[^0-9]{0,40}(\d{1,4}(?:[.,]\d+)?)\s*(?:th\s*\/?\s*s?|th|t)\b/i,
    /(\d{2,4}(?:[.,]\d+)?)\s*th\s*\/\s*s/i,
    /\b(\d{2,4}(?:[.,]\d+)?)\s*th\b/i
  ];
  for (const rx of pats) {
    const m = text.match(rx);
    if (m) {
      const v = parseFloat(m[1].replace(',', '.'));
      if (isFinite(v) && v >= 1) return v;
    }
  }
  return null;
}

async function listingCheck(url) {
  if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'url no válida' };
  return cached('page:' + url, 6 * 60 * 60 * 1000, async () => {
    const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html' }, signal: AbortSignal.timeout(14000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const html = await res.text();
    const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ');
    const ships = [];
    const rx = /((?:ships?|env[ií]a|delivery|entrega)[^.]{0,80}(?:days?|d[ií]as|business|h[aá]biles)[^.]{0,40})/gi;
    let m;
    while ((m = rx.exec(text)) && ships.length < 3) ships.push(m[1].replace(/\s+/g, ' ').trim());
    return { th: extractHashrate(text), policies: { shipping: ships } };
  }).then((r) => Object.assign({ ok: true, cached: r.cached }, r.data));
}

/* ---------- estáticos ---------- */
function serveStatic(pathname, res) {
  const safe = path.normalize(decodeURIComponent(pathname)).replace(/^(\.\.[\/\\])+/, '');
  let file = path.join(ROOT, safe === '/' || safe === '\\' ? 'index.html' : safe);
  if (!file.startsWith(ROOT)) { res.writeHead(403).end('forbidden'); return; }
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) {
      if (!path.extname(file)) { file = path.join(ROOT, 'index.html'); } else { res.writeHead(404).end('not found'); return; }
    }
    fs.readFile(file, (e2, buf) => {
      if (e2) { res.writeHead(404).end('not found'); return; }
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' });
      res.end(buf);
    });
  });
}

/* ---------- servidor ---------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', 'accept, content-type');

  if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }

  try {
    if (p.startsWith('/hi-api/')) {
      const out = await proxyApi(p + (url.search || ''));
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(out.data));
      return;
    }

    if (p === '/market') {
      const force = url.searchParams.get('force') === '1';
      const market = force
        ? await getMarket({ force: true })
        : (await cached('market', 15 * 60 * 1000, () => getMarket({ force: false }))).data;
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(Object.assign({}, market, { history: market.history || [] })));
      return;
    }

    if (p === '/listing-check') {
      const out = await listingCheck(url.searchParams.get('url') || '');
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(out));
      return;
    }

    if (p === '/health') { res.writeHead(200).end('ok'); return; }

    serveStatic(p, res);
  } catch (err) {
    res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: String((err && err.message) || err) }));
  }
});

server.listen(PORT, () => {
  console.log('HashPrice Studio · servidor iOS en http://localhost:' + PORT);
  console.log('En la red local: http://<IP-de-esta-PC>:' + PORT);
});
