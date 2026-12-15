/**
 * @module admin/products/products-view
 * Sección Productos: KPIs, pestañas por categoría, filtros, tabla y switch
 * rápido de activación.
 */
import { state, nombreSede, porId, replaceProducto } from "../config.js";
import { esc, num, fmtMoney, fmtVolumen, debounce } from "../../../shared/formatters.js";
import { CAT_LABEL } from "../../../shared/inventory-rules.js";
import { kpiHTML, option2, emptyRow } from "../ui/primitives.js";
import { toast } from "../ui/toast.js";
import { apiRequest } from "../api-client.js";
import { $ } from "../dom.js";

/**
 * Nombre de un insumo por su id (o `null` si no existe).
 * @param {number} insumoId Id del insumo.
 * @returns {string|null} Nombre del insumo.
 */
function nombreInsumo(insumoId) {
  const found = state.insumos.find((i) => i.id === insumoId);
  return found ? found.nombre : null;
}

/**
 * Resumen legible de la composición de un producto.
 * @param {Object} p Producto.
 * @returns {string} Texto de composición.
 */
function resumenProducto(p) {
  if (p.categoria === "DIRECTO") {
    const ins = nombreInsumo(p.insumo_directo_id);
    return "Venta directa" + (ins ? " · " + ins : "");
  }
  const n = (p.receta || []).filter((r) => r.insumo_id != null).length;
  const partes = [n + (n === 1 ? " insumo" : " insumos")];
  const ml = num(p.ml_granizado);
  if (ml > 0) partes.push(fmtVolumen(ml) + " granizado");
  return partes.join(" · ");
}

/**
 * Píldora de estado del producto en la TMA.
 * @param {Object} p Producto.
 * @returns {string} HTML de la píldora.
 */
function productoEstadoHTML(p) {
  if (!p.activo) return '<span class="pill pill--off">Pausado</span>';
  if (p.disponible_en_tma) return '<span class="pill pill--ok">Visible en TMA</span>';
  return (
    '<span class="pill pill--agotado">Agotado: ' +
    esc(p.motivo_no_disponible || "sin stock") +
    "</span>"
  );
}

/**
 * Indica si un producto pasa la pestaña y el filtro activos.
 * @param {Object} p Producto.
 * @returns {boolean} `true` si debe mostrarse.
 */
function productoPasaFiltro(p) {
  if (p.categoria !== state.prodTab) return false;
  const v = state.prodFiltro;
  const q = v.q.trim().toLowerCase();
  if (q && p.nombre.toLowerCase().indexOf(q) === -1) return false;
  if (v.estado === "activos") return !!p.activo;
  if (v.estado === "pausados") return !p.activo;
  return true;
}

/**
 * Construye la fila HTML de un producto.
 * @param {Object} p Producto.
 * @returns {string} HTML de la fila.
 */
function productoRowHTML(p) {
  return (
    '<div class="row grid-producto' +
    (p.activo ? "" : " is-dim") +
    '" data-action="open-producto" data-id="' +
    p.id +
    '">' +
    '<div class="cell-main"><div class="cell-title"><span class="name">' +
    esc(p.nombre) +
    '</span></div><div class="cell-sub">' +
    esc(CAT_LABEL[p.categoria] || p.categoria) +
    "</div></div>" +
    '<div class="cell-num">' +
    fmtMoney(p.precio_venta) +
    "</div>" +
    '<div class="cell-main col-hide-md"><div class="cell-sub" style="margin:0">' +
    esc(resumenProducto(p)) +
    "</div></div>" +
    '<div class="col-hide-sm">' +
    productoEstadoHTML(p) +
    "</div>" +
    '<div class="row-actions">' +
    '<label class="switch" title="Activo / Pausado" data-stop="1">' +
    '<input type="checkbox" data-action="toggle-producto" data-id="' +
    p.id +
    '"' +
    (p.activo ? " checked" : "") +
    '><span class="switch-track"></span></label>' +
    "</div>" +
    '<div class="chev">›</div>' +
    "</div>"
  );
}

/**
 * Pinta la lista de productos (filtrada) en `#list-region`.
 * @returns {void}
 */
export function renderProdList() {
  const region = $("#list-region");
  if (!region) return;
  const items = state.productos.filter(productoPasaFiltro);
  let html = '<div class="list">';
  html +=
    '<div class="list-head grid-producto"><div>Producto</div><div>Precio</div><div class="col-hide-md">Composición</div><div class="col-hide-sm">Estado en TMA</div><div>Activo</div><div></div></div>';
  html += items.length
    ? items.map(productoRowHTML).join("")
    : emptyRow("No hay productos en esta categoría con ese filtro.");
  html += "</div>";
  region.innerHTML = html;
  syncProdActive();
}

/**
 * Sincroniza la pestaña activa de categoría en la toolbar.
 * @returns {void}
 */
function syncProdActive() {
  document.querySelectorAll(".tabs button[data-prodtab]").forEach((b) => {
    b.classList.toggle("is-active", b.getAttribute("data-prodtab") === state.prodTab);
  });
}

/**
 * Alterna el estado activo/pausado de un producto desde el switch rápido.
 * @param {HTMLInputElement} el Checkbox pulsado (con `data-id`).
 * @returns {Promise<void>}
 */
export async function toggleProducto(el) {
  const id = Number(el.getAttribute("data-id"));
  const producto = porId(state.productos, id);
  if (!producto) return;
  const nuevo = el.checked;
  el.disabled = true;
  try {
    const updated = await apiRequest("/api/v1/admin/productos/" + id, {
      method: "PATCH",
      body: { activo: nuevo },
    });
    replaceProducto(updated);
    toast(nuevo ? "Producto activado" : "Producto pausado", updated.nombre, "ok");
    renderProdList();
  } catch (err) {
    el.checked = !nuevo;
    toast("No se pudo actualizar", err.message, "error");
  } finally {
    el.disabled = false;
  }
}

/**
 * Renderiza la sección Productos completa (cabecera, KPIs, pestañas, filtros).
 * @returns {void}
 */
export function renderProductos() {
  const visibles = state.productos.filter((p) => p.disponible_en_tma).length;
  const pausados = state.productos.filter((p) => !p.activo).length;
  const agotados = state.productos.filter((p) => p.activo && !p.disponible_en_tma).length;
  const content = $("#content");
  if (!content) return;

  let html = "";
  html +=
    '<div class="section-head"><div><h1>Productos</h1><div class="section-sub">' +
    '<span class="pill pill--accent">' +
    esc(nombreSede()) +
    "</span><span>" +
    state.productos.length +
    " productos en el catálogo</span></div></div>" +
    '<div class="section-actions">' +
    '<button class="btn btn-ghost" type="button" data-action="refresh">↻ Actualizar</button>' +
    '<button class="btn btn-primary" type="button" data-action="new-producto">+ Nuevo producto</button>' +
    "</div></div>";

  html +=
    '<div class="kpis kpis--3">' +
    kpiHTML("Visibles en TMA", visibles, "Listos para vender", null) +
    kpiHTML("Pausados", pausados, "Ocultos en la TMA", "warn") +
    kpiHTML("Agotados por stock", agotados, "Activos sin disponibilidad", "danger") +
    "</div>";

  html +=
    '<div class="toolbar"><div class="tabs">' +
    '<button type="button" data-prodtab="COMPUESTO" data-action="prod-tab" class="' +
    (state.prodTab === "COMPUESTO" ? "is-active" : "") +
    '">Compuestos</button>' +
    '<button type="button" data-prodtab="DIRECTO" data-action="prod-tab" class="' +
    (state.prodTab === "DIRECTO" ? "is-active" : "") +
    '">Venta Directa</button>' +
    '<button type="button" data-prodtab="ADICIONAL" data-action="prod-tab" class="' +
    (state.prodTab === "ADICIONAL" ? "is-active" : "") +
    '">Adicionales</button>' +
    "</div></div>";

  html +=
    '<div class="filterbar">' +
    '<div class="search"><input id="prod-search" type="search" placeholder="Buscar producto…" value="' +
    esc(state.prodFiltro.q) +
    '"></div>' +
    '<div class="filter-right"><select id="prod-estado">' +
    option2("todos", "Todos", state.prodFiltro.estado) +
    option2("activos", "Activos", state.prodFiltro.estado) +
    option2("pausados", "Pausados", state.prodFiltro.estado) +
    "</select></div></div>";

  html += '<div id="list-region"></div>';
  content.innerHTML = html;

  const search = $("#prod-search");
  if (search) {
    search.addEventListener(
      "input",
      debounce(() => {
        state.prodFiltro.q = search.value;
        renderProdList();
      }, 120)
    );
  }
  const sel = $("#prod-estado");
  if (sel) {
    sel.addEventListener("change", () => {
      state.prodFiltro.estado = sel.value;
      renderProdList();
    });
  }

  renderProdList();
}
