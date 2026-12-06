/* ==========================================================================
   HashPrice Studio — puente para navegador / iOS (PWA)
   Tres modos, sin tocar app.js:
     · Electron  → ya existe window.api (IPC), aquí no se hace nada
     · Servidor  → HTTP al proxy (/hi-api, /market, /listing-check)
     · Estático  → JSON generados por GitHub Actions en /snapshot/*.json
   ========================================================================== */
(function () {
  'use strict';
  if (window.api) return;                       // Electron: no se instala nada

  var STATIC = !!window.__HPS_STATIC__;
  var LS = 'hps-settings-v1';

  function readSettings() {
    try { return JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { return {}; }
  }
  function writeSettings(patch) {
    try { localStorage.setItem(LS, JSON.stringify(patch || {})); } catch (e) { }
    return patch;
  }

  async function jsonFetch(url, init) {
    const res = await fetch(url, init);
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch (e) { body = null; }
    return { res: res, body: body };
  }

  /* ruta de la API → archivo del snapshot: /hi-api/x?y=1&z=2 → snapshot/hi-api/x__y-1_z-2.json */
  function snapPath(p) {
    var clean = String(p).replace(/^\//, '').replace(/\?/g, '__').replace(/[&=]/g, function (m) {
      return m === '&' ? '_' : '-';
    });
    return 'snapshot/' + clean + '.json';
  }

  async function getLive(pathname) {
    try {
      const out = await jsonFetch(String(pathname).replace(/^\//, ''), { headers: { accept: 'application/json' } });
      if (!out.res.ok) return { ok: false, error: 'HTTP ' + out.res.status };
      return { ok: true, data: out.body, ts: Date.now(), cached: false };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  }

  async function getSnapshot(pathname) {
    try {
      const out = await jsonFetch(snapPath(pathname), { headers: { accept: 'application/json' } });
      if (!out.res.ok) return { ok: false, error: 'HTTP ' + out.res.status };
      return { ok: true, data: out.body, ts: Date.now(), cached: false };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  }

  window.api = {
    get: function (pathname) {
      return STATIC ? getSnapshot(pathname) : getLive(pathname);
    },

    market: async function (opts) {
      const url = STATIC ? 'snapshot/market.json'
        : 'market' + (opts && opts.force ? '?force=1' : '');
      const out = await jsonFetch(url, { headers: { accept: 'application/json' } });
      if (!out.body) throw new Error('mercado sin respuesta');
      return out.body;
    },

    marketScan: async function () {
      try {
        const out = await jsonFetch(STATIC ? 'snapshot/market.json'
          : 'market?force=1', { headers: { accept: 'application/json' } });
        return out.body || { ok: false };
      } catch (e) { return { ok: false, error: String(e.message || e) }; }
    },

    marketStatus: async function () { return { minutes: 30, lastScan: null }; },

    listingCheck: async function () {
      if (STATIC) {
        return { ok: false, error: 'verificación en vivo no disponible en la versión estática' };
      }
      try {
        const out = await jsonFetch('listing-check?url=' + encodeURIComponent(url), {
          headers: { accept: 'application/json' }
        });
        return out.body || { ok: false, error: 'sin respuesta' };
      } catch (err) {
        return { ok: false, error: String((err && err.message) || err) };
      }
    },

    getSettings: async function () { return readSettings(); },
    setSettings: async function (patch) { return writeSettings(patch); },
    meta: async function () {
      return { version: '1.9.0', platform: STATIC ? 'github-pages' : 'web', electron: null, chrome: null };
    },
    open: function (url) {
      if (/^https?:\/\//i.test(String(url || ''))) window.open(url, '_blank', 'noopener');
    },
    onMarketUpdate: function () { /* sin push en web */ }
  };

  /* Aviso honesto de frescura cuando los datos son de un snapshot */
  if (STATIC) {
    try {
      fetch('status.json').then(function (r) { return r.json(); }).then(function (s) {
        var when = new Date(s.generatedAt);
        var hh = String(when.getHours()).padStart(2, '0');
        var mm = String(when.getMinutes()).padStart(2, '0');
        var tag = document.createElement('div');
        tag.textContent = 'Datos del ' + hh + ':' + mm + ' · se actualizan cada 30 min';
        tag.style.cssText = 'margin:0 0 12px;font:500 10.5px/1.3 system-ui,-apple-system,sans-serif;color:#6B6353;' +
          'background:rgba(244,238,226,.92);border:1px solid #E3D6BF;border-radius:8px;padding:6px 10px;text-align:center';
        var host = document.querySelector('.content');
        if (host) host.insertBefore(tag, host.firstChild);
        else document.body.appendChild(tag);
      }).catch(function () { });
    } catch (e) { }
  }

  /* Service worker (solo https o localhost) */
  try {
    const secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if ('serviceWorker' in navigator && secure) {
      navigator.serviceWorker.register('sw.js').catch(function () { });
    }
  } catch (e) { }
})();
