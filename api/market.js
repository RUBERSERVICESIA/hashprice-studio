/* Ofertas de marketplaces + canales OTC (Vercel serverless). */
const { getMarket } = require('../market');

let snapshot = null;

module.exports = async (req, res) => {
  const force = String(req.query.force || '') === '1';
  const fresh = snapshot && Date.now() - snapshot.ts < 15 * 60 * 1000;
  try {
    if (fresh && !force) {
      res.setHeader('cache-control', 'public, max-age=300');
      res.status(200).json(snapshot.data);
      return;
    }
    const data = await getMarket({ force: force });
    snapshot = { ts: Date.now(), data };
    res.setHeader('cache-control', 'public, max-age=300');
    res.status(200).json(data);
  } catch (err) {
    if (snapshot) { res.status(200).json(snapshot.data); return; }
    res.status(500).json({ ok: false, error: String((err && err.message) || err) });
  }
};
