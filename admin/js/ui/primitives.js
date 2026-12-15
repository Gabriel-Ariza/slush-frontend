/**
 * @module admin/ui/primitives
 * Fragmentos de UI reutilizables (KPIs, chips, selects, switches, botones).
 * Son funciones puras que devuelven cadenas HTML.
 */
import { state } from "../config.js";
import { esc } from "../../../shared/formatters.js";

/** Etiqueta de cada filtro de KPI (para el chip removible). */
export const KPI_FILTRO_LABEL = { alerta: "En alerta", criticos: "Críticos" };

/**
 * Filtro de KPI activo según la pestaña de inventario.
 * @returns {string} Valor del filtro ("todos", "alerta", "criticos", …).
 */
export function kpiFiltroActual() {
  return state.invTab === "insumos" ? state.invFiltro.pill : state.mezFiltro.pill;
}

/**
 * Indica si hay un filtro de KPI de estado activo.
 * @returns {boolean} `true` si el filtro es "alerta" o "criticos".
 */
export function kpiFiltroActivo() {
  const p = kpiFiltroActual();
  return p === "alerta" || p === "criticos";
}

/**
 * Tarjeta KPI estándar (div o botón-filtro).
 * @param {string} label Etiqueta superior.
 * @param {string|number} value Valor principal.
 * @param {string} foot Texto de apoyo.
 * @param {"warn"|"danger"|null} [tone] Tono del valor.
 * @param {string} [filter] Si se indica, la tarjeta filtra por ese estado.
 * @returns {string} HTML del KPI.
 */
export function kpiHTML(label, value, foot, tone, filter) {
  const valCls =
    "kpi-value" +
    (tone === "warn" ? " kpi-value--warn" : tone === "danger" ? " kpi-value--danger" : "");
  const inner =
    '<div class="kpi-label">' +
    esc(label) +
    '</div><div class="' +
    valCls +
    '">' +
    esc(value) +
    '</div><div class="kpi-foot">' +
    esc(foot) +
    "</div>";
  if (filter) {
    const activo = kpiFiltroActual() === filter;
    return (
      '<button type="button" class="kpi kpi--button' +
      (activo ? " is-active" : "") +
      '" data-action="kpi-filter" data-filter="' +
      filter +
      '">' +
      inner +
      "</button>"
    );
  }
  return '<div class="kpi">' + inner + "</div>";
}

/**
 * KPI de totales: botón que limpia el filtro de estado (muestra todo).
 * @param {string} label Etiqueta.
 * @param {string|number} value Valor principal.
 * @param {string} foot Texto de apoyo.
 * @returns {string} HTML del KPI.
 */
export function kpiClearHTML(label, value, foot) {
  const p = kpiFiltroActual();
  const activo = !p || p === "todos" || p === "todas";
  return (
    '<button type="button" class="kpi kpi--button' +
    (activo ? " is-active" : "") +
    '" data-action="kpi-clear">' +
    '<div class="kpi-label">' +
    esc(label) +
    '</div><div class="kpi-value">' +
    esc(value) +
    '</div><div class="kpi-foot">' +
    esc(foot) +
    "</div></button>"
  );
}

/**
 * KPI con valor dividido: críticos (rojo) · separador · agotados (negro).
 * @param {string} label Etiqueta.
 * @param {string|number} rojo Valor de críticos.
 * @param {string|number} negro Valor de agotados.
 * @param {string} foot Texto de apoyo.
 * @param {string} filter Filtro de estado a aplicar.
 * @returns {string} HTML del KPI.
 */
export function kpiSplitHTML(label, rojo, negro, foot, filter) {
  const activo = kpiFiltroActual() === filter;
  return (
    '<button type="button" class="kpi kpi--button' +
    (activo ? " is-active" : "") +
    '" data-action="kpi-filter" data-filter="' +
    esc(filter) +
    '">' +
    '<div class="kpi-label">' +
    esc(label) +
    '</div><div class="kpi-value"><span class="kpi-split-rojo">' +
    esc(rojo) +
    '</span><span class="kpi-split-sep">-</span><span class="kpi-split-negro">' +
    esc(negro) +
    '</span></div><div class="kpi-foot">' +
    esc(foot) +
    "</div></button>"
  );
}

/**
 * Tarjeta informativa (no clicable) con subtítulo multilínea y `title`.
 * @param {string} label Etiqueta.
 * @param {string|number} value Valor principal.
 * @param {string[]} [lines] Líneas del pie.
 * @param {string} [title] Atributo `title` (tooltip).
 * @returns {string} HTML del KPI.
 */
export function kpiInfoHTML(label, value, lines, title) {
  const foot = (lines || []).map((l) => esc(l)).join("<br>");
  return (
    '<div class="kpi"' +
    (title ? ' title="' + esc(title) + '"' : "") +
    '><div class="kpi-label">' +
    esc(label) +
    '</div><div class="kpi-value">' +
    esc(value) +
    "</div>" +
    (foot ? '<div class="kpi-foot">' + foot + "</div>" : "") +
    "</div>"
  );
}

/**
 * Chip de filtro (activable).
 * @param {string} value Valor del chip.
 * @param {string} label Etiqueta visible.
 * @param {string} activo Valor actualmente activo.
 * @param {"inv"|"mez"} [grupo="inv"] Grupo de filtro al que pertenece.
 * @returns {string} HTML del chip.
 */
export function chipHTML(value, label, activo, grupo) {
  const attr = grupo === "mez" ? "data-mezpill" : "data-invpill";
  return (
    '<button type="button" class="chip ' +
    (activo === value ? "is-active" : "") +
    '" ' +
    attr +
    '="' +
    esc(value) +
    '">' +
    esc(label) +
    "</button>"
  );
}

/**
 * Genera `<option>` para una lista de valores con etiquetas.
 * @param {string[]} values Valores.
 * @param {Object<string,string>} labels Mapa valor→etiqueta.
 * @param {string} sel Valor seleccionado.
 * @returns {string} HTML de las opciones.
 */
export function optionsHTML(values, labels, sel) {
  return values
    .map(
      (v) =>
        '<option value="' +
        esc(v) +
        '"' +
        (v === sel ? " selected" : "") +
        ">" +
        esc(labels[v] || v) +
        "</option>"
    )
    .join("");
}

/**
 * Genera un único `<option>`.
 * @param {string|number} value Valor.
 * @param {string} label Etiqueta.
 * @param {string|number} sel Valor seleccionado.
 * @returns {string} HTML de la opción.
 */
export function option2(value, label, sel) {
  return (
    '<option value="' +
    esc(value) +
    '"' +
    (value === sel ? " selected" : "") +
    ">" +
    esc(label) +
    "</option>"
  );
}

/**
 * Fila de switch (checkbox estilizado) a ancho completo.
 * @param {string} id Id del input.
 * @param {string} label Etiqueta.
 * @param {boolean} checked Estado inicial.
 * @returns {string} HTML del switch.
 */
export function switchRow(id, label, checked) {
  return (
    '<label class="switch" style="margin:8px 0;grid-column:1/-1">' +
    '<input type="checkbox" id="' +
    id +
    '"' +
    (checked ? " checked" : "") +
    '><span class="switch-track"></span><span class="switch-label">' +
    esc(label) +
    "</span></label>"
  );
}

/**
 * Bloque "vacío" para listas sin resultados.
 * @param {string} msg Mensaje descriptivo.
 * @returns {string} HTML del estado vacío.
 */
export function emptyRow(msg) {
  return '<div class="empty"><strong>Nada por aquí</strong>' + esc(msg) + "</div>";
}

/**
 * Conmuta el estado de carga de un botón (spinner + disabled).
 * @param {HTMLButtonElement|null} btn Botón objetivo.
 * @param {boolean} on `true` para activar el estado de carga.
 * @returns {void}
 */
export function btnLoading(btn, on) {
  if (!btn) return;
  if (on) {
    btn.dataset.txt = btn.textContent;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span>';
  } else {
    btn.disabled = false;
    if (btn.dataset.txt) btn.textContent = btn.dataset.txt;
  }
}
