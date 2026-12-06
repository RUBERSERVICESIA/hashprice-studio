# HashPrice Studio · PWA para iPhone + proxy de datos

Aplicación de rentabilidad de minería Bitcoin (hashprice, dificultad, precios de ASIC y lotes OTC)
servida como **PWA instalable desde Safari**, con un proxy propio porque la fuente de datos
(`data.hashrateindex.com`) no permite CORS.

## Despliegue en Vercel (gratis, sin tarjeta)

1. Entra a [vercel.com](https://vercel.com) → **Sign up / Log in with GitHub**.
2. **Add New… → Project** → *Import Git Repository* → autoriza y elige `hashprice-studio`.
3. No toques nada: Vercel detecta las funciones de `api/` y los estáticos de `public/`.
   Pulsa **Deploy**.
4. En ~1 minuto tendrás `https://hashprice-studio-xxxx.vercel.app`.

Estructura que usa Vercel:

| Ruta | Archivo |
|---|---|
| `/hi-api/hashrateindex/...` | `api/hi-api/[...path].js` (proxy) |
| `/market` | `api/market.js` |
| `/listing-check?url=` | `api/listing-check.js` |
| `/health` | `api/health.js` |
| `/` y resto | `public/` (estáticos) |

## Despliegue en Render (requiere tarjeta de verificación)

`render.yaml` está incluido: *New → Blueprint* con este repo. El plan Free no cobra, pero Render
exige un método de pago en la cuenta para crear servicios web.

## Local

```bash
node server.js            # servidor completo (Render/HF/local): http://localhost:8787
node vercel/local.js      # emula el enrutado de Vercel:        http://localhost:8901
```

## Estructura

```
server.js        servidor Node completo (proxy + market + verificación + estáticos)
market.js        adaptadores de Altair, MiningStore, AsicMarketPlace, D-Central y Kaboomracks
api/             funciones serverless para Vercel
public/          la PWA (index.html, app.js, calc.js, styles.css, platform-web.js, sw.js, icons/)
render.yaml      configuración de Render
```

Instrucciones completas para el iPhone: [README-IOS.md](README-IOS.md).

## Limitaciones conocidas

- **Altair Tech** ahora exige un captcha (`sgcaptcha`) para su API: la app lo muestra sin ofertas
  y mantiene el resto de fuentes. El enlace directo sigue funcionando.
- **Kaboomracks** se lee del canal público de Telegram; los lotes cambian a diario.
