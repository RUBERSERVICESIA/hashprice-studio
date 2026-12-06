# HashPrice Studio en el iPhone

La app es la misma (mismos datos, mismos cálculos), servida como **PWA**: se instala desde
Safari en la pantalla de inicio, con icono y pantalla completa, sin App Store ni firmas.

---

## 1. ¿Qué forma hay de instalarlo y qué tan confiable es?

| Opción | Cómo se instala | Confianza / vigencia | Recomendación |
|---|---|---|---|
| **A · PWA desde Safari** | Abres la URL HTTPS → Compartir → **Añadir a pantalla de inicio** | HTTPS normal, **sin perfiles de empresa**, sin cuenta de desarrollador, **no caduca**, se actualiza sola | **Sí, es la vía** |
| **B · TestFlight (nativa)** | Necesitas Apple Developer (**99 USD/año**), Mac con Xcode y subir el build | Firma de Apple, 90 días por versión | Solo si quieres app nativa real |
| **C · Sideload (AltStore/Sideloadly)** | AltStore con tu Apple ID + PC/Mac para firmar | **Caduca cada 7 días**, hay que reconectar el PC | No conviene para reuniones |

> Las apps "gratis de firma" que caducan o piden confiar en un perfil de empresa son justo lo que
> **no** conviene: la PWA evita todo eso porque no es una app instalada, es tu propio servidor.

---

## 2. Puesta en marcha (Opción A)

La web no puede llamar directamente a `data.hashrateindex.com` (bloquea CORS), así que la app
lleva un **proxy** propio en `ios/server.js`.

### 2.0 URL pública inmediata (sin cuenta, sin desplegar)

```bat
ios\servir-en-casa.bat
```

Arranca el servidor **y** un túnel de Cloudflare sin cuenta, y muestra una URL
`https://algo.trycloudflare.com` válida mientras esa ventana esté abierta y la PC encendida.
Es la forma más rápida de instalarla en el iPhone hoy mismo.

> La URL cambia cada vez que reinicias el túnel y depende de que la PC no se suspenda.
> Para una URL fija y sin PC encendida, usa el despliegue del punto 2.2 o un túnel con nombre
> (requiere cuenta gratuita de Cloudflare).

### 2.1 Probar en tu red (sin túnel)

```bash
cd ios
npm start
```

Abre en el iPhone (misma Wi-Fi): `http://IP-DE-TU-PC:8787` (solo HTTP: Safari no permite
"Añadir a pantalla de inicio" con PWA completa fuera de HTTPS, aunque la abre igual).

### 2.2 Desplegar gratis en Render (URL fija, sin PC)

1. Corre `ios\preparar-despliegue.bat` y se genera `ios-deploy.zip` con lo necesario.
2. Sube ese contenido a un repositorio de GitHub (puede ser privado) o usa el botón de Render
   para conectar el repo.
3. En [render.com](https://render.com): **New → Web Service** → conecta el repo → Render detecta
   `render.yaml` (o pon *Start Command*: `node server.js`) → **Create**.
4. Espera 1–2 minutos: te da una URL `https://hashprice-studio.onrender.com`.

El plan gratuito **duerme tras 15 minutos sin uso** y tarda ~30 s en despertar la primera vez.

### 2.3 Alternativa con Fly.io / Railway

- Fly: `fly launch` dentro de `ios/` (elige la región más cercana) y `fly deploy`.
- Railway: nuevo proyecto desde el repo; *Start Command* `node server.js`.

Ambos detectan Node automáticamente (no hay dependencias que instalar).

---

## 3. Qué cambia respecto a la versión de escritorio

| Función | Escritorio (Electron) | iPhone (PWA) |
|---|---|---|
| Panel, Rentabilidad, Equipos, Marketplace, Energía, Red, Ajustes | ✅ | ✅ (barra inferior, una columna) |
| Precios de 5 fuentes + canales OTC + MOQ | ✅ | ✅ |
| Carta del vendedor y verificación en vivo | ✅ | ✅ |
| Escaneo automático cada 30 min | En la app | **En el servidor** (la app del teléfono no corre en segundo plano) |
| Datos offline | caché local | última copia en caché del service worker |
| Ajustes del usuario | `settings.json` | `localStorage` del teléfono |

**Límites honestos de iOS:** el sistema suspende las webs en segundo plano, así que el refresco
ocurre al abrir la app y cada 60 s mientras está visible; las descargas de mercado las hace el
servidor. Tampoco hay notificaciones push en esta versión (iOS 16.4+ las soporta, pero requieren
servidor de notificaciones propio).

---

## 4. Archivos

```
ios/
  server.js        proxy de datos + market + verificación + estáticos
  market.js        copia del motor de marketplaces (la genera sync.js)
  sync.js          copia la app de escritorio a public/ (una sola fuente)
  preview.js       vista previa 390×844 con Electron (para verificar sin teléfono)
  public/          la PWA: index.html, app.js, calc.js, styles.css,
                   platform-web.js, manifest.webmanifest, sw.js, icons/
```

Cuando cambies algo en `src/` o en `market.js`, ejecuta `npm run sync` para actualizar la PWA.
Si tocas el CSS/JS, sube la versión de caché en `src/sw.js` (`hps-v2` → `hps-v3`).
