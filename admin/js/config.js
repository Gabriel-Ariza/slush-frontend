/**
 * @module admin/config
 * Configuración base del Panel Admin: `API_BASE`, estado centralizado y
 * helpers de búsqueda/mutación sobre las colecciones del estado.
 */
import { getUser } from "./session.js";

// Las claves de sesión viven en `session.js` (dueño del storage) y se
// re-exportan aquí para que el resto del Admin las consuma desde un único punto.
export { LS_TOKEN, LS_USER } from "./session.js";

const META = document.querySelector('meta[name="api-base-url"]');

/**
 * URL base de la API. Se toma de `<meta name="api-base-url">` o del default.
 * @type {string}
 */
export const API_BASE = ((META && META.content) || "https://3-224-148-13.sslip.io").replace(/\/+$/, "");

/**
 * Estado global del panel (sección activa, filtros y colecciones cacheadas).
 * @type {{
 *   section: string,
 *   invTab: string,
 *   insumos: Object[],
 *   mezclas: Object[],
 *   productos: Object[],
 *   invFiltro: {q: string, pill: string, subcat: string},
 *   mezFiltro: {q: string, pill: string},
 *   prodFiltro: {q: string, estado: string},
 *   prodTab: string
 * }}
 */
export const state = {
  section: "inventario",
  invTab: "insumos", // 'insumos' | 'mezclas'
  insumos: [],
  mezclas: [],
  productos: [],
  invFiltro: { q: "", pill: "todos", subcat: "" },
  mezFiltro: { q: "", pill: "todas" },
  prodFiltro: { q: "", estado: "todos" },
  prodTab: "COMPUESTO", // 'COMPUESTO' | 'DIRECTO' | 'ADICIONAL'
};

/**
 * Busca un elemento por `id` dentro de una colección.
 * @param {Object[]} lista Colección a recorrer.
 * @param {number|string} id Identificador buscado.
 * @returns {Object|null} Elemento encontrado o `null`.
 */
export function porId(lista, id) {
  let found = null;
  lista.forEach((x) => {
    if (x.id === id) found = x;
  });
  return found;
}

/**
 * Reemplaza un insumo en el estado por su versión actualizada (mismo `id`).
 * @param {Object} updated Insumo actualizado.
 * @returns {void}
 */
export function replaceInsumo(updated) {
  state.insumos = state.insumos.map((i) => (i.id === updated.id ? updated : i));
}

/**
 * Reemplaza una mezcla en el estado por su versión actualizada.
 * @param {Object} updated Mezcla actualizada.
 * @returns {void}
 */
export function replaceMezcla(updated) {
  state.mezclas = state.mezclas.map((m) => (m.id === updated.id ? updated : m));
}

/**
 * Reemplaza un producto en el estado por su versión actualizada.
 * @param {Object} updated Producto actualizado.
 * @returns {void}
 */
export function replaceProducto(updated) {
  state.productos = state.productos.map((p) => (p.id === updated.id ? updated : p));
}

/**
 * Filtra las mezclas activas del estado.
 * @returns {Object[]} Mezclas con `activo === true`.
 */
export function mezclasActivas() {
  return state.mezclas.filter((m) => m.activo);
}

/**
 * Nombre de la sede del usuario autenticado (o fallback "Sede #id").
 * @returns {string} Nombre de la sede.
 */
export function nombreSede() {
  const u = getUser() || {};
  return u.sede_nombre || "Sede #" + (u.sede_id != null ? u.sede_id : "—");
}

let renderHook = () => {};

/**
 * Registra la función de re-render global (la inyecta `main.js`). Rompe la
 * dependencia circular entre los drawers y el orquestador.
 * @param {Function} fn Callback de re-render.
 * @returns {void}
 */
export function setRenderHook(fn) {
  renderHook = fn;
}

/**
 * Dispara el re-render global registrado con `setRenderHook`.
 * @returns {void}
 */
export function render() {
  renderHook();
}
