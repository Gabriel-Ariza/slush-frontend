# Slush del Barrio · `webApp/` (Frontend)

Frontend **vanilla JS** sin build step, servido como estático en Vercel. Se compone de
dos clientes HTTP independientes sobre la misma API-First (`/api/v1`):

- **TMA** (`webApp/index.html` + `webApp/tma/`): Mini App de Telegram, ligera, para operación móvil en barra.
- **Panel Admin** (`webApp/admin/`): panel de administración de la sede.
- **`webApp/shared/`**: capa común reutilizable por ambos clientes (utilidades puras).

> Toda la lógica de negocio vive en el backend (`src/`). El frontend solo orquesta, pinta y llama a la API.

## Árbol de carpetas (TMA + Panel Admin)

```
webApp/
├─ index.html                   # Entry de la TMA en la raíz (URL `/` intacta): carga /tma/css/*.css + /tma/js/main.js (type=module)
├─ shared/                      # Capa común (utilidades puras, sin DOM)
│  ├─ formatters.js             # esc, num, trimNum, fmtMoney, fmtVolumen, iniciales, nombreMezclaLimpio, debounce
│  └─ inventory-rules.js        # SUBCATEGORIAS, estadoStock, subcatLabel, ESTADO_*/TIPO_*/UNIDAD_*/CAT_*/ROL_LABEL
├─ tma/                         # Mini App de Telegram (operación móvil en barra)
│  ├─ css/                      # Hojas modulares cargadas EN ESTE ORDEN (cascada)
│  │  ├─ tokens.css             # Variables de diseño (:root) y base/reset
│  │  ├─ layout.css             # Shell, cabecera, hero, búsqueda, toast y navegación inferior
│  │  ├─ pos.css                # Menú + Comanda: categorías, productos, carrito, pago y dialog de producto
│  │  └─ operations.css         # Tanques, Merma, banner de caja, bottom-sheet + media queries (al final)
│  └─ js/                      # ES Modules nativos (entry: main.js)
│     ├─ main.js                # Orquestador: switchView, applyBootstrap, loadMenu, refrescarCatalogo, initialize, bindEvents
│     ├─ config.js              # CONFIG, state, hooks de orquestación, constantes de pago/merma y utilidades puras
│     ├─ api-client.js          # ApiError, ApiClient y cliente `api` (fetch + Bearer + timeouts)
│     ├─ dom.js                 # Helpers `$`/`$$` y mapa centralizado `elements`
│     ├─ ui/
│     │  └─ toast.js            # showToast, setServiceStatus, showFatalState, renderEstadoCaja
│     └─ views/
│        ├─ menu.js             # Normaliza catálogo, categorías/productos y configurador (sabores/adicionales)
│        ├─ cart.js             # Carrito, domicilio, pago (mixto), totales y envío de comanda
│        ├─ tanks.js            # Tanques en vivo: Recargar, Cambiar sabor y Cerrar
│        └─ merma.js            # Merma: pestañas, tarjetas y bottom-sheet ligero
└─ admin/
   ├─ index.html                # Entry HTML: carga CSS modulares + /admin/js/main.js (type=module)
   ├─ css/                      # Hojas modulares cargadas EN ESTE ORDEN (cascada)
   │  ├─ tokens.css             # Variables de diseño (:root) y base/reset
   │  ├─ components.css         # Botones, formularios, píldoras, KPIs, filtros, listas, toasts
   │  ├─ layout.css             # Login, shell de la app (sidebar) y contenido
   │  ├─ drawer.css             # Drawer, ajuste de stock, editor de receta, preview TMA
   │  ├─ viability.css          # Analizador de viabilidad financiera
   │  └─ responsive.css         # Media queries (al final, para ganar la cascada)
   └─ js/                       # ES Modules nativos (entry: main.js)
      ├─ main.js                # Orquestador: cacheDom, render, bootApp, refrescar, wireNav/Content, boot
      ├─ config.js              # API_BASE, state centralizado, porId/replace*/mezclasActivas/nombreSede, hook de render
      ├─ session.js             # getToken/getUser/saveSession/clearSession/decodeJwt/tokenValido (sessionStorage)
      ├─ api-client.js          # ApiError, apiRequest, setOnUnauthorized, cargarInsumos/Mezclas/Productos/Todo
      ├─ dom.js                 # Helpers técnicos $ y $$
      ├─ ui/
      │  ├─ toast.js            # Notificaciones efímeras
      │  ├─ drawer.js           # initDrawer/openDrawer/presentDrawer/presentOrOpen/closeDrawer/setDrawerTabHandler
      │  └─ primitives.js       # kpi*/chip/options/option2/switchRow/emptyRow/btnLoading
      ├─ auth/
      │  └─ login.js            # wireLogin, leerParametrosLogin, aplicarModoLogin, showLogin/App, pintarUsuario, doLogout
      ├─ inventory/
      │  ├─ inventory-view.js   # renderInventario/renderInvList, KPIs, filtros, tablas e históricos, proyección 16oz
      │  ├─ stock-adjust.js     # ajustarHtml + wireAjustar (compartido insumos/mezclas)
      │  ├─ insumo-drawer.js    # abrirDrawerInsumo, datos/subcategoría y eliminarInsumo (impacto)
      │  └─ mezcla-drawer.js    # abrirDrawerMezcla, datos y eliminarMezcla (solo 0 ml sin tanque)
      └─ products/
         ├─ products-view.js    # renderProductos/renderProdList + toggle rápido
         ├─ product-drawer.js   # abrirDrawerProducto, tmaCardHtml, recetaEditorHtml, guardar/eliminar
         └─ viability.js        # viabilidadHtml/wireViabilidad, desgloseCostos, costoMezclaBase, métricas
```

## Responsabilidad de cada módulo

| Módulo | Responsabilidad |
| --- | --- |
| `config.js` | Config global: `API_BASE` (lee `<meta name="api-base-url">`), `state`, helpers de colecciones y hook de re-render. |
| `session.js` | Persistencia y validación del JWT y del usuario en `sessionStorage`. Dueño de las claves `slush_admin_token`/`slush_admin_user`. |
| `api-client.js` | Cliente `fetch` único: cabeceras, Bearer, parseo y errores (`ApiError`). Registra `onUnauthorized` (sin depender de `login.js`). |
| `dom.js` | Helpers técnicos `$`/`$$`. |
| `ui/*` | Primitivas de interfaz sin estado de dominio (toast, drawer, KPIs/chips/botones). |
| `auth/login.js` | Login dual (Telegram ID + PIN y usuario + contraseña), sesión, logout y handler de sesión expirada. |
| `inventory/*` | Sección Inventario y sus drawers (insumos/mezclas + ajuste de stock compartido). |
| `products/*` | Sección Productos, drawer con editor de receta y analizador de viabilidad. |
| `main.js` | Orquestador: cachea el DOM, inyecta hooks, enlaza eventos y arranca la app. |

## Flujo de datos (API-First)

1. `main.boot()` → cachea el DOM, inyecta hooks (`setRenderHook`, `setOnLoginSuccess`),
   enlaza login/nav/contenido, inicializa el drawer y lee los parámetros de la URL.
2. Si hay token válido → `bootApp()`; si no → `showLogin()`.
3. `bootApp()` → `cargarTodo()` (`GET /api/v1/admin/{insumos,mezclas,productos}`) →
   vuelca en `state` → `render()`.
4. `render()` → `renderInventario()` o `renderProductos()` según `state.section`.
5. Las acciones (chips, KPIs, abrir/crear/editar) se resuelven por **delegación de
   eventos** en `#content` (`wireContent`) y abren drawers.
6. Los drawers llaman a `apiRequest()` (`POST/PATCH/PUT/DELETE`) y, al terminar,
   actualizan `state` (`replace*` o `cargar*`) y disparan `render()` (hook de `config.js`).
7. Ante `401/403`, `api-client` invoca el handler registrado por `login.js`:
   `clearSession()` + `closeDrawer(true)` + `showLogin()`.

## Cómo agregar una nueva sección (p. ej. *Caja y Turnos* o *Reportes*)

1. **HTML**: en `admin/index.html`, quita `disabled` y `nav-item--soon` del botón y dale
   `data-section="caja"` (o `"reportes"`).
2. **Vista**: crea `admin/js/caja/caja-view.js` con `export function renderCaja()` que
   pinte en `#content` (usa `state`, `esc` y las primitivas de `ui/`).
3. **Orquestador**: en `main.js`, importa `renderCaja` y añade la rama en `render()`:
   `else if (state.section === "caja") renderCaja();`.
4. **Datos**: si necesita endpoints nuevos, agrega `cargarCaja()` en `api-client.js` y
   llama a la API desde la vista/drawer (nunca lógica de negocio en el front).
5. **Drawer (opcional)**: crea `caja-drawer.js` con `abrirDrawerCaja()` y conéctalo en
   `onContentClick` (`action === "open-caja"`).
6. **CSS**: reutiliza `components.css`; si la vista es pesada, añade un parcial nuevo en
   `admin/css/` y cárgalo en `index.html` **antes** de `responsive.css`.
7. **Prueba**: `node --check` sobre los nuevos `.js` (como ESM) y revisa que cada `import`
   relativo apunte a un archivo existente con extensión `.js`.

## Política de rutas (Vercel, sin build step)

- **Assets del HTML**: siempre rutas **absolutas** desde la raíz del sitio
  (`/admin/css/*.css`, `/admin/js/main.js`). Así el panel funciona igual servido en
  `/admin` o en `/admin/`.
- **Imports internos (ES Modules)**: rutas **relativas** con extensión `.js` obligatoria
  (`./config.js`, `../ui/toast.js`, `../../../shared/formatters.js`). El navegador resuelve
  el grafo sin bundler.
- **CSS**: se cargan como `<link rel="stylesheet">` en `index.html` **en el orden de
  cascada** (tokens → components → layout → drawer → viability → responsive).

## Convenciones

- **ES Modules nativos**, `const`/`let`, `async/await` y JSDoc breve en cada módulo y
  función pública (`@param`/`@returns`).
- **Idioma**: nombres de dominio en español (`insumo`, `mezcla`, `receta`), utilidades
  técnicas en inglés (`render`, `debounce`, `apiRequest`).
- **Sin dependencias circulares**: la comunicación hacia el orquestador se hace por hooks
  (`setRenderHook`, `setOnLoginSuccess`, `setOnUnauthorized`).
- **Aislamiento multitenant**: la sede y el rol salen del token; el front nunca envía `sede_id`.
