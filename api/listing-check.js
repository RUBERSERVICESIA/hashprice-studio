/* Verificación en vivo de la ficha de un vendedor (Vercel serverless). */
const UA = 'HashPriceStudio/1.8 (+web)';
const cache = new Map();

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

module.exports = async (req, res) => {
  const url = String(req.query.url || '');
  if (!/^https?:\/\//i.test(url)) { res.status(400).json({ ok: false, error: 'url no válida' }); return; }
  const hit = cache.get(url);
  if (hit && Date.now() - hit.ts < 6 * 60 * 60 * 1000) {
    res.status(200).json(Object.assign({ ok: true, cached: true }, hit.data));
    return;
  }
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html' }, signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const html = await r.text();
    const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const ships = [];
    const rx = /((?:ships?|env[ií]a|delivery|entrega)[^.]{0,80}(?:days?|d[ií]as|business|h[aá]biles)[^.]{0,40})/gi;
    let m;
    while ((m = rx.exec(text)) && ships.length < 3) ships.push(m[1].replace(/\s+/g, ' ').trim());
    const data = { th: extractHashrate(text), policies: { shipping: ships } };
    cache.set(url, { ts: Date.now(), data });
    res.status(200).json(Object.assign({ ok: true, cached: false }, data));
  } catch (err) {
    res.status(200).json({ ok: false, error: String((err && err.message) || err) });
  }
};
