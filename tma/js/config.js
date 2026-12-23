/**
 * @module tma/config
 * Configuración, estado global y utilidades base de la Mini App de Telegram.
 * Es la base común de todos los módulos de `tma/js/`: no importa a ninguna
 * vista y expone hooks de orquestación para romper dependencias circulares
 * (mismo patrón que el Panel Admin).
 */

/** Contrato real de FastAPI (Fase 2). Rutas canónicas bajo /api/v1. */
export const CONFIG = Object.freeze({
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
  /** Cooldown anti-ráfaga para la recarga silenciosa del catálogo al volver el foco. */
  bootstrapCooldownMs: 15000
});

/** Orden de presentación de la carta: COMPUESTO -> DIRECTO -> ADICIONAL. */
export const ORDEN_CATEGORIAS = Object.freeze({ COMPUESTO: 0, DIRECTO: 1, ADICIONAL: 2 });

/** Color de respaldo de un sabor cuando el backend no envía `color_hex`. */
export const DEFAULT_FLAVOR_COLOR = "#10B981";

/** SDK de Telegram (`null` si la página no corre dentro de Telegram). */
export const telegram = window.Telegram?.WebApp ?? null;

/** Formateador monetario COP sin decimales (base de `formatPrice`). */
const money = new Intl.NumberFormat("es-CO", {
  style: "currency", currency: "COP", maximumFractionDigits: 0
});

/** Estado global de la Mini App (catálogo, carrito, vistas y caja). */
export const state = {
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

// --------------------------------------------------------------------- //
// Método de pago: EFECTIVO | NEQUI | BOLD | BRE-B (+ pago mixto).
// Los valores son idénticos al CHECK de `pagos_pedido.metodo` en el esquema.
// --------------------------------------------------------------------- //
export const PAYMENT_FALLBACK = ["EFECTIVO", "NEQUI"];
export const PAYMENT_LABELS = Object.freeze({
  EFECTIVO: "Efectivo",
  NEQUI: "Nequi",
  BOLD: "Bold",
  "BRE-B": "Bre-B"
});
export const MIXED_METHOD = "MIXTO";

// --------------------------------------------------------------------- //
// Fase 3.4 (cont.) — Vista Merma: pestañas, motivos y etiquetas de subcategoría.
// --------------------------------------------------------------------- //
export const MERMA_TABS = Object.freeze([
  { key: "granizado", label: "Granizado" },
  { key: "empaque", label: "Vasos y empaques" },
  { key: "materia", label: "Dulces y toppings" }
]);
export const MERMA_MOTIVOS = Object.freeze({
  granizado: ["Pruebas", "Derrame", "Espuma / Calidad", "Otro"],
  empaque: ["Dañado / Roto", "Pruebas", "Regalo", "Otro"],
  materia: ["Pruebas", "Derrame", "Calidad", "Otro"]
});
/** Etiqueta legible por subcategoría operativa (migración 013). */
export const SUBCATEGORIA_LABELS = Object.freeze({
  VASOS: "Vasos",
  PITILLOS: "Pitillos",
  ENVASES_SHOTS: "Jeringas y envases PET",
  DOMOS: "Domos",
  CAVAS: "Cavas",
  DULCES_GRANIZADO: "Dulces",
  LICORES_ADICIONALES: "Licor / Adicional",
  ESCARCHADOS_SALSAS: "Escarchados y salsas"
});
export const MERMA_MOTIVO_OTRO = "Otro";

/** Fase 3.3 — roles con acceso a las vistas Tanques y Merma. */
export const ROLES_TANQUES = Object.freeze(["ADMIN", "SUPER_ADMIN", "ENCARGADO"]);

// --------------------------------------------------------------------- //
// Hooks de orquestación (mismo patrón que el Panel Admin): las vistas y los
// primitivos no importan a `main.js`; registran aquí sus callbacks para
// romper dependencias circulares.
// --------------------------------------------------------------------- //
export const hooks = {
  renderCart() {},
  openProductDialog() {},
  switchView() {},
  async refreshCatalog() {},
  retryInitialize() {}
};

/**
 * Registra los callbacks de orquestación usados por las vistas.
 * @param {Object} overrides Callbacks a sustituir (`renderCart`, `openProductDialog`, `switchView`, `refreshCatalog`, `retryInitialize`).
 * @returns {void}
 */
export function setHooks(overrides = {}) {
  Object.assign(hooks, overrides);
}

// --------------------------------------------------------------------- //
// Utilidades puras de dominio y formato (TMA). Se mantienen locales para
// preservar EXACTAMENTE el formato que espera la Mini App (p. ej. `fmtVolumen`
// usa separador de miles es-CO, distinto de `shared/formatters.js`).
// --------------------------------------------------------------------- //

/**
 * Title Case tolerante: "mandarina" -> "Mandarina", "frutos rojos" -> "Frutos Rojos".
 * @param {string} value Texto original.
 * @returns {string} Texto en Title Case.
 */
export function toTitleCase(value) {
  return String(value ?? "")
    .toLocaleLowerCase("es")
    .replace(/(^|\s)(\p{L})/gu, (_, sep, ch) => `${sep}${ch.toLocaleUpperCase("es")}`)
    .trim();
}

/**
 * Nombre limpio del sabor (Title Case, sin paréntesis): "Mandarina", "Frutos Rojos".
 * @param {Object} item Sabor o mezcla tal como llega del backend.
 * @returns {string} Nombre comercial corto.
 */
export function flavorDisplayName(item) {
  const raw = String(item.nombre ?? item.name ?? item.sabor ?? "Sabor").trim();
  const base = raw
    .replace(/^mezcla\s+/i, "")
    .replace(/\s*\([^)]*\)\s*$/i, "")
    .trim();
  return toTitleCase(base) || "Sabor";
}

/**
 * Licores del sabor en Title Case unidos por " + "; "Sin licor" si no trae.
 * @param {Object} item Sabor o mezcla tal como llega del backend.
 * @returns {string} Etiqueta de licores (p. ej. "Tequila + Vodka").
 */
export function flavorLicorLabel(item) {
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

/**
 * Capacidad de bolsa en litros: 6000 -> "Bolsa 6L", 1500 -> "Bolsa 1.5L".
 * @param {number|string} value Capacidad en ml.
 * @returns {string} Etiqueta de capacidad.
 */
export function formatCapacityL(value) {
  const ml = Number(value) || 0;
  const l = ml / 1000;
  const txt = Number.isInteger(l) ? String(l) : l.toFixed(1);
  return `Bolsa ${txt}L`;
}

/**
 * Stock en bodega: >= 10000 ml múltiplo de 1000 en litros ("18 L"); el resto
 * en ml con separador de miles ("6.000 ml").
 * @param {number|string} value Stock en ml.
 * @returns {string} Stock formateado.
 */
export function formatStockMl(value) {
  const ml = Math.round(Number(value) || 0);
  if (ml >= 10000 && ml % 1000 === 0) return `${ml / 1000} L`;
  return `${new Intl.NumberFormat("es-CO").format(ml)} ml`;
}

/**
 * Volumen inteligente (espejo de `_fmt_ml` del notificador y `formato_volumen`
 * del bot): 6000 -> "6L", 5400 -> "5.4L", 5000 -> "5L"; 4858 -> "4.858 ml",
 * 550 -> "550 ml".
 * @param {number|string} value Volumen en ml.
 * @returns {string} Volumen formateado.
 */
export function fmtVolumen(value) {
  const ml = Math.round(Number(value) || 0);
  if (ml >= 1000 && ml % 100 === 0) {
    const l = ml / 1000;
    const txt = Number.isInteger(l) ? String(l) : l.toFixed(1);
    return `${txt}L`;
  }
  return `${new Intl.NumberFormat("es-CO").format(ml)} ml`;
}

/**
 * Cantidad de un insumo respetando su unidad (UNIDAD / GR / ML).
 * @param {string} unidad Unidad de medida del insumo.
 * @param {number|string} value Cantidad.
 * @returns {string} Cantidad formateada.
 */
export function fmtCantidadInsumo(unidad, value) {
  const n = Math.round(Number(value) || 0);
  const u = String(unidad || "").toUpperCase();
  if (u === "UNIDAD") return `${new Intl.NumberFormat("es-CO").format(n)} unid.`;
  if (u === "GR") return `${new Intl.NumberFormat("es-CO").format(n)} g`;
  return fmtVolumen(n);
}

/**
 * Peso de categoría para el orden estable de la carta (COMPUESTO -> DIRECTO -> ADICIONAL).
 * @param {string} categoria Categoría del producto.
 * @returns {number} Peso de orden (99 si no está catalogada).
 */
export function categoriaPeso(categoria) {
  const clave = String(categoria ?? "").toUpperCase();
  return ORDEN_CATEGORIAS[clave] ?? 99;
}

/**
 * Color de sabor seguro (#RRGGBB) con respaldo de marca.
 * @param {string} raw Color hexadecimal crudo.
 * @returns {string} Color válido (#RRGGBB).
 */
export function normalizeColor(raw) {
  const valor = String(raw ?? "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(valor) ? valor : DEFAULT_FLAVOR_COLOR;
}

/**
 * Entero opcional (null cuando el backend no envía disponibilidad).
 * @param {*} raw Valor crudo.
 * @returns {number|null} Entero o `null`.
 */
export function toOptionalInt(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * Normaliza el mapa {carga_tanque_dia_id: ~N} con claves string (coinciden con
 * el id de los sabores).
 * @param {*} raw Mapa crudo del backend.
 * @returns {Object<string, number>|null} Mapa normalizado o `null`.
 */
export function normalizeDisponibilidadPorSabor(raw) {
  if (!raw || typeof raw !== "object") return null;
  const salida = {};
  Object.entries(raw).forEach(([clave, valor]) => {
    const n = Number(valor);
    if (Number.isFinite(n)) salida[String(clave)] = n;
  });
  return salida;
}

/**
 * Formatea un importe con el símbolo COP (p. ej. "$2.000").
 * @param {number|string} value Importe.
 * @returns {string} Importe formateado.
 */
export function formatPrice(value) {
  return money.format(Number(value) || 0);
}

/**
 * Id único de línea/comanda (crypto.randomUUID con respaldo).
 * @returns {string} Identificador único.
 */
export function createId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
