(() => {
  "use strict";

  // Contrato real de FastAPI (Fase 2). Rutas canónicas bajo /api/v1.
  const CONFIG = Object.freeze({
    //apiBaseUrl: document.querySelector('meta[name="api-base-url"]')?.content?.replace(/\/$/, "") || "",
    apiBaseUrl: "https://3-224-148-13.sslip.io",
    endpoints: Object.freeze({
      authenticate: "/api/v1/auth/telegram",
      bootstrap: "/api/v1/catalog/bootstrap",
      orders: "/api/v1/orders",
      tanks: "/api/v1/inventory/tanques/activos",
      mezclas: "/api/v1/inventory/mezclas",
      insumosMerma: "/api/v1/inventory/insumos-merma"
    }),
    requestTimeoutMs: 15000,
    maxQuantityPerLine: 30,
    defaultDeliveryFee: 2000,
    maxDeliveryFee: 10000,
    // Cooldown anti-ráfaga para la recarga silenciosa del catálogo al volver el foco.
    bootstrapCooldownMs: 15000
  });

  // Orden de presentación de la carta: COMPUESTO -> DIRECTO -> ADICIONAL.
  const ORDEN_CATEGORIAS = Object.freeze({ COMPUESTO: 0, DIRECTO: 1, ADICIONAL: 2 });
  const DEFAULT_FLAVOR_COLOR = "#10B981";

  const telegram = window.Telegram?.WebApp ?? null;
  const money = new Intl.NumberFormat("es-CO", {
    style: "currency", currency: "COP", maximumFractionDigits: 0
  });

  const state = {
    token: null,
    user: null,
    branch: null,
    products: [],
    flavors: [],
    addons: [],
    cart: [],
    category: "Todos",
    query: "",
    activeProduct: null,
    editingLineId: null,
    modalQuantity: 1,
    paymentMethod: "EFECTIVO",
    paymentMethods: [],
    submitting: false,
    // Fase 3.3 — vista Tanques (solo ADMIN/SUPER_ADMIN).
    currentView: "menu",
    tanks: [],
    mezclas: [],
    activeTank: null,
    // Fase 3.4 (cont.) — vista Merma (solo ADMIN/SUPER_ADMIN).
    mermaTab: "granizado",
    mermaInsumos: [],
    mermaQuery: "",
    activeMerma: null,
    // Fase 3.4 — estado de caja (bloqueo de venta si está cerrada / jornada prolongada).
    cajaAbierta: true,
    jornadaProlongada: false
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  const elements = {
    authState: $("#auth-state"),
    appContent: $("#app-content"),
    staffChip: $("#staff-chip"),
    staffName: $("#staff-name"),
    branchLabel: $("#branch-label"),
    serviceStatus: $("#service-status"),
    connectionLabel: $("#connection-label"),
    refreshButton: $("#refresh-button"),
    cartCount: $("#cart-count"),
    productGrid: $("#product-grid"),
    categoryList: $("#category-list"),
    productSearch: $("#product-search"),
    menuEmpty: $("#menu-empty"),
    menuFlavorsEmpty: $("#menu-flavors-empty"),
    menuUpdated: $("#menu-updated"),
    menuView: $("#menu-view"),
    cartView: $("#cart-view"),
    cartLines: $("#cart-lines"),
    cartEmpty: $("#cart-empty"),
    orderOptions: $("#order-options"),
    orderSummary: $("#order-summary"),
    summarySubtotal: $("#summary-subtotal"),
    summaryDeliveryRow: $("#summary-delivery-row"),
    summaryDelivery: $("#summary-delivery"),
    summaryTotal: $("#summary-total"),
    deliveryToggle: $("#delivery-toggle"),
    deliveryFields: $("#delivery-fields"),
    deliveryAddress: $("#delivery-address"),
    deliveryFee: $("#delivery-fee"),
    deliveryFeeQuick: $("#delivery-fee-quick"),
    orderNote: $("#order-note"),
    submitOrder: $("#submit-order"),
    paymentOptions: $("#payment-options"),
    paymentMixed: $("#payment-mixed"),
    mixedMethodA: $("#mixed-method-a"),
    mixedAmountA: $("#mixed-amount-a"),
    mixedMethodB: $("#mixed-method-b"),
    mixedAmountB: $("#mixed-amount-b"),
    dialog: $("#product-dialog"),
    dialogName: $("#dialog-product-name"),
    dialogDescription: $("#dialog-product-description"),
    flavorSection: $("#flavor-section"),
    flavorOptions: $("#flavor-options"),
    addonsSection: $("#addons-section"),
    addonOptions: $("#addon-options"),
    itemNote: $("#item-note"),
    quantityValue: $("#quantity-value"),
    quantityAvail: $("#quantity-avail"),
    saveProduct: $("#save-product"),
    toastRegion: $("#toast-region"),
    // Fase 3.3 — vista Tanques.
    welcomeRow: $(".welcome-row"),
    bottomNav: $("#bottom-nav"),
    navTanksTab: $("#nav-tanks-tab"),
    tanksView: $("#tanks-view"),
    tankList: $("#tank-list"),
    tanksEmpty: $("#tanks-empty"),
    tanksUpdated: $("#tanks-updated"),
    tankDialog: $("#tank-dialog"),
    tankDialogTitle: $("#tank-dialog-title"),
    tankDialogSubtitle: $("#tank-dialog-subtitle"),
    tankDialogBody: $("#tank-dialog-body"),
    closeTankDialog: $("#close-tank-dialog"),
    // Fase 3.4 (cont.) — vista Merma.
    navMermaTab: $("#nav-merma-tab"),
    mermaView: $("#merma-view"),
    mermaPills: $("#merma-pills"),
    mermaList: $("#merma-list"),
    mermaEmpty: $("#merma-empty"),
    mermaUpdated: $("#merma-updated"),
    mermaSheet: $("#merma-sheet"),
    mermaSheetTitle: $("#merma-sheet-title"),
    mermaSheetEyebrow: $("#merma-sheet-eyebrow"),
    mermaSheetSubtitle: $("#merma-sheet-subtitle"),
    mermaSheetBody: $("#merma-sheet-body"),
    mermaSheetClose: $("#merma-sheet-close")
  };

  class ApiError extends Error {
    constructor(message, status = 0, details = null) {
      super(message);
      this.name = "ApiError";
      this.status = status;
      this.details = details;
    }
  }

  class ApiClient {
    constructor(baseUrl, tokenProvider) {
      this.baseUrl = baseUrl;
      this.tokenProvider = tokenProvider;
    }

    async request(path, options = {}) {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), CONFIG.requestTimeoutMs);

      const headers = new Headers(options.headers || {});
      headers.set("Accept", "application/json");
      headers.set("ngrok-skip-browser-warning", "69420"); // <-- ESTA ES LA MAGIA
      if (options.body !== undefined) headers.set("Content-Type", "application/json");


      const token = this.tokenProvider();
      if (token) headers.set("Authorization", `Bearer ${token}`);

      try {
        const response = await fetch(`${this.baseUrl}${path}`, {
          ...options, headers, signal: controller.signal, credentials: "omit"
        });
        const contentType = response.headers.get("content-type") || "";
        const body = contentType.includes("application/json")
          ? await response.json()
          : await response.text();

        if (!response.ok) {
          const message = typeof body === "object" && body
            ? (body.detail || body.message || "No fue posible completar la solicitud.")
            : "No fue posible completar la solicitud.";
          throw new ApiError(String(message), response.status, body);
        }
        return body;
      } catch (error) {
        if (error.name === "AbortError") {
          throw new ApiError("La solicitud tardó demasiado. Comprueba tu conexión e inténtalo de nuevo.");
        }
        if (error instanceof TypeError) {
          throw new ApiError("No pudimos conectar con el servidor. Comprueba tu conexión.");
        }
        throw error;
      } finally {
        window.clearTimeout(timeout);
      }
    }

    authenticate(initData) {
      return this.request(CONFIG.endpoints.authenticate, {
        method: "POST",
        body: JSON.stringify({ init_data: initData })
      });
    }

    loadBootstrap() {
      return this.request(CONFIG.endpoints.bootstrap, { method: "GET" });
    }

    createOrder(payload, idempotencyKey) {
      return this.request(CONFIG.endpoints.orders, {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(payload)
      });
    }

    // Fase 3.3 — Tanques en vivo (roles ADMIN/SUPER_ADMIN).
    loadTanks() {
      return this.request(CONFIG.endpoints.tanks, { method: "GET" });
    }

    loadMezclas() {
      return this.request(CONFIG.endpoints.mezclas, { method: "GET" });
    }

    recargarTanque(tanqueId, body) {
      return this.request(`/api/v1/inventory/tanques/${tanqueId}/recargar`, {
        method: "POST",
        body: JSON.stringify(body)
      });
    }

    cambiarSaborTanque(tanqueId, body) {
      return this.request(`/api/v1/inventory/tanques/${tanqueId}/cambiar-sabor`, {
        method: "POST",
        body: JSON.stringify(body)
      });
    }

    cerrarTanque(tanqueId, body) {
      return this.request(`/api/v1/inventory/tanques/${tanqueId}/cerrar`, {
        method: "POST",
        body: JSON.stringify(body)
      });
    }

    // Fase 3.4 (cont.) — Vista Merma (insumos de barra + mermas de tanque/insumo).
    loadInsumosMerma() {
      return this.request(CONFIG.endpoints.insumosMerma, { method: "GET" });
    }

    mermaTanque(body) {
      return this.request("/api/v1/inventory/mermas/tanque", {
        method: "POST",
        body: JSON.stringify(body)
      });
    }

    mermaInsumo(body) {
      return this.request("/api/v1/inventory/mermas/insumo", {
        method: "POST",
        body: JSON.stringify(body)
      });
    }
  }

  const api = new ApiClient(CONFIG.apiBaseUrl, () => state.token);

  // Timestamp del último bootstrap aplicado (para el cooldown de la recarga silenciosa).
  let lastBootstrapAt = 0;

  // Pila de toasts compactos: se ubican ARRIBA (nunca a pantalla completa), no
  // bloquean clics/scroll y se cierran al tocarlos o solos a los ~2.5 s.
  let toastHideTimer = null;

  function ocultarToastRegion() {
    if (elements.toastRegion.children.length > 0) return;
    try {
      if (
        typeof elements.toastRegion.hidePopover === "function" &&
        elements.toastRegion.matches(":popover-open")
      ) {
        elements.toastRegion.hidePopover();
      }
    } catch (error) {
      /* sin soporte de Popover: no hay popover que cerrar */
    }
  }

  function showToast(message, type = "success") {
    const toast = document.createElement("div");
    toast.className = `toast${type === "error" ? " is-error" : ""}`;
    toast.textContent = message;
    // Cerrable al tocarlo (móvil): libera el mensaje sin esperar el temporizador.
    const cerrar = () => {
      toast.remove();
      ocultarToastRegion();
    };
    toast.addEventListener("click", cerrar);
    elements.toastRegion.replaceChildren(toast);
    // Top-layer (Popover): el toast se muestra SIEMPRE por encima de modales y
    // bottom-sheets (los `<dialog>` nativos ganan a cualquier z-index). Si el
    // webview no soporta Popover, cae al z-index alto (--z-toast).
    try {
      if (
        typeof elements.toastRegion.showPopover === "function" &&
        !elements.toastRegion.matches(":popover-open")
      ) {
        elements.toastRegion.showPopover();
      }
    } catch (error) {
      /* sin soporte de Popover: se mantiene el z-index alto */
    }
    window.clearTimeout(toastHideTimer);
    toastHideTimer = window.setTimeout(cerrar, 2500);
  }

  function setServiceStatus(message, isError = false) {
    elements.serviceStatus.textContent = message;
    $(".service-indicator").classList.toggle("is-error", isError);
    elements.connectionLabel.textContent = isError ? "Revisa tu conexión" : "Sesión protegida";
  }

  function showFatalState(title, message, retry = true) {
    elements.authState.replaceChildren();
    const heading = document.createElement("h2");
    heading.textContent = title;
    const paragraph = document.createElement("p");
    paragraph.textContent = message;
    elements.authState.append(heading, paragraph);
    if (retry) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button-primary";
      button.textContent = "Volver a intentar";
      button.addEventListener("click", initialize);
      elements.authState.append(button);
    }
    elements.authState.hidden = false;
    elements.appContent.hidden = true;
  }

  // Title Case tolerante: "mandarina" -> "Mandarina", "frutos rojos" -> "Frutos Rojos".
  function toTitleCase(value) {
    return String(value ?? "")
      .toLocaleLowerCase("es")
      .replace(/(^|\s)(\p{L})/gu, (_, sep, ch) => `${sep}${ch.toLocaleUpperCase("es")}`)
      .trim();
  }

  // Nombre limpio del sabor (Title Case, sin paréntesis): "Mandarina", "Frutos Rojos".
  function flavorDisplayName(item) {
    const raw = String(item.nombre ?? item.name ?? item.sabor ?? "Sabor").trim();
    const base = raw
      .replace(/^mezcla\s+/i, "")
      .replace(/\s*\([^)]*\)\s*$/i, "")
      .trim();
    return toTitleCase(base) || "Sabor";
  }

  // Licores del sabor en Title Case unidos por " + "; "Sin licor" si no trae.
  // "Mezcla Maracuya (Bolsa 6L)" + ["Vodka"] -> "Vodka"; ["Tequila","Vodka"] -> "Tequila + Vodka".
  function flavorLicorLabel(item) {
    let licores = (Array.isArray(item.licores) ? item.licores : [])
      .map(licor => String(licor).trim())
      .filter(Boolean);
    if (!licores.length) {
      // Respaldo: contenido entre paréntesis (p. ej. "maracuya(ron+vodka)"), ignorando "Bolsa N".
      const raw = String(item.nombre ?? item.name ?? "");
      const paren = raw.match(/\(([^)]*)\)/);
      if (paren && paren[1] && !/bolsa/i.test(paren[1])) {
        licores = paren[1].split(/[+,]/).map(parte => parte.trim()).filter(Boolean);
      }
    }
    return licores.length ? licores.map(toTitleCase).join(" + ") : "Sin licor";
  }

  // Capacidad de bolsa en litros: 6000 -> "Bolsa 6L", 1500 -> "Bolsa 1.5L".
  function formatCapacityL(value) {
    const ml = Number(value) || 0;
    const l = ml / 1000;
    const txt = Number.isInteger(l) ? String(l) : l.toFixed(1);
    return `Bolsa ${txt}L`;
  }

  // Stock en bodega: >= 10000 ml múltiplo de 1000 en litros ("18 L"); el resto en
  // ml con separador de miles ("6.000 ml").
  function formatStockMl(value) {
    const ml = Math.round(Number(value) || 0);
    if (ml >= 10000 && ml % 1000 === 0) return `${ml / 1000} L`;
    return `${new Intl.NumberFormat("es-CO").format(ml)} ml`;
  }

  // Volumen inteligente (espejo de `_fmt_ml` del notificador y `formato_volumen`
  // del bot): 6000 -> "6L", 5400 -> "5.4L", 5000 -> "5L"; 4858 -> "4.858 ml",
  // 550 -> "550 ml".
  function fmtVolumen(value) {
    const ml = Math.round(Number(value) || 0);
    if (ml >= 1000 && ml % 100 === 0) {
      const l = ml / 1000;
      const txt = Number.isInteger(l) ? String(l) : l.toFixed(1);
      return `${txt}L`;
    }
    return `${new Intl.NumberFormat("es-CO").format(ml)} ml`;
  }

  // Cantidad de un insumo respetando su unidad (UNIDAD / GR / ML).
  function fmtCantidadInsumo(unidad, value) {
    const n = Math.round(Number(value) || 0);
    const u = String(unidad || "").toUpperCase();
    if (u === "UNIDAD") return `${new Intl.NumberFormat("es-CO").format(n)} unid.`;
    if (u === "GR") return `${new Intl.NumberFormat("es-CO").format(n)} g`;
    return fmtVolumen(n);
  }

  // Peso de categoría para el orden estable de la carta (COMPUESTO -> DIRECTO -> ADICIONAL).
  function categoriaPeso(categoria) {
    const clave = String(categoria ?? "").toUpperCase();
    return ORDEN_CATEGORIAS[clave] ?? 99;
  }

  // Color de sabor seguro (#RRGGBB) con respaldo de marca.
  function normalizeColor(raw) {
    const valor = String(raw ?? "").trim();
    return /^#[0-9a-fA-F]{6}$/.test(valor) ? valor : DEFAULT_FLAVOR_COLOR;
  }

  // Entero opcional (null cuando el backend no envía disponibilidad).
  function toOptionalInt(raw) {
    if (raw === null || raw === undefined || raw === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }

  // {carga_tanque_dia_id: ~N} con claves string (coinciden con el id de los sabores).
  function normalizeDisponibilidadPorSabor(raw) {
    if (!raw || typeof raw !== "object") return null;
    const salida = {};
    Object.entries(raw).forEach(([clave, valor]) => {
      const n = Number(valor);
      if (Number.isFinite(n)) salida[String(clave)] = n;
    });
    return salida;
  }

  function normalizeBootstrap(data) {
    if (!data || typeof data !== "object") throw new ApiError("El servidor devolvió un menú inválido.");
    const products = Array.isArray(data.productos) ? data.productos : [];
    const flavors = Array.isArray(data.sabores_del_dia) ? data.sabores_del_dia : [];
    const addons = Array.isArray(data.adicionales) ? data.adicionales : [];

    return {
      products: products.map((item) => ({
        id: String(item.id),
        name: String(item.nombre ?? item.name ?? "Producto"),
        description: String(item.descripcion ?? item.description ?? ""),
        price: Number(item.precio ?? item.price),
        category: String(item.categoria ?? item.category ?? "General"),
        available: item.disponible !== false && item.available !== false,
        requiresFlavor: item.requiere_sabor !== false && item.requires_flavor !== false,
        stockDisponible: toOptionalInt(item.stock_disponible),
        disponibilidadAproximada: toOptionalInt(item.disponibilidad_aproximada),
        disponibilidadPorSabor: normalizeDisponibilidadPorSabor(item.disponibilidad_por_sabor)
      })).filter(item => item.id && Number.isFinite(item.price) && item.price >= 0),
      flavors: flavors.map((item) => ({
        id: String(item.carga_tanque_dia_id ?? item.id),
        // Título limpio (Title Case, sin paréntesis) + detalle del licor por separado.
        name: flavorDisplayName(item),
        licor: flavorLicorLabel(item),
        description: String(item.descripcion ?? item.description ?? ""),
        available: item.disponible !== false && item.available !== false,
        colorHex: normalizeColor(item.color_hex)
      })).filter(item => item.id),
      addons: addons.map((item) => ({
        id: String(item.id),
        name: String(item.nombre ?? item.name ?? "Adicional"),
        price: Number(item.precio ?? item.price),
        available: item.disponible !== false && item.available !== false
      })).filter(item => item.id && Number.isFinite(item.price) && item.price >= 0)
    };
  }

  function formatPrice(value) {
    return money.format(Number(value) || 0);
  }

  function getSelectedFlavorId() {
    return $('input[name="selected-flavor"]:checked', elements.flavorOptions)?.value ?? null;
  }

  function getSelectedAddonIds() {
    return $$('input[name="selected-addon"]:checked', elements.addonOptions).map(input => input.value);
  }

  function calculateModalPrice() {
    const product = state.activeProduct;
    if (!product) return 0;
    const addonsPrice = getSelectedAddonIds().reduce((sum, id) => {
      const addon = state.addons.find(item => item.id === id);
      return sum + (addon?.price || 0);
    }, 0);
    return (product.price + addonsPrice) * state.modalQuantity;
  }

  // ¿La categoría del producto activo es DIRECTO / COMPUESTO?
  function esProductoDirecto(product) {
    return String(product?.category ?? "").toUpperCase() === "DIRECTO";
  }

  function esProductoCompuesto(product) {
    return String(product?.category ?? "").toUpperCase() === "COMPUESTO";
  }

  // Cupo máximo de una línea para el producto activo. En DIRECTO nunca puede superar
  // el stock disponible menos las unidades de ese mismo producto ya en el carrito
  // (excluyendo la línea que se está editando, si aplica).
  function maxDisponibleProducto(product) {
    if (!esProductoDirecto(product)) return CONFIG.maxQuantityPerLine;
    const stock = Number.isFinite(product?.stockDisponible) ? product.stockDisponible : 0;
    const enCarrito = state.cart
      .filter(line => line.productId === product.id && line.lineId !== state.editingLineId)
      .reduce((sum, line) => sum + line.quantity, 0);
    return Math.max(0, stock - enCarrito);
  }

  // Refleja en el modal cuánto queda del producto DIRECTO (o el texto genérico).
  function updateModalAvailability() {
    if (!elements.quantityAvail) return;
    const product = state.activeProduct;
    elements.quantityAvail.textContent = esProductoDirecto(product)
      ? `${maxDisponibleProducto(product)} disp.`
      : "Unidades de este producto";
  }

  function renderCategories() {
    const categorias = [...new Set(state.products.map(item => item.category))]
      .sort((a, b) => categoriaPeso(a) - categoriaPeso(b));
    const categories = ["Todos", ...categorias];
    elements.categoryList.replaceChildren();
    categories.forEach(category => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `category-chip${state.category === category ? " is-active" : ""}`;
      button.textContent = category;
      button.addEventListener("click", () => {
        state.category = category;
        renderCategories();
        renderProducts();
      });
      elements.categoryList.append(button);
    });
  }

  // La vista principal ya no renderiza badges/puntos/letras de disponibilidad.
  // La única señal es la píldora discreta "Agotado" (DIRECTO sin stock), ver renderProducts.
  function renderProducts() {
    const query = state.query.trim().toLocaleLowerCase("es");
    const visible = state.products
      .filter(product => {
        const matchesCategory = state.category === "Todos" || product.category === state.category;
        const matchesQuery = `${product.name} ${product.description}`.toLocaleLowerCase("es").includes(query);
        return matchesCategory && matchesQuery;
      })
      // Orden estable por categoría: COMPUESTO -> DIRECTO -> ADICIONAL.
      .sort((a, b) => categoriaPeso(a.category) - categoriaPeso(b.category));

    elements.productGrid.replaceChildren();
    visible.forEach(product => {
      const categoria = String(product.category ?? "").toUpperCase();
      const esDirecto = categoria === "DIRECTO";
      const esAdicional = categoria === "ADICIONAL";
      // Tope de stock DIRECTO: sin unidades la tarjeta queda deshabilitada (no se puede sumar).
      const stockDirecto = Number.isFinite(product.stockDisponible) ? product.stockDisponible : 0;
      const agotado = esDirecto && stockDirecto <= 0;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "product-card";
      button.disabled = !product.available || agotado;

      // Fila superior: etiqueta de categoría (izq.) + píldora de stock (der.).
      // Píldora EXCLUSIVA de DIRECTO y ADICIONAL: COMPUESTO queda limpio.
      const top = document.createElement("div");
      top.className = "product-card-top";
      const category = document.createElement("span");
      category.className = "product-category";
      category.textContent = product.category;
      top.append(category);
      if (esDirecto) {
        const flag = document.createElement("span");
        flag.className = "product-flag";
        if (agotado) {
          flag.classList.add("is-empty");
          flag.textContent = "Agotado";
        } else {
          // Verde suave con stock holgado (> 2); ámbar cuando queda poco (1–2).
          flag.classList.add(stockDirecto > 2 ? "is-ok" : "is-low");
          flag.textContent = `${stockDirecto} disp.`;
        }
        top.append(flag);
      } else if (esAdicional && Number.isFinite(product.disponibilidadAproximada)) {
        // ADICIONAL: píldora informativa (best-effort). En `0 disp.` la tarjeta NO se
        // deshabilita ni se bloquea el `+`: los adicionales siempre son vendibles.
        const flag = document.createElement("span");
        flag.className = "product-flag";
        flag.classList.add(product.disponibilidadAproximada > 2 ? "is-ok" : "is-low");
        flag.textContent = `${product.disponibilidadAproximada} disp.`;
        top.append(flag);
      }

      const name = document.createElement("h3");
      name.className = "product-name";
      name.textContent = product.name;
      const bottom = document.createElement("div");
      bottom.className = "product-bottom";
      const price = document.createElement("span");
      price.className = "product-price";
      price.textContent = (product.available && !agotado) ? formatPrice(product.price) : "No disponible";
      const add = document.createElement("span");
      add.className = "product-add";
      add.setAttribute("aria-hidden", "true");
      add.textContent = "+";
      bottom.append(price, add);
      button.append(top, name, bottom);
      button.addEventListener("click", () => openProductDialog(product));
      elements.productGrid.append(button);
    });

    elements.menuEmpty.hidden = visible.length > 0;
    if (elements.menuCount) elements.menuCount.textContent = String(state.products.filter(item => item.available).length);
  }

  function renderFlavors(selectedId = null, product = null) {
    elements.flavorOptions.replaceChildren();
    const available = state.flavors.filter(item => item.available);
    if (!available.length) {
      const message = document.createElement("p");
      message.className = "field-hint";
      message.textContent = "No hay sabores disponibles registrados para hoy.";
      elements.flavorOptions.append(message);
      return;
    }
    available.forEach(flavor => {
      const label = document.createElement("label");
      label.className = "flavor-option";

      const input = document.createElement("input");
      input.type = "radio";
      input.name = "selected-flavor";
      input.value = flavor.id;
      input.checked = selectedId === flavor.id;
      input.className = "flavor-input";
      input.addEventListener("change", updateModalPrice);

      // Columna izquierda: círculo radio limpio (anillo verde + punto sólido al seleccionar).
      const radio = document.createElement("span");
      radio.className = "flavor-radio";
      radio.setAttribute("aria-hidden", "true");

      // Columna central: título (Title Case) + detalle del licor.
      const copy = document.createElement("span");
      copy.className = "flavor-copy";
      const name = document.createElement("strong");
      name.className = "flavor-name";
      name.textContent = flavor.name;
      const licor = document.createElement("small");
      licor.className = "flavor-licor";
      licor.textContent = flavor.licor || "Sin licor";
      copy.append(name, licor);

      // Columna derecha: píldora "N disp." tintada con el color del sabor.
      const cantidadRaw = product?.disponibilidadPorSabor?.[flavor.id];
      const cantidad = Number.isFinite(cantidadRaw) ? Math.max(0, Math.floor(cantidadRaw)) : null;

      label.append(input, radio, copy);
      if (cantidad !== null) {
        const avail = document.createElement("span");
        avail.className = "flavor-avail";
        avail.style.setProperty("--flavor-color", flavor.colorHex || DEFAULT_FLAVOR_COLOR);
        if (cantidad === 0) avail.classList.add("is-empty");
        const dot = document.createElement("i");
        dot.className = "flavor-avail-dot";
        dot.setAttribute("aria-hidden", "true");
        avail.append(dot, document.createTextNode(`${cantidad} disp.`));
        label.append(avail);
      }

      elements.flavorOptions.append(label);
    });
  }

  function renderAddons(selectedIds = []) {
    elements.addonOptions.replaceChildren();
    // Se excluye el producto activo para evitar que un ADICIONAL se ofrezca a sí mismo.
    state.addons
      .filter(item => item.available && item.id !== state.activeProduct?.id)
      .forEach(addon => {
      const label = document.createElement("label");
      label.className = "addon-option";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.name = "selected-addon";
      input.value = addon.id;
      input.checked = selectedIds.includes(addon.id);
      input.addEventListener("change", updateModalPrice);
      const copy = document.createElement("span");
      copy.className = "addon-copy";
      const name = document.createElement("strong");
      name.textContent = addon.name;
      copy.append(name);
      const price = document.createElement("span");
      price.className = "addon-price";
      price.textContent = `+ ${formatPrice(addon.price)}`;
      label.append(input, copy, price);
      elements.addonOptions.append(label);
    });
  }

  function openProductDialog(product, line = null) {
    state.activeProduct = product;
    state.editingLineId = line?.lineId ?? null;
    state.modalQuantity = line?.quantity ?? 1;
    // El stock del DIRECTO limita la cantidad inicial (cupo = stock - ya en carrito).
    if (esProductoDirecto(product)) {
      const maxLinea = Math.min(CONFIG.maxQuantityPerLine, maxDisponibleProducto(product));
      state.modalQuantity = Math.max(1, Math.min(state.modalQuantity, maxLinea));
    }

    elements.dialogName.textContent = product.name;
    elements.dialogDescription.textContent = product.description;
    elements.itemNote.value = line?.note ?? "";
    elements.quantityValue.textContent = String(state.modalQuantity);
    elements.flavorSection.hidden = !product.requiresFlavor;
    // La sección "Adicionales" del modal es EXCLUSIVA de COMPUESTO: nunca se muestra
    // en DIRECTO ni en ADICIONAL. Se oculta además si no quedan otras opciones.
    const otrosAdicionales = state.addons.filter(
      item => item.available && item.id !== product.id
    );
    elements.addonsSection.hidden = !esProductoCompuesto(product) || otrosAdicionales.length === 0;
    renderFlavors(line?.flavorId ?? null, product);
    renderAddons(line?.addonIds ?? []);
    // Etiqueta del botón del pie (el precio se concatena en updateModalPrice).
    elements.saveProduct.dataset.label = line ? "Guardar cambios" : "Agregar a comanda";
    updateModalPrice();
    if (typeof elements.dialog.showModal === "function") elements.dialog.showModal();
    else showToast("Tu navegador no permite abrir el configurador.", "error");
  }

  function updateModalPrice() {
    // Botón del pie: "Etiqueta · $precio" (se actualiza al marcar adicionales o cantidad).
    const label = elements.saveProduct.dataset.label || "Agregar a comanda";
    elements.saveProduct.textContent = `${label} · ${formatPrice(calculateModalPrice())}`;
    updateModalAvailability();
  }

  function saveProductToCart() {
    const product = state.activeProduct;
    if (!product) return;
    const flavorId = product.requiresFlavor ? getSelectedFlavorId() : null;
    if (product.requiresFlavor && !flavorId) {
      showToast("Selecciona un sabor disponible para continuar.", "error");
      return;
    }
    if (product.requiresFlavor && !state.flavors.some(item => item.id === flavorId && item.available)) {
      showToast("El sabor seleccionado ya no está disponible. Actualiza el menú.", "error");
      return;
    }

    const addonIds = getSelectedAddonIds();
    const line = {
      lineId: state.editingLineId || createId(),
      productId: product.id,
      productName: product.name,
      unitPrice: product.price,
      quantity: state.modalQuantity,
      flavorId,
      flavorName: state.flavors.find(item => item.id === flavorId)?.name ?? null,
      addonIds,
      addons: addonIds.map(id => state.addons.find(item => item.id === id)).filter(Boolean),
      note: elements.itemNote.value.trim()
    };

    const existingIndex = state.cart.findIndex(item => item.lineId === line.lineId);
    if (existingIndex >= 0) state.cart[existingIndex] = line;
    else state.cart.push(line);

    elements.dialog.close();
    renderCart();
    showToast(existingIndex >= 0 ? "Producto actualizado." : "Producto agregado a la comanda.");
  }

  function createId() {
    return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function lineTotal(line) {
    const addons = line.addons.reduce((sum, addon) => sum + addon.price, 0);
    return (line.unitPrice + addons) * line.quantity;
  }

  function cartSubtotal() {
    return state.cart.reduce((sum, line) => sum + lineTotal(line), 0);
  }

  // Valor del domicilio: manual, entre $0 y $10.000 (por defecto $2.000).
  function clampDeliveryFee(raw) {
    const value = Number(raw);
    if (!Number.isFinite(value)) return CONFIG.defaultDeliveryFee;
    return Math.min(CONFIG.maxDeliveryFee, Math.max(0, Math.round(value)));
  }

  function deliveryFee() {
    return elements.deliveryFee
      ? clampDeliveryFee(elements.deliveryFee.value)
      : CONFIG.defaultDeliveryFee;
  }

  function cartTotal() {
    return cartSubtotal() + (elements.deliveryToggle.checked ? deliveryFee() : 0);
  }

  function updateSummaryTotals() {
    const esDomicilio = elements.deliveryToggle.checked;
    const fee = esDomicilio ? deliveryFee() : 0;
    elements.summarySubtotal.textContent = formatPrice(cartSubtotal());
    elements.summaryDeliveryRow.hidden = !esDomicilio;
    elements.summaryDelivery.textContent = formatPrice(fee);
    // El servidor vuelve a validar el total; aquí solo se estima para el usuario.
    elements.summaryTotal.textContent = formatPrice(cartSubtotal() + fee);
    // El pago mixto reparte el total: si este cambia, se reajusta el resto.
    syncMixedAmounts();
  }

  // --------------------------------------------------------------------- //
  // Método de pago: EFECTIVO | NEQUI | BOLD | BRE-B (+ pago mixto)
  // Los valores son idénticos al CHECK de `pagos_pedido.metodo` en el esquema.
  // --------------------------------------------------------------------- //
  const PAYMENT_FALLBACK = ["EFECTIVO", "NEQUI"];
  const PAYMENT_LABELS = Object.freeze({
    EFECTIVO: "Efectivo",
    NEQUI: "Nequi",
    BOLD: "Bold",
    "BRE-B": "Bre-B"
  });
  const MIXED_METHOD = "MIXTO";

  function paymentLabel(metodo) {
    const key = String(metodo ?? "").toUpperCase();
    return PAYMENT_LABELS[key] ?? key;
  }

  function availablePaymentMethods() {
    const desdeServidor = Array.isArray(state.paymentMethods) ? state.paymentMethods : [];
    return desdeServidor.length ? desdeServidor : PAYMENT_FALLBACK;
  }

  function toMoney(raw) {
    const value = Number(raw);
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.round(value));
  }

  function buildPaymentOption(value, label, hint, checked, onSelect) {
    const option = document.createElement("label");
    option.className = "choice-option";
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "payment-method";
    input.value = value;
    input.checked = checked;
    input.addEventListener("change", onSelect);
    const copy = document.createElement("span");
    copy.className = "choice-copy";
    const strong = document.createElement("strong");
    strong.textContent = label;
    copy.append(strong);
    if (hint) {
      const small = document.createElement("small");
      small.textContent = hint;
      copy.append(small);
    }
    option.append(input, copy);
    return option;
  }

  function renderPaymentMethods() {
    const metodos = availablePaymentMethods();
    elements.paymentOptions.replaceChildren();

    metodos.forEach(metodo => {
      elements.paymentOptions.append(
        buildPaymentOption(metodo, paymentLabel(metodo), null, state.paymentMethod === metodo, () => {
          state.paymentMethod = metodo;
          updatePaymentMixedVisibility();
          updateSummaryTotals();
        })
      );
    });

    elements.paymentOptions.append(
      buildPaymentOption(
        MIXED_METHOD,
        "Pago mixto",
        "Divide el total entre dos métodos.",
        state.paymentMethod === MIXED_METHOD,
        () => {
          state.paymentMethod = MIXED_METHOD;
          updatePaymentMixedVisibility();
          updateSummaryTotals();
        }
      )
    );

    // Selectores del bloque mixto (mismos métodos que el CHECK del esquema).
    [elements.mixedMethodA, elements.mixedMethodB].forEach((select, index) => {
      select.replaceChildren();
      metodos.forEach(metodo => {
        const option = document.createElement("option");
        option.value = metodo;
        option.textContent = paymentLabel(metodo);
        select.append(option);
      });
      select.value = metodos[Math.min(index, metodos.length - 1)];
      select.addEventListener("change", () => enforceDistinctMixedMethods(select));
    });
    enforceDistinctMixedMethods(elements.mixedMethodB);

    updatePaymentMixedVisibility();
  }

  // Pago mixto blindado: nunca permitir el MISMO método en las dos filas.
  function enforceDistinctMixedMethods(source) {
    const a = elements.mixedMethodA;
    const b = elements.mixedMethodB;
    if (!a || !b || a.value !== b.value) return;
    const metodos = availablePaymentMethods();
    const otro = source === a ? b : a;
    const alterno = metodos.find(metodo => metodo !== source.value);
    if (alterno) otro.value = alterno;
  }

  function updatePaymentMixedVisibility() {
    const mixto = state.paymentMethod === MIXED_METHOD;
    elements.paymentMixed.hidden = !mixto;
    if (mixto) syncMixedAmounts();
  }

  // Reparte el total: el usuario fija el primer monto y el resto se completa.
  function syncMixedAmounts(source) {
    if (state.paymentMethod !== MIXED_METHOD) return;
    const total = cartTotal();
    const primero = source === "b"
      ? Math.min(total, Math.max(0, total - toMoney(elements.mixedAmountB.value)))
      : Math.min(toMoney(elements.mixedAmountA.value), total);
    elements.mixedAmountA.value = String(primero);
    elements.mixedAmountB.value = String(Math.max(0, total - primero));
  }

  function pagosActuales() {
    const total = cartTotal();
    if (state.paymentMethod !== MIXED_METHOD) {
      return [{ metodo: state.paymentMethod, monto: total }];
    }
    const partes = [];
    const a = toMoney(elements.mixedAmountA.value);
    const b = toMoney(elements.mixedAmountB.value);
    if (a > 0) partes.push({ metodo: elements.mixedMethodA.value, monto: a });
    if (b > 0) partes.push({ metodo: elements.mixedMethodB.value, monto: b });
    return partes;
  }

  function renderCart() {
    elements.cartLines.replaceChildren();
    state.cart.forEach(line => {
      const article = document.createElement("article");
      article.className = "cart-line";
      const main = document.createElement("div");
      main.className = "cart-line-main";
      const copy = document.createElement("div");
      const title = document.createElement("h3");
      title.textContent = `${line.quantity} × ${line.productName}`;
      const meta = document.createElement("p");
      meta.className = "cart-line-meta";
      const detailParts = [];
      if (line.flavorName) detailParts.push(`Sabor: ${line.flavorName}`);
      if (line.addons.length) detailParts.push(`Adicionales: ${line.addons.map(item => item.name).join(", ")}`);
      if (line.note) detailParts.push(`Nota: ${line.note}`);
      meta.textContent = detailParts.join("\n") || "Sin modificaciones";
      copy.append(title, meta);
      const price = document.createElement("strong");
      price.className = "cart-line-price";
      price.textContent = formatPrice(lineTotal(line));
      main.append(copy, price);

      const actions = document.createElement("div");
      actions.className = "cart-line-actions";
      const quantity = document.createElement("div");
      quantity.className = "quantity-control";
      const minus = document.createElement("button");
      minus.type = "button";
      minus.textContent = "−";
      minus.setAttribute("aria-label", `Disminuir ${line.productName}`);
      minus.addEventListener("click", () => changeLineQuantity(line.lineId, -1));
      const count = document.createElement("output");
      count.textContent = String(line.quantity);
      const plus = document.createElement("button");
      plus.type = "button";
      plus.textContent = "+";
      plus.setAttribute("aria-label", `Aumentar ${line.productName}`);
      plus.addEventListener("click", () => changeLineQuantity(line.lineId, 1));
      quantity.append(minus, count, plus);
      const actionButtons = document.createElement("div");
      actionButtons.style.display = "flex";
      actionButtons.style.gap = "14px";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "remove-button";
      edit.style.color = "var(--brand)";
      edit.textContent = "Editar";
      edit.addEventListener("click", () => {
        const product = state.products.find(item => item.id === line.productId);
        if (product) openProductDialog(product, line);
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove-button";
      remove.textContent = "Eliminar";
      remove.addEventListener("click", () => removeLine(line.lineId));
      actionButtons.append(edit, remove);
      actions.append(quantity, actionButtons);
      article.append(main, actions);
      elements.cartLines.append(article);
    });

    const hasItems = state.cart.length > 0;
    elements.cartEmpty.hidden = hasItems;
    elements.orderOptions.hidden = !hasItems;
    elements.orderSummary.hidden = !hasItems;
    const totalItems = state.cart.reduce((sum, line) => sum + line.quantity, 0);
    if (elements.cartCount) {
      elements.cartCount.textContent = String(totalItems);
      elements.cartCount.hidden = totalItems === 0;
    }
    updateSummaryTotals();
  }

  function changeLineQuantity(lineId, delta) {
    const line = state.cart.find(item => item.lineId === lineId);
    if (!line) return;
    const next = line.quantity + delta;
    if (next < 1) return;
    if (next > CONFIG.maxQuantityPerLine) {
      showToast(`El máximo por línea es ${CONFIG.maxQuantityPerLine}.`, "error");
      return;
    }
    line.quantity = next;
    renderCart();
  }

  function removeLine(lineId) {
    state.cart = state.cart.filter(item => item.lineId !== lineId);
    renderCart();
  }

  function switchView(view) {
    const target = ["cart", "tanks", "merma"].includes(view) ? view : "menu";
    const isCart = target === "cart";
    const isTanks = target === "tanks";
    const isMerma = target === "merma";
    state.currentView = target;
    if (elements.menuView) elements.menuView.hidden = target !== "menu";
    if (elements.cartView) elements.cartView.hidden = !isCart;
    if (elements.tanksView) elements.tanksView.hidden = !isTanks;
    if (elements.mermaView) elements.mermaView.hidden = !isMerma;
    // El bloque hero ("SERVICIO DE HOY / Tomar pedido") se oculta en Tanques/Merma.
    if (elements.welcomeRow) elements.welcomeRow.hidden = isTanks || isMerma;
    $$("[data-nav]").forEach(button => {
      const active = button.dataset.nav === target;
      button.classList.toggle("is-active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    if (isCart) renderCart();
    if (isTanks) refreshTanks();
    if (isMerma) refreshMerma();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function validateOrder() {
    if (!state.cart.length) return "Agrega al menos un producto.";
    if (state.cart.some(line => line.quantity < 1 || line.quantity > CONFIG.maxQuantityPerLine)) {
      return "Hay una cantidad inválida en la comanda.";
    }
    if (elements.deliveryToggle.checked) {
      if (!elements.deliveryAddress.value.trim()) return "Escribe la dirección de entrega.";
      const fee = Number(elements.deliveryFee.value);
      if (!Number.isFinite(fee) || fee < 0 || fee > CONFIG.maxDeliveryFee) {
        return `El valor del domicilio debe estar entre $0 y ${formatPrice(CONFIG.maxDeliveryFee)}.`;
      }
    }
    for (const line of state.cart) {
      const product = state.products.find(item => item.id === line.productId);
      if (!product || !product.available) return `El producto ${line.productName} ya no está disponible. Actualiza el menú.`;
      // COMPUESTO: debe llevar un sabor activo seleccionado.
      const requiereSabor = esProductoCompuesto(product) || product.requiresFlavor;
      if (requiereSabor && (!line.flavorId || !state.flavors.some(item => item.id === line.flavorId && item.available))) {
        return `Selecciona un sabor vigente para ${line.productName}.`;
      }
      if (line.addonIds.some(id => !state.addons.some(item => item.id === id && item.available))) {
        return `Un adicional de ${line.productName} ya no está disponible.`;
      }
    }
    // DIRECTO: el acumulado por producto no puede superar el stock disponible.
    const consumoDirecto = new Map();
    for (const line of state.cart) {
      const product = state.products.find(item => item.id === line.productId);
      if (esProductoDirecto(product)) {
        consumoDirecto.set(product.id, (consumoDirecto.get(product.id) || 0) + line.quantity);
      }
    }
    for (const [productId, total] of consumoDirecto) {
      const product = state.products.find(item => item.id === productId);
      const stock = Number.isFinite(product?.stockDisponible) ? product.stockDisponible : 0;
      if (total > stock) {
        return `Stock insuficiente de ${product.name}: hay ${stock} disp. y la comanda pide ${total}.`;
      }
    }
    // Pago: método simple o mixto válido y sin métodos repetidos.
    if (state.paymentMethod === MIXED_METHOD && elements.mixedMethodA.value === elements.mixedMethodB.value) {
      return "El pago mixto no puede usar el mismo método dos veces.";
    }
    const pagos = pagosActuales();
    if (!pagos.length) return "Selecciona un método de pago.";
    const totalPagado = pagos.reduce((sum, pago) => sum + pago.monto, 0);
    if (totalPagado !== cartTotal()) {
      return "Los montos del pago mixto deben sumar el total de la comanda.";
    }
    return null;
  }

  // Adaptador del contrato de comanda. Coincide EXACTAMENTE con el esquema
  // Pydantic `CrearPedidoRequest` de la Fase 2. El servidor recalcula precios,
  // valida el pago y deriva usuario_id/sede_id/canal; nunca confía en el
  // navegador. El `pago` se declara en efectivo por el total estimado.
  function buildOrderPayload() {
    const esDomicilio = elements.deliveryToggle.checked;
    return {
      detalles: state.cart.map(line => ({
        producto_id: Number(line.productId),
        cantidad: line.quantity,
        carga_tanque_dia_id: line.flavorId != null ? Number(line.flavorId) : null,
        notas: line.note || null,
        personalizaciones: line.addonIds.map(id => ({ personalizacion_id: Number(id) }))
      })),
      // Método(s) de pago confirmados por el total final (incluye domicilio).
      pagos: pagosActuales(),
      es_domicilio: esDomicilio,
      direccion_entrega: esDomicilio ? elements.deliveryAddress.value.trim() : null,
      valor_domicilio: esDomicilio ? deliveryFee() : 0,
      observaciones: elements.orderNote.value.trim() || null
    };
  }

  // Limpia el carrito y el formulario tras una comanda exitosa (vuelve a Efectivo).
  function limpiarFormularioComanda() {
    state.cart = [];
    elements.deliveryToggle.checked = false;
    elements.deliveryAddress.value = "";
    elements.deliveryFee.value = String(CONFIG.defaultDeliveryFee);
    elements.orderNote.value = "";
    elements.deliveryFields.hidden = true;
    state.paymentMethod = "EFECTIVO";
  }

  async function submitOrder() {
    if (state.submitting) return;
    if (!state.cajaAbierta) {
      showToast("🔒 La caja está cerrada. Pide al administrador que ejecute /abrir_caja.", "error");
      return;
    }
    const validationError = validateOrder();
    if (validationError) {
      showToast(validationError, "error");
      return;
    }

    state.submitting = true;
    elements.submitOrder.disabled = true;
    elements.submitOrder.querySelector("span").textContent = "Enviando…";

    let sincronizarCatalogo = false;
    try {
      const payload = buildOrderPayload();
      const result = await api.createOrder(payload, createId());
      const orderNumber = result?.numero_pedido ?? result?.id ?? result?.pedido_id;
      limpiarFormularioComanda();
      renderPaymentMethods();
      renderCart();
      switchView("menu");
      showToast(orderNumber ? `Comanda #${orderNumber} registrada correctamente.` : "Comanda registrada correctamente.");
      sincronizarCatalogo = true;
    } catch (error) {
      const cajaCerrada =
        error instanceof ApiError && error.status === 409 && error.body?.code === "CAJA_CERRADA";
      if (cajaCerrada) {
        state.cajaAbierta = false;
        showToast("🔒 La caja está cerrada. Pide al administrador que ejecute /abrir_caja.", "error");
      } else {
        showToast(error.message || "No fue posible registrar la comanda.", "error");
      }
      // 409 (p. ej. DIRECTO sin stock o caja cerrada): refresca el menú y el estado.
      if (error instanceof ApiError && error.status === 409) sincronizarCatalogo = true;
    } finally {
      state.submitting = false;
      elements.submitOrder.disabled = false;
      elements.submitOrder.querySelector("span").textContent = "Enviar comanda";
    }

    // Sincronización automática: tras un 201 (o un 409 de concurrencia) se relanza el
    // bootstrap para actualizar stock DIRECTO y unidades por sabor y re-renderizar la
    // vista, sin cerrar la Mini App ni bloquear al usuario.
    if (sincronizarCatalogo) await refrescarCatalogo({ forzar: true });
  }

  // Fase 3.4 — Banner de estado de caja (caja cerrada / jornada prolongada).
  // Bloquea visualmente la toma de pedidos y recuerda cerrar cajas olvidadas (> 8 h).
  function renderEstadoCaja(data) {
    const abierta = data?.caja_abierta !== false;
    const prolongada = Boolean(data?.jornada_prolongada);
    state.cajaAbierta = abierta;
    state.jornadaProlongada = prolongada;

    let banner = document.getElementById("caja-banner");
    if (abierta && !prolongada) {
      if (banner) banner.remove();
      return;
    }
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "caja-banner";
      banner.setAttribute("role", "alert");
      document.body.prepend(banner);
    }
    banner.replaceChildren();
    const title = document.createElement("strong");
    const copy = document.createElement("span");
    if (!abierta) {
      banner.className = "caja-banner caja-cerrada";
      title.textContent = "🔒 Caja cerrada";
      copy.textContent = "No se pueden tomar pedidos. Pide al administrador que ejecute /abrir_caja.";
    } else {
      const horas = Number(data?.jornada_horas_abierta ?? 0);
      banner.className = "caja-banner caja-prolongada";
      title.textContent = "⏰ Jornada prolongada";
      copy.textContent = `La caja lleva ~${horas.toFixed(0)} h abierta. Recuerda cerrarla con /cerrar_caja.`;
    }
    banner.append(title, copy);
  }

  // Aplica un bootstrap ya recibido a la vista (sin red). Reutilizable por la carga
  // inicial, el botón de refresco y la recarga silenciosa.
  function applyBootstrap(data) {
    const normalized = normalizeBootstrap(data);
    state.products = normalized.products;
    state.flavors = normalized.flavors;
    state.addons = normalized.addons;
    state.paymentMethods = Array.isArray(data.metodos_pago_activos)
      ? data.metodos_pago_activos
      : (Array.isArray(data.metodos_pago) ? data.metodos_pago : []);
    state.branch = data.sede ?? data.branch ?? null;

    const userName = data.usuario?.nombre ?? data.user?.name ?? state.user?.nombre ?? state.user?.name ?? "Mesero";
    elements.staffName.textContent = userName;
    elements.staffChip.hidden = false;
    elements.branchLabel.textContent = state.branch?.nombre ?? state.branch?.name ?? "Sede autorizada";
    elements.menuUpdated.textContent = data.fecha_servicio
      ? `Disponibilidad del ${data.fecha_servicio}`
      : "Disponibilidad actual";
    // Aviso claro en Menú cuando NO hay sabores/tanques activos cargados.
    const haySaboresActivos = state.flavors.some((item) => item.available);
    if (elements.menuFlavorsEmpty) elements.menuFlavorsEmpty.hidden = haySaboresActivos;
    renderCategories();
    renderProducts();
    renderCart();
    elements.authState.hidden = true;
    elements.appContent.hidden = false;
    setServiceStatus("Menú actualizado");
    setupBottomNav();
    renderEstadoCaja(data);
  }

  async function loadMenu() {
    elements.refreshButton.disabled = true;
    setServiceStatus("Actualizando");
    try {
      const data = await api.loadBootstrap();
      applyBootstrap(data);
      lastBootstrapAt = Date.now();
    } finally {
      elements.refreshButton.disabled = false;
    }
  }

  // Recarga silenciosa del catálogo (sin toasts ni bloqueo). `forzar` ignora el
  // cooldown, p. ej. justo después de enviar una comanda o recibir un 409.
  async function refrescarCatalogo({ forzar = false } = {}) {
    if (!forzar && Date.now() - lastBootstrapAt < CONFIG.bootstrapCooldownMs) return;
    try {
      await loadMenu();
    } catch (error) {
      // Best-effort: si falla, la vista conserva el último catálogo conocido.
    }
  }

  // --------------------------------------------------------------------- //
  // Fase 3.3 — Vista Tanques (exclusiva de ADMIN/SUPER_ADMIN).
  // --------------------------------------------------------------------- //
  const ROLES_TANQUES = Object.freeze(["ADMIN", "SUPER_ADMIN"]);

  function puedeGestionarTanques() {
    const rol = String(state.user?.rol ?? "").toUpperCase();
    return ROLES_TANQUES.includes(rol);
  }

  // Muestra las pestañas Tanques y Merma solo para admins; si deja de serlo, vuelve a Menú.
  function setupBottomNav() {
    const visible = puedeGestionarTanques();
    if (elements.navTanksTab) elements.navTanksTab.hidden = !visible;
    if (elements.navMermaTab) elements.navMermaTab.hidden = !visible;
    if (!visible && (state.currentView === "tanks" || state.currentView === "merma")) {
      switchView("menu");
    }
  }

  function tankSemaphore(tank) {
    const estado = String(tank?.estado ?? "").toUpperCase();
    const ml = Number(tank?.ml_esperados);
    const pct = Number(tank?.porcentaje);
    if (estado !== "ACTIVO" || !Number.isFinite(ml) || ml <= 0) return "empty";
    return Number.isFinite(pct) && pct > 30 ? "ok" : "low";
  }

  async function refreshTanks() {
    if (elements.tanksUpdated) elements.tanksUpdated.textContent = "Actualizando…";
    try {
      const [tanks, mezclas] = await Promise.all([api.loadTanks(), api.loadMezclas()]);
      state.tanks = Array.isArray(tanks) ? tanks : [];
      state.mezclas = Array.isArray(mezclas) ? mezclas : [];
      renderTanks();
      if (elements.tanksUpdated) elements.tanksUpdated.textContent = "En vivo";
    } catch (error) {
      showToast(error.message || "No se pudieron cargar los tanques.", "error");
    }
  }

  function renderTanks() {
    if (!elements.tankList) return;
    elements.tankList.replaceChildren();
    state.tanks.forEach((tank) => {
      const tone = tankSemaphore(tank);
      const pct = Number.isFinite(Number(tank.porcentaje))
        ? Math.round(Number(tank.porcentaje))
        : 0;
      const card = document.createElement("button");
      card.type = "button";
      card.className = "tank-card";
      // Color REAL del sabor (hex de la mezcla) para la píldora y la barra.
      card.style.setProperty("--flavor-color", normalizeColor(tank.color_hex));

      // Fila superior: nombre limpio (flavorDisplayName) + píldora con el color real.
      const top = document.createElement("div");
      top.className = "tank-card-top";
      const name = document.createElement("strong");
      name.className = "tank-name";
      name.textContent = `${flavorDisplayName(tank)} · T${tank.numero_tanque}`;
      const pill = document.createElement("span");
      pill.className = "tank-pill";
      const pillDot = document.createElement("i");
      pillDot.className = "tank-pill-dot";
      pillDot.setAttribute("aria-hidden", "true");
      pill.append(pillDot, document.createTextNode(`${pct}%`));
      top.append(name, pill);

      // Subtítulo limpio: licor(es) + máquina, con alerta discreta si aplica.
      const metaRow = document.createElement("div");
      metaRow.className = "tank-meta-row";
      const sub = document.createElement("small");
      sub.className = "tank-sub";
      sub.textContent = `${flavorLicorLabel(tank)} · Máquina ${tank.maquina_id} · ${fmtVolumen(tank.ml_esperados)}`;
      metaRow.append(sub);
      if (tone === "empty" || tone === "low") {
        const alert = document.createElement("span");
        alert.className = `tank-alert is-${tone}`;
        alert.textContent = tone === "empty" ? "Agotado" : "Nivel bajo";
        metaRow.append(alert);
      }

      // Barra de nivel delgada tintada con el color del sabor.
      const bar = document.createElement("span");
      bar.className = "tank-level";
      const fill = document.createElement("span");
      fill.className = "tank-level-fill";
      fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
      bar.append(fill);

      card.append(top, metaRow, bar);
      card.addEventListener("click", () => openTankSheet(tank));
      elements.tankList.append(card);
    });
    elements.tanksEmpty.hidden = state.tanks.length > 0;
    elements.tankList.hidden = state.tanks.length === 0;
  }

  let tankAction = "recarga";

  function openTankSheet(tank) {
    state.activeTank = tank;
    tankAction = "recarga";
    if (elements.tankDialogTitle) {
      elements.tankDialogTitle.replaceChildren();
      const dot = document.createElement("span");
      dot.className = "tank-title-dot";
      dot.style.setProperty("--flavor-color", normalizeColor(tank.color_hex));
      dot.setAttribute("aria-hidden", "true");
      elements.tankDialogTitle.append(
        dot,
        document.createTextNode(`${flavorDisplayName(tank)} · T${tank.numero_tanque}`)
      );
    }
    if (elements.tankDialogSubtitle) {
      elements.tankDialogSubtitle.textContent = `${flavorLicorLabel(tank)} · Máquina ${tank.maquina_id} · ${fmtVolumen(tank.ml_esperados)}`;
    }
    renderTankDialog();
    if (typeof elements.tankDialog.showModal === "function") elements.tankDialog.showModal();
  }

  function renderTankDialog() {
    const body = elements.tankDialogBody;
    if (!body) return;
    body.replaceChildren();

    const tabs = document.createElement("div");
    tabs.className = "tank-action-tabs";
    [["recarga", "Recargar"], ["sabor", "Cambiar sabor"], ["cierre", "Cerrar"]].forEach(([key, label]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `tank-action-tab${tankAction === key ? " is-active" : ""}`;
      button.textContent = label;
      button.addEventListener("click", () => {
        tankAction = key;
        renderTankDialog();
      });
      tabs.append(button);
    });
    body.append(tabs);

    const panel = document.createElement("div");
    panel.className = "tank-action-body";
    if (tankAction === "recarga") renderRecargaStep(panel);
    else if (tankAction === "sabor") renderCambioSaborStep(panel);
    else renderCierreStep(panel);
    body.append(panel);
  }

  function renderRecargaStep(panel) {
    const hint = document.createElement("p");
    hint.className = "field-hint";
    hint.textContent = "Recarga mínima 10 ml. Se descuenta de la bolsa en bodega.";
    panel.append(hint);

    const chips = document.createElement("div");
    chips.className = "recarga-chips";
    [500, 1000, 2000, 3000].forEach((ml) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "fee-chip";
      chip.textContent = `${ml} ml`;
      chip.addEventListener("click", () => submitRecarga(ml));
      chips.append(chip);
    });
    panel.append(chips);

    const field = document.createElement("div");
    field.className = "money-field";
    const input = document.createElement("input");
    input.type = "number";
    input.min = "10";
    input.step = "1";
    input.placeholder = "Otro valor (ml)";
    const unit = document.createElement("span");
    unit.className = "money-prefix";
    unit.textContent = "ml";
    field.append(input, unit);
    panel.append(field);

    const confirm = document.createElement("button");
    confirm.type = "button";
    confirm.className = "button button-primary button-block";
    confirm.textContent = "Recargar";
    confirm.addEventListener("click", () => {
      const value = Math.round(Number(input.value));
      if (!Number.isFinite(value) || value < 10) {
        showToast("La recarga mínima es de 10 ml.", "error");
        return;
      }
      submitRecarga(value);
    });
    panel.append(confirm);
  }

  function renderCambioSaborStep(panel) {
    const actual = state.activeTank;
    let confirmando = false;
    let payload = null;

    const draw = () => {
      panel.replaceChildren();
      if (!confirmando) {
        const hint = document.createElement("p");
        hint.className = "field-hint";
        hint.textContent = "Rellenas o combinas por encima sin vaciar la máquina. Ingresa los ml agregados con taza medidora.";
        panel.append(hint);

        const opciones = state.mezclas.filter(
          (m) => !m.archivada && String(m.id) !== String(actual.mezcla_id)
        );
        if (!opciones.length) {
          const empty = document.createElement("p");
          empty.className = "field-hint";
          empty.textContent = "No hay otras bolsas de mezcla disponibles.";
          panel.append(empty);
          return;
        }

        // Búsqueda rápida de sabor (input compacto arriba de la lista).
        const search = document.createElement("input");
        search.type = "search";
        search.className = "flavor-search";
        search.placeholder = "Buscar sabor…";
        search.autocomplete = "off";
        panel.append(search);

        // Lista scrolleable de tarjetas táctiles (estilo .flavor-option de Fase 3.1).
        const list = document.createElement("div");
        list.className = "flavor-picker";
        panel.append(list);

        // Mililitros AGREGADOS con taza medidora (se autocompletan al elegir la bolsa).
        const label = document.createElement("label");
        label.className = "field-label-inline";
        label.textContent = "Mililitros agregados (taza medidora)";
        panel.append(label);
        const mlField = document.createElement("div");
        mlField.className = "money-field";
        const mlInput = document.createElement("input");
        mlInput.type = "number";
        mlInput.min = "1";
        mlInput.step = "1";
        mlInput.placeholder = "ml";
        const mlUnit = document.createElement("span");
        mlUnit.className = "money-prefix";
        mlUnit.textContent = "ml";
        mlField.append(mlInput, mlUnit);
        panel.append(mlField);

        // Modo boleo (por defecto): rellenar/combinar encima conservando el remanente.
        const modoLabel = document.createElement("label");
        modoLabel.className = "choice-option";
        const modoInput = document.createElement("input");
        modoInput.type = "checkbox";
        modoInput.checked = true;
        const modoCopy = document.createElement("span");
        modoCopy.className = "choice-copy";
        const modoStrong = document.createElement("strong");
        modoStrong.textContent = "Rellenar y combinar encima";
        const modoSmall = document.createElement("small");
        modoSmall.textContent = "Conserva el remanente del sabor anterior en el tanque.";
        modoCopy.append(modoStrong, modoSmall);
        modoLabel.append(modoInput, modoCopy);
        panel.append(modoLabel);

        // Vista previa del total resultante (remanente + agregados) antes de confirmar.
        const remanente = Math.max(0, Math.round(Number(actual.ml_esperados) || 0));
        const preview = document.createElement("p");
        preview.className = "confirm-summary";
        const actualizarPreview = () => {
          const agregado = Math.max(0, Math.round(Number(mlInput.value) || 0));
          const total = modoInput.checked ? remanente + agregado : agregado;
          preview.textContent = modoInput.checked
            ? `Remanente ${fmtVolumen(remanente)} + ${fmtVolumen(agregado)} = ${fmtVolumen(total)} en el tanque.`
            : `El tanque arranca desde cero con ${fmtVolumen(agregado)}.`;
        };
        mlInput.addEventListener("input", actualizarPreview);
        modoInput.addEventListener("change", actualizarPreview);
        actualizarPreview();
        panel.append(preview);

        let seleccionId = null;

        const renderLista = () => {
          const q = search.value.trim().toLocaleLowerCase("es");
          // Orden inteligente: primero con stock (alfabético), al final las de 0 ml.
          const ordenadas = [...opciones].sort((a, b) => {
            const aSin = Number(a.stock_ml) > 0 ? 0 : 1;
            const bSin = Number(b.stock_ml) > 0 ? 0 : 1;
            if (aSin !== bSin) return aSin - bSin;
            return flavorDisplayName(a).localeCompare(flavorDisplayName(b), "es");
          });
          list.replaceChildren();
          ordenadas
            .filter((m) => {
              if (!q) return true;
              return `${flavorDisplayName(m)} ${flavorLicorLabel(m)}`
                .toLocaleLowerCase("es")
                .includes(q);
            })
            .forEach((m) => {
              const stock = Number(m.stock_ml) || 0;
              const card = document.createElement("button");
              card.type = "button";
              card.className = "flavor-option flavor-picker-card";
              card.disabled = stock <= 0; // 0 ml: atenuada y no seleccionable.
              if (String(seleccionId) === String(m.id)) card.classList.add("is-selected");

              // Izquierda: radio visual limpio.
              const radio = document.createElement("span");
              radio.className = "flavor-radio";
              radio.setAttribute("aria-hidden", "true");

              // Centro: nombre limpio + licor y capacidad de bolsa.
              const copy = document.createElement("span");
              copy.className = "flavor-copy";
              const name = document.createElement("strong");
              name.className = "flavor-name";
              name.textContent = flavorDisplayName(m);
              const sub = document.createElement("small");
              sub.className = "flavor-licor";
              sub.textContent = `${flavorLicorLabel(m)} · ${formatCapacityL(m.capacidad_bolsa_ml)}`;
              copy.append(name, sub);

              // Derecha: píldora con el color del sabor + stock en bodega.
              const avail = document.createElement("span");
              avail.className = "flavor-avail";
              if (stock <= 0) {
                avail.classList.add("is-nostock");
                avail.textContent = "Sin stock";
              } else {
                avail.style.setProperty("--flavor-color", normalizeColor(m.color_hex));
                const dot = document.createElement("i");
                dot.className = "flavor-avail-dot";
                dot.setAttribute("aria-hidden", "true");
                avail.append(dot, document.createTextNode(fmtVolumen(stock)));
              }

              card.append(radio, copy, avail);
              card.addEventListener("click", () => {
                if (stock <= 0) return;
                seleccionId = m.id;
                // Autocompleta con la capacidad estándar (o el stock si es parcial).
                const cap = Number(m.capacidad_bolsa_ml) || stock;
                mlInput.value = String(Math.max(1, Math.round(Math.min(cap, stock))));
                // La vista previa se actualiza YA (no se queda en "+ 0 ml").
                actualizarPreview();
                renderLista();
              });
              list.append(card);
            });
        };
        search.addEventListener("input", renderLista);
        renderLista();

        const review = document.createElement("button");
        review.type = "button";
        review.className = "button button-primary button-block";
        review.textContent = "Revisar cambio";
        review.addEventListener("click", () => {
          if (seleccionId == null) {
            showToast("Selecciona el nuevo sabor.", "error");
            return;
          }
          const ml = Math.round(Number(mlInput.value));
          if (!Number.isFinite(ml) || ml <= 0) {
            showToast("Indica mililitros agregados válidos.", "error");
            return;
          }
          const elegida = state.mezclas.find((m) => String(m.id) === String(seleccionId));
          payload = {
            mezcla_id: Number(seleccionId),
            ml_iniciales: ml,
            conservar_remanente: modoInput.checked,
            nombre: flavorDisplayName(elegida ?? { nombre: "nuevo sabor" })
          };
          confirmando = true;
          draw();
        });
        panel.append(review);
        return;
      }

      const resumen = document.createElement("p");
      resumen.className = "confirm-summary";
      const remanenteConfirm = Math.max(0, Math.round(Number(actual.ml_esperados) || 0));
      const totalFinal = payload.conservar_remanente
        ? remanenteConfirm + payload.ml_iniciales
        : payload.ml_iniciales;
      resumen.textContent = payload.conservar_remanente
        ? `Cambiar T${actual.numero_tanque} a "${payload.nombre}": agregas ${fmtVolumen(payload.ml_iniciales)} sobre el remanente · total ${fmtVolumen(totalFinal)}.`
        : `Cambiar T${actual.numero_tanque} a "${payload.nombre}": el tanque arranca desde cero con ${fmtVolumen(payload.ml_iniciales)}.`;
      panel.append(resumen);

      const ok = document.createElement("button");
      ok.type = "button";
      ok.className = "button button-primary button-block";
      ok.textContent = "✅ Confirmar";
      ok.addEventListener("click", () => submitCambioSabor(payload));
      panel.append(ok);

      const no = document.createElement("button");
      no.type = "button";
      no.className = "button button-secondary button-block";
      no.textContent = "Cancelar";
      no.addEventListener("click", () => {
        confirmando = false;
        draw();
      });
      panel.append(no);
    };
    draw();
  }

  function renderCierreStep(panel) {
    const actual = state.activeTank;
    let confirmando = false;
    let mlCierre = Math.round(Number(actual.ml_esperados));

    const draw = () => {
      panel.replaceChildren();
      if (!confirmando) {
        const hint = document.createElement("p");
        hint.className = "field-hint";
        hint.textContent = "Lectura del balde medidor para auditar el cierre.";
        panel.append(hint);
        const field = document.createElement("div");
        field.className = "money-field";
        const input = document.createElement("input");
        input.type = "number";
        input.min = "0";
        input.value = String(mlCierre);
        const unit = document.createElement("span");
        unit.className = "money-prefix";
        unit.textContent = "ml";
        field.append(input, unit);
        panel.append(field);

        const review = document.createElement("button");
        review.type = "button";
        review.className = "button button-primary button-block";
        review.textContent = "Revisar cierre";
        review.addEventListener("click", () => {
          const value = Math.round(Number(input.value));
          if (!Number.isFinite(value) || value < 0) {
            showToast("Indica mililitros del balde válidos.", "error");
            return;
          }
          mlCierre = value;
          confirmando = true;
          draw();
        });
        panel.append(review);
        return;
      }

      const resumen = document.createElement("p");
      resumen.className = "confirm-summary";
      resumen.textContent = `Cerrar T${actual.numero_tanque} con ${mlCierre} ml en el balde. El resultado se audita (merma si aplica).`;
      panel.append(resumen);

      const ok = document.createElement("button");
      ok.type = "button";
      ok.className = "button button-primary button-block";
      ok.textContent = "✅ Confirmar";
      ok.addEventListener("click", () => submitCierre(mlCierre));
      panel.append(ok);

      const no = document.createElement("button");
      no.type = "button";
      no.className = "button button-secondary button-block";
      no.textContent = "Cancelar";
      no.addEventListener("click", () => {
        confirmando = false;
        draw();
      });
      panel.append(no);
    };
    draw();
  }

  async function afterTankAction() {
    // Refresca la vista Tanques y el catálogo: la pestaña Comandas queda sincronizada.
    await Promise.all([refreshTanks(), refrescarCatalogo({ forzar: true })]);
  }

  async function submitRecarga(ml) {
    const tank = state.activeTank;
    if (!tank) return;
    try {
      await api.recargarTanque(tank.id, { ml_agregados: String(ml) });
      elements.tankDialog.close();
      showToast(`Recarga de ${ml} ml registrada.`);
      await afterTankAction();
    } catch (error) {
      showToast(error.message || "No se pudo recargar el tanque.", "error");
    }
  }

  async function submitCambioSabor(payload) {
    const tank = state.activeTank;
    if (!tank) return;
    try {
      await api.cambiarSaborTanque(tank.id, {
        mezcla_id: payload.mezcla_id,
        ml_iniciales: String(payload.ml_iniciales),
        conservar_remanente: payload.conservar_remanente !== false
      });
      elements.tankDialog.close();
      showToast("Sabor cambiado en vivo.");
      await afterTankAction();
    } catch (error) {
      showToast(error.message || "No se pudo cambiar el sabor.", "error");
    }
  }

  async function submitCierre(ml) {
    const tank = state.activeTank;
    if (!tank) return;
    try {
      await api.cerrarTanque(tank.id, { ml_cierre_balde: String(ml) });
      elements.tankDialog.close();
      showToast("Tanque cerrado y auditado.");
      await afterTankAction();
    } catch (error) {
      showToast(error.message || "No se pudo cerrar el tanque.", "error");
    }
  }

  // --------------------------------------------------------------------- //
  // Fase 3.4 (cont.) — Vista Merma (solo ADMIN/SUPER_ADMIN).
  // --------------------------------------------------------------------- //
  const MERMA_TABS = Object.freeze([
    { key: "granizado", label: "Granizado" },
    { key: "empaque", label: "Vasos y empaques" },
    { key: "materia", label: "Dulces y toppings" }
  ]);
  const MERMA_MOTIVOS = Object.freeze({
    granizado: ["Pruebas", "Derrame", "Espuma / Calidad", "Otro"],
    empaque: ["Dañado / Roto", "Pruebas", "Regalo", "Otro"],
    materia: ["Pruebas", "Derrame", "Calidad", "Otro"]
  });
  // Etiqueta legible por subcategoría operativa (migración 013). Reemplaza textos
  // repetitivos como "Empaque" / "Topping / materia prima" en las tarjetas.
  const SUBCATEGORIA_LABELS = Object.freeze({
    VASOS: "Vasos",
    PITILLOS: "Pitillos",
    ENVASES_SHOTS: "Jeringas y envases PET",
    DOMOS: "Domos",
    CAVAS: "Cavas",
    DULCES_GRANIZADO: "Dulces",
    LICORES_ADICIONALES: "Licor / Adicional",
    ESCARCHADOS_SALSAS: "Escarchados y salsas"
  });
  const MERMA_MOTIVO_OTRO = "Otro";

  // Etiqueta de subcategoría (o respaldo por tipo si el insumo no la trae).
  function subcategoriaLabel(item) {
    const clave = String(item?.subcategoria ?? "").trim().toUpperCase();
    if (clave && SUBCATEGORIA_LABELS[clave]) return SUBCATEGORIA_LABELS[clave];
    if (clave) return toTitleCase(clave.replace(/_/g, " ").toLowerCase());
    return String(item?.tipo_insumo ?? "").toUpperCase() === "EMPAQUE"
      ? "Empaque"
      : "Materia prima";
  }

  // Semáforo de la píldora de stock frente a `stock_minimo` (siempre `stock_actual > 0`):
  // verde holgado (> 1.25×), ámbar rozando el mínimo (±25 %) y rojo crítico (< 0.75×).
  function stockTone(stockActual, stockMinimo) {
    const stock = Number(stockActual) || 0;
    const minimo = Number(stockMinimo) || 0;
    if (minimo <= 0 || stock > minimo * 1.25) return "ok";
    if (stock >= minimo * 0.75) return "low";
    return "critical";
  }

  function mermaTipoInsumo() {
    if (state.mermaTab === "empaque") return "EMPAQUE";
    if (state.mermaTab === "materia") return "MATERIA_PRIMA";
    return null;
  }

  async function refreshMerma() {
    if (elements.mermaUpdated) elements.mermaUpdated.textContent = "Actualizando…";
    try {
      const [tanks, insumos] = await Promise.all([api.loadTanks(), api.loadInsumosMerma()]);
      state.tanks = Array.isArray(tanks) ? tanks : [];
      state.mermaInsumos = Array.isArray(insumos) ? insumos : [];
      renderMermaPills();
      renderMermaList();
      if (elements.mermaUpdated) elements.mermaUpdated.textContent = "En vivo";
    } catch (error) {
      showToast(error.message || "No se pudo cargar la vista de merma.", "error");
    }
  }

  function renderMermaPills() {
    if (!elements.mermaPills) return;
    elements.mermaPills.replaceChildren();
    MERMA_TABS.forEach(tab => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `category-chip${state.mermaTab === tab.key ? " is-active" : ""}`;
      button.textContent = tab.label;
      button.addEventListener("click", () => {
        state.mermaTab = tab.key;
        state.mermaQuery = "";
        renderMermaPills();
        renderMermaList();
      });
      elements.mermaPills.append(button);
    });
  }

  function renderMermaList() {
    if (!elements.mermaList) return;
    elements.mermaList.replaceChildren();
    if (state.mermaTab === "granizado") {
      renderMermaTanques();
      return;
    }
    if (state.mermaTab === "materia") {
      const search = document.createElement("input");
      search.type = "search";
      search.className = "merma-search";
      search.placeholder = "Buscar topping…";
      search.value = state.mermaQuery;
      search.addEventListener("input", () => {
        state.mermaQuery = search.value;
        renderMermaCards();
      });
      elements.mermaList.append(search);
    }
    const cards = document.createElement("div");
    cards.className = "merma-list";
    cards.id = "merma-cards";
    elements.mermaList.append(cards);
    renderMermaCards();
  }

  function renderMermaTanques() {
    state.tanks.forEach(tank => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "merma-card";
      card.style.setProperty("--flavor-color", normalizeColor(tank.color_hex));
      const top = document.createElement("div");
      top.className = "merma-card-top";
      const name = document.createElement("strong");
      name.className = "merma-name";
      name.textContent = `${flavorDisplayName(tank)} · T${tank.numero_tanque}`;
      const qty = document.createElement("span");
      qty.className = `merma-qty${Number(tank.ml_esperados) > 0 ? "" : " is-nostock"}`;
      qty.textContent = fmtVolumen(tank.ml_esperados);
      top.append(name, qty);
      const sub = document.createElement("small");
      sub.className = "merma-sub";
      sub.textContent = `${flavorLicorLabel(tank)} · Máquina ${tank.maquina_id}`;
      card.append(top, sub);
      card.addEventListener("click", () => openMermaSheet("granizado", "tanque", tank));
      elements.mermaList.append(card);
    });
    const vacio = state.tanks.length === 0;
    if (elements.mermaEmpty) elements.mermaEmpty.hidden = !vacio;
    elements.mermaList.hidden = vacio;
  }

  function renderMermaCards() {
    const cont = document.getElementById("merma-cards");
    if (!cont) return;
    cont.replaceChildren();
    const tipo = mermaTipoInsumo();
    const q = state.mermaQuery.trim().toLocaleLowerCase("es");
    const insumos = state.mermaInsumos.filter(item => {
      if (String(item.tipo_insumo).toUpperCase() !== tipo) return false;
      if (!q) return true;
      return String(item.nombre).toLocaleLowerCase("es").includes(q);
    });
    insumos.forEach(item => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "merma-card";
      const top = document.createElement("div");
      top.className = "merma-card-top";
      const name = document.createElement("strong");
      name.className = "merma-name";
      name.textContent = item.nombre;
      const qty = document.createElement("span");
      const sinStock = Number(item.stock_actual) <= 0;
      // Semáforo calibrado a `stock_minimo` (verde/ámbar/rojo). El backend ya filtra
      // `stock_actual > 0`, así que el rojo sigue siendo mermable hasta agotarse.
      const tone = stockTone(item.stock_actual, item.stock_minimo);
      qty.className = `merma-qty is-${sinStock ? "nostock" : tone}`;
      qty.textContent = fmtCantidadInsumo(item.unidad_medida, item.stock_actual);
      top.append(name, qty);
      const sub = document.createElement("small");
      sub.className = "merma-sub";
      sub.textContent = subcategoriaLabel(item);
      card.append(top, sub);
      card.addEventListener("click", () => openMermaSheet(state.mermaTab === "empaque" ? "empaque" : "materia", "insumo", item));
      cont.append(card);
    });
    const vacio = insumos.length === 0;
    if (elements.mermaEmpty) elements.mermaEmpty.hidden = !vacio;
    elements.mermaList.hidden = state.mermaTab === "empaque" && vacio;
    if (state.mermaTab === "materia") elements.mermaList.hidden = false;
  }

  function closeMermaSheet() {
    if (elements.mermaSheet) elements.mermaSheet.hidden = true;
    state.activeMerma = null;
  }

  function openMermaSheet(tabKey, kind, item) {
    state.activeMerma = { tab: tabKey, kind, item };
    if (elements.mermaSheetTitle) {
      elements.mermaSheetTitle.textContent = kind === "tanque"
        ? `${flavorDisplayName(item)} · T${item.numero_tanque}`
        : item.nombre;
    }
    if (elements.mermaSheetEyebrow) {
      elements.mermaSheetEyebrow.textContent = kind === "tanque"
        ? "MERMA DE GRANIZADO"
        : (String(item.tipo_insumo).toUpperCase() === "EMPAQUE" ? "MERMA DE EMPAQUE" : "MERMA DE TOPPING");
    }
    if (elements.mermaSheetSubtitle) {
      elements.mermaSheetSubtitle.textContent = kind === "tanque"
        ? `${flavorLicorLabel(item)} · ${fmtVolumen(item.ml_esperados)} disponibles`
        : `Disponible: ${fmtCantidadInsumo(item.unidad_medida, item.stock_actual)}`;
    }
    renderMermaSheetBody();
    if (elements.mermaSheet) elements.mermaSheet.hidden = false;
  }

  function renderMermaSheetBody() {
    const body = elements.mermaSheetBody;
    if (!body || !state.activeMerma) return;
    const { tab, kind, item } = state.activeMerma;
    body.replaceChildren();

    // 1) Cantidad a mermar: chips rápidos + campo manual (respeta la unidad).
    const esUnidad = kind === "insumo" && String(item.unidad_medida).toUpperCase() === "UNIDAD";
    // Stock disponible real (el backend ya excluye los insumos en `0`).
    const disponible = kind === "insumo"
      ? Math.floor(Number(item.stock_actual) || 0)
      : Math.floor(Number(item.ml_esperados) || 0);
    const disponibleTxt = kind === "tanque"
      ? fmtVolumen(item.ml_esperados)
      : fmtCantidadInsumo(item.unidad_medida, item.stock_actual);
    // No se ofrece ni se permite mermar más de lo disponible.
    let cantidadChips = kind === "tanque" ? [50, 100, 200, 355]
      : (esUnidad ? [1, 2, 5, 10] : [50, 100, 200, 500]);
    cantidadChips = cantidadChips.filter(valor => valor <= disponible);
    if (!cantidadChips.length) cantidadChips = [Math.max(1, disponible)];
    const unidadTxt = kind === "tanque" ? "ml"
      : (esUnidad ? "unid." : (String(item.unidad_medida).toUpperCase() === "GR" ? "g" : "ml"));

    let seleccion = cantidadChips[0];
    const chipLabel = document.createElement("p");
    chipLabel.className = "field-hint";
    chipLabel.textContent = `Cantidad a mermar (${unidadTxt}) · disponible ${disponibleTxt}:`;
    body.append(chipLabel);

    const chipsWrap = document.createElement("div");
    chipsWrap.className = "sheet-chips";
    const chipButtons = [];
    cantidadChips.forEach(valor => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `chip${valor === seleccion ? " is-active" : ""}`;
      chip.textContent = String(valor);
      chip.addEventListener("click", () => {
        seleccion = valor;
        manualInput.value = "";
        chipButtons.forEach(b => b.classList.toggle("is-active", b === chip));
      });
      chipButtons.push(chip);
      chipsWrap.append(chip);
    });
    body.append(chipsWrap);

    const manualField = document.createElement("div");
    manualField.className = "money-field";
    const manualInput = document.createElement("input");
    manualInput.type = "number";
    manualInput.min = "1";
    manualInput.max = String(Math.max(1, disponible));
    manualInput.step = "1";
    manualInput.placeholder = `Otro valor (${unidadTxt})`;
    const manualUnit = document.createElement("span");
    manualUnit.className = "money-prefix";
    manualUnit.textContent = unidadTxt;
    manualInput.addEventListener("input", () => {
      if (Number(manualInput.value) > 0) chipButtons.forEach(b => b.classList.remove("is-active"));
    });
    manualField.append(manualInput, manualUnit);
    body.append(manualField);

    // 2) Motivo: chips (uno seleccionado) + campo libre cuando el chip es "Otro".
    const motivos = MERMA_MOTIVOS[tab] || MERMA_MOTIVOS.granizado;
    let motivo = motivos[0];
    const motivoLabel = document.createElement("p");
    motivoLabel.className = "field-hint";
    motivoLabel.textContent = "Motivo:";
    body.append(motivoLabel);

    const otroField = document.createElement("div");
    otroField.className = "money-field";
    otroField.hidden = true;
    const otroInput = document.createElement("input");
    otroInput.type = "text";
    otroInput.maxLength = 120;
    otroInput.placeholder = "Ej: cortesía cliente, se regó al servir...";
    otroField.append(otroInput);

    const motivoWrap = document.createElement("div");
    motivoWrap.className = "sheet-chips";
    const motivoButtons = [];
    motivos.forEach(texto => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `chip${texto === motivo ? " is-active" : ""}`;
      chip.textContent = texto;
      chip.addEventListener("click", () => {
        motivo = texto;
        motivoButtons.forEach(b => b.classList.toggle("is-active", b === chip));
        // El campo libre solo vive con "Otro": al cambiar de chip se oculta y limpia.
        const esOtro = texto === MERMA_MOTIVO_OTRO;
        otroField.hidden = !esOtro;
        if (!esOtro) otroInput.value = "";
      });
      motivoButtons.push(chip);
      motivoWrap.append(chip);
    });
    body.append(motivoWrap, otroField);

    // 3) Confirmar.
    const confirm = document.createElement("button");
    confirm.type = "button";
    confirm.className = "button button-primary button-block";
    confirm.textContent = "Registrar merma";
    confirm.addEventListener("click", () => {
      const manual = Math.round(Number(manualInput.value) || 0);
      const cantidad = manual > 0 ? manual : Math.round(Number(seleccion) || 0);
      if (!Number.isFinite(cantidad) || cantidad <= 0) {
        showToast("Indica una cantidad válida.", "error");
        return;
      }
      // No se puede mermar un insumo por encima de su stock (ni sin stock).
      if (kind === "insumo") {
        if (disponible <= 0) {
          showToast("Sin stock disponible para mermar.", "error");
          return;
        }
        if (cantidad > disponible) {
          showToast(`Solo hay ${disponibleTxt} disponibles. No puedes mermar ${cantidad} ${unidadTxt}.`, "error");
          return;
        }
      }
      // Motivo: si "Otro" está activo y hay texto libre, se usa ese texto.
      let motivoFinal = motivo;
      if (motivo === MERMA_MOTIVO_OTRO) {
        const libre = otroInput.value.trim();
        motivoFinal = libre || MERMA_MOTIVO_OTRO;
      }
      submitMerma(kind, item, cantidad, motivoFinal);
    });
    body.append(confirm);
  }

  async function submitMerma(kind, item, cantidad, motivo) {
    try {
      if (kind === "tanque") {
        await api.mermaTanque({
          carga_tanque_dia_id: Number(item.id),
          ml_merma: String(cantidad),
          motivo
        });
      } else {
        await api.mermaInsumo({
          insumo_id: Number(item.id),
          cantidad: String(cantidad),
          motivo
        });
      }
      closeMermaSheet();
      const etiqueta = kind === "tanque" ? `T${item.numero_tanque}` : item.nombre;
      const medida = kind === "tanque"
        ? `${cantidad} ml`
        : fmtCantidadInsumo(item.unidad_medida, cantidad);
      showToast(`Merma registrada: ${etiqueta} · ${medida} · ${motivo}.`);
      await afterMermaAction();
    } catch (error) {
      showToast(error.message || "No se pudo registrar la merma.", "error");
    }
  }

  async function afterMermaAction() {
    // Refresca tanques, insumos de merma y catálogo de Comandas de una sola vez.
    await Promise.all([refreshMerma(), refrescarCatalogo({ forzar: true })]);
  }

  async function initialize() {
    elements.authState.hidden = false;
    elements.appContent.hidden = true;
    elements.authState.replaceChildren();
    const loader = document.createElement("div");
    loader.className = "loader";
    const title = document.createElement("h2");
    title.textContent = "Verificando acceso";
    const copy = document.createElement("p");
    copy.textContent = "Estamos validando tu sesión de Telegram y cargando el menú autorizado.";
    elements.authState.append(loader, title, copy);
    setServiceStatus("Conectando");

    if (!telegram || !telegram.initData) {
      showFatalState(
        "Abre esta miniapp desde Telegram",
        "No encontramos los datos firmados de Telegram. Abre la aplicación desde el botón oficial del bot para validar tu acceso.",
        false
      );
      setServiceStatus("Sesión no disponible", true);
      return;
    }

    try {
      telegram.ready();
      telegram.expand();
      const auth = await api.authenticate(telegram.initData);
      state.token = auth?.access_token ?? auth?.token ?? null;
      state.user = auth?.usuario ?? auth?.user ?? null;
      if (!state.token) throw new ApiError("El servidor no devolvió una sesión autorizada.");
      await loadMenu();
    } catch (error) {
      showFatalState(
        error.status === 401 || error.status === 403 ? "Acceso no autorizado" : "No pudimos cargar la comanda",
        error.message || "Inténtalo nuevamente. Si el problema continúa, informa al administrador."
      );
      setServiceStatus("No disponible", true);
    }
  }

  function bindEvents() {
    elements.productSearch.addEventListener("input", event => {
      state.query = event.target.value;
      renderProducts();
    });
    elements.refreshButton.addEventListener("click", async () => {
      try {
        await loadMenu();
        if (state.currentView === "tanks") await refreshTanks();
        if (state.currentView === "merma") await refreshMerma();
        showToast("Menú actualizado.");
      } catch (error) {
        showToast(error.message, "error");
      }
    });
    // Fase 3.3 — barra inferior de navegación (Menú | Comanda | Tanques).
    $$("[data-nav]").forEach((button) =>
      button.addEventListener("click", () => switchView(button.dataset.nav))
    );
    if (elements.closeTankDialog) {
      elements.closeTankDialog.addEventListener("click", () => elements.tankDialog.close());
    }
    if (elements.tankDialog) {
      elements.tankDialog.addEventListener("click", (event) => {
        if (event.target === elements.tankDialog) elements.tankDialog.close();
      });
    }
    // Fase 3.4 (cont.) — bottom-sheet de Merma (cierre por X o backdrop).
    if (elements.mermaSheetClose) {
      elements.mermaSheetClose.addEventListener("click", closeMermaSheet);
    }
    if (elements.mermaSheet) {
      elements.mermaSheet.addEventListener("click", (event) => {
        if (event.target === elements.mermaSheet || event.target.classList?.contains("sheet-backdrop")) {
          closeMermaSheet();
        }
      });
    }
    $("#back-to-menu").addEventListener("click", () => switchView("menu"));
    $("#empty-add-products").addEventListener("click", () => switchView("menu"));
    $("#close-product-dialog").addEventListener("click", () => elements.dialog.close());
    $("#save-product").addEventListener("click", saveProductToCart);
    $("#quantity-minus").addEventListener("click", () => {
      state.modalQuantity = Math.max(1, state.modalQuantity - 1);
      elements.quantityValue.textContent = String(state.modalQuantity);
      updateModalPrice();
    });
    $("#quantity-plus").addEventListener("click", () => {
      const product = state.activeProduct;
      // Cupo del DIRECTO: nunca superar stock_disponible menos lo ya en el carrito.
      const maxLinea = Math.min(CONFIG.maxQuantityPerLine, maxDisponibleProducto(product));
      if (state.modalQuantity >= maxLinea) {
        showToast(
          maxLinea <= 0
            ? "No quedan unidades disponibles de este producto."
            : `Solo quedan ${maxLinea} disp. de ${product?.name ?? "este producto"}.`
        );
        return;
      }
      state.modalQuantity = Math.min(maxLinea, state.modalQuantity + 1);
      elements.quantityValue.textContent = String(state.modalQuantity);
      updateModalPrice();
    });
    elements.deliveryToggle.addEventListener("change", () => {
      elements.deliveryFields.hidden = !elements.deliveryToggle.checked;
      updateSummaryTotals();
    });
    if (elements.deliveryFee) {
      // Ajuste limpio en vivo: si escriben un valor fuera de rango o negativo,
      // se corrige al instante dentro de 0..10000.
      elements.deliveryFee.addEventListener("input", () => {
        const raw = Number(elements.deliveryFee.value);
        if (Number.isFinite(raw) && (raw < 0 || raw > CONFIG.maxDeliveryFee)) {
          elements.deliveryFee.value = String(clampDeliveryFee(raw));
        }
        updateSummaryTotals();
      });
      const normalizarFee = () => {
        elements.deliveryFee.value = String(deliveryFee());
        updateSummaryTotals();
      };
      elements.deliveryFee.addEventListener("change", normalizarFee);
      elements.deliveryFee.addEventListener("blur", normalizarFee);
    }
    $$(".fee-chip", elements.deliveryFeeQuick ?? document).forEach(chip => {
      chip.addEventListener("click", () => {
        elements.deliveryFee.value = String(clampDeliveryFee(chip.dataset.fee));
        updateSummaryTotals();
      });
    });
    // Métodos de pago + reparto del pago mixto.
    renderPaymentMethods();
    if (elements.mixedAmountA) {
      elements.mixedAmountA.addEventListener("input", () => syncMixedAmounts("a"));
      elements.mixedAmountB.addEventListener("input", () => syncMixedAmounts("b"));
    }
    elements.submitOrder.addEventListener("click", submitOrder);
    document.addEventListener("keydown", event => {
      if (event.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)) {
        event.preventDefault();
        elements.productSearch.focus();
      }
    });
    elements.dialog.addEventListener("click", event => {
      if (event.target === elements.dialog) elements.dialog.close();
    });
    // Sincronización multi-celular: al volver el foco a la app, recarga el catálogo
    // en silencio (con cooldown mínimo de 15 s para evitar llamadas repetidas).
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        refrescarCatalogo();
        if (state.currentView === "tanks") refreshTanks();
        if (state.currentView === "merma") refreshMerma();
      }
    });
  }

  bindEvents();
  initialize();
})();