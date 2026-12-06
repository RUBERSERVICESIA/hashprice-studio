module.exports = (req, res) => {
  res.setHeader('cache-control', 'no-store');
  res.status(200).json({ ok: true, service: 'hashprice-studio', ts: Date.now() });
};
