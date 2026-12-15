/**
 * @module admin/main
 * Orquestador del Panel Admin: cachea el DOM, enlaza navegación/contenido,
 * arranca la sesión y coordina el render de las secciones.
 */
import { state, porId, setRenderHook } from "./config.js";
import { getToken, tokenValido, clearSession, getUser } from "./session.js";
import { cargarTodo } from "./api-client.js";
import {
  wireLogin,
  leerParametrosLogin,
  showLogin,
  showApp,
  pintarUsuario,
  doLogout,
  setOnLoginSuccess,
} from "./auth/login.js";
import { renderInventario, renderInvList } from "./inventory/inventory-view.js";
import { renderProductos, toggleProducto } from "./products/products-view.js";
import { abrirDrawerInsumo } from "./inventory/insumo-drawer.js";
import { abrirDrawerMezcla } from "./inventory/mezcla-drawer.js";
import { abrirDrawerProducto } from "./products/product-drawer.js";
import { initDrawer } from "./ui/drawer.js";
import { toast } from "./ui/toast.js";
import { esc } from "../../shared/formatters.js";
import { $, $$ } from "./dom.js";

/** Referencias del DOM cacheadas del shell de la app. */
const DOM = {};

/**
 * Cachea las referencias del DOM del shell (login, app, contenido).
 * @returns {void}
 */
export function cacheDom() {
  DOM.loginScreen = $("#login-screen");
  DOM.app = $("#app");
  DOM.content = $("#content");
}

/**
 * Marca el ítem de navegación activo según `state.section`.
 * @returns {void}
 */
function setNavActiva() {
  $$(".nav-item[data-section]").forEach((b) => {
    b.classList.toggle("is-active", b.getAttribute("data-section") === state.section);
  });
}

/**
 * Renderiza la sección activa (inventario o productos).
 * @returns {void}
 */
export function render() {
  setNavActiva();
  if (state.section === "inventario") renderInventario();
  else renderProductos();
}

/**
 * Muestra un estado de carga en el contenido.
 * @returns {void}
 */
function renderCargando() {
  if (DOM.content) {
    DOM.content.innerHTML =
      '<div class="empty"><strong>Cargando el panel…</strong>Consultando la base de datos de la sede.</div>';
  }
}

/**
 * Arranca la app autenticada: pinta usuario, carga datos y renderiza.
 * @returns {Promise<void>}
 */
export async function bootApp() {
  pintarUsuario(getUser());
  showApp();
  state.section = "inventario";
  renderCargando();
  try {
    await cargarTodo();
    render();
  } catch (err) {
    if (err && (err.status === 403 || err.status === 401)) return; // ya gestionado
    if (DOM.content) {
      DOM.content.innerHTML =
        '<div class="empty"><strong>No se pudo cargar el panel</strong>' +
        esc((err && err.message) || "Revisa la conexión con la API.") +
        "</div>";
    }
    toast("Error de carga", (err && err.message) || "Sin conexión", "error");
  }
}

/**
 * Recarga todos los datos y re-renderiza con un toast de confirmación.
 * @returns {Promise<void>}
 */
export async function refrescar() {
  try {
    await cargarTodo();
    render();
    toast("Datos actualizados", null, "ok");
  } catch (err) {
    toast("No se pudo actualizar", err.message, "error");
  }
}

/**
 * Conecta los ítems de navegación y el botón de cerrar sesión.
 * @returns {void}
 */
export function wireNav() {
  $$(".nav-item[data-section]").forEach((b) => {
    b.addEventListener("click", () => {
      if (state.section === b.getAttribute("data-section")) return;
      state.section = b.getAttribute("data-section");
      setNavActiva();
      render();
    });
  });
  const logout = $("#logout-btn");
  if (logout) logout.addEventListener("click", doLogout);
}

/**
 * Maneja los clics delegados dentro del contenido (chips, KPIs, acciones).
 * @param {MouseEvent} ev Evento de clic.
 * @returns {void}
 */
function onContentClick(ev) {
  if (ev.target.closest("[data-stop]")) return;

  const chipInv = ev.target.closest("[data-invpill]");
  if (chipInv) {
    state.invFiltro.pill = chipInv.getAttribute("data-invpill");
    renderInvList();
    return;
  }
  const chipMez = ev.target.closest("[data-mezpill]");
  if (chipMez) {
    state.mezFiltro.pill = chipMez.getAttribute("data-mezpill");
    renderInvList();
    return;
  }

  const target = ev.target.closest("[data-action]");
  if (!target) return;
  const action = target.getAttribute("data-action");

  if (action === "kpi-filter") {
    const filtro = target.getAttribute("data-filter");
    // Toggle por pestaña: volver a pulsar el mismo KPI lo desactiva.
    if (state.invTab === "insumos") {
      state.invFiltro.pill = state.invFiltro.pill === filtro ? "todos" : filtro;
    } else {
      state.mezFiltro.pill = state.mezFiltro.pill === filtro ? "todas" : filtro;
    }
    render();
  } else if (action === "kpi-clear") {
    if (state.invTab === "insumos") state.invFiltro.pill = "todos";
    else state.mezFiltro.pill = "todas";
    render();
  } else if (action === "clear-kpi") {
    state.invFiltro.pill = "todos";
    state.mezFiltro.pill = "todas";
    render();
  } else if (action === "inv-tab") {
    const tab = target.getAttribute("data-tab");
    state.invTab = tab;
    // La pestaña Insumos limpia el filtro de KPI/estado y muestra todo.
    if (tab === "insumos") state.invFiltro.pill = "todos";
    render();
  } else if (action === "prod-tab") {
    state.prodTab = target.getAttribute("data-prodtab");
    render();
  } else if (action === "refresh") {
    refrescar();
  } else if (action === "new-inv") {
    if (state.invTab === "insumos") abrirDrawerInsumo(null);
    else abrirDrawerMezcla(null);
  } else if (action === "new-producto") {
    abrirDrawerProducto(null);
  } else if (action === "open-insumo") {
    abrirDrawerInsumo(porId(state.insumos, Number(target.getAttribute("data-id"))));
  } else if (action === "open-mezcla") {
    abrirDrawerMezcla(porId(state.mezclas, Number(target.getAttribute("data-id"))));
  } else if (action === "open-producto") {
    abrirDrawerProducto(porId(state.productos, Number(target.getAttribute("data-id"))));
  }
}

/**
 * Maneja los cambios delegados dentro del contenido (switch rápido de producto).
 * @param {Event} ev Evento de cambio.
 * @returns {void}
 */
function onContentChange(ev) {
  const el = ev.target.closest('[data-action="toggle-producto"]');
  if (!el) return;
  toggleProducto(el);
}

/**
 * Conecta los listeners delegados del contenido.
 * @returns {void}
 */
export function wireContent() {
  if (DOM.content) {
    DOM.content.addEventListener("click", onContentClick);
    DOM.content.addEventListener("change", onContentChange);
  }
}

/**
 * Arranca la app: cachea DOM, inyecta hooks, enlaza eventos y valida la sesión.
 * @returns {void}
 */
export function boot() {
  cacheDom();
  setRenderHook(render);
  setOnLoginSuccess(bootApp);
  wireLogin();
  wireNav();
  wireContent();
  initDrawer();
  leerParametrosLogin();
  const token = getToken();
  if (token && tokenValido(token)) {
    bootApp();
  } else {
    clearSession();
    showLogin("");
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}
