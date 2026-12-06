/* Proxy a Hashrate Index para Vercel (función serverless). */
const ORIGIN = 'https://data.hashrateindex.com';
const UA = 'HashPriceStudio/1.8 (+web)';

const cache = new Map();

async function proxy(pathname, search) {
  const key = pathname + (search || '');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.ts < 60000) return hit.data;
  const res = await fetch(ORIGIN + key, {
    headers: { accept: 'application/json', 'user-agent': UA },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  cache.set(key, { data, ts: Date.now() });
  return data;
}

module.exports = async (req, res) => {
  try {
    const u = new URL(req.url, 'https://local');
    const q = u.search;
    const parts = [].concat(req.query.path || []);
    const pathname = '/hi-api/' + parts.join('/');
    if (!/^\/hi-api\/hashrateindex\//.test(pathname)) {
      res.status(400).json({ error: 'ruta no permitida' });
      return;
    }
    const data = await proxy(pathname, q);
    res.setHeader('cache-control', 'public, max-age=60');
    res.status(200).json(data);
  } catch (err) {
    res.status(502).json({ error: String((err && err.message) || err) });
  }
};
