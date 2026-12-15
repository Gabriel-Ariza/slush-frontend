/**
 * @module admin/products/viability
 * Analizador de viabilidad financiera del drawer de producto (desglose de
 * costos, food cost, margen, ROI, multiplicador y precio sugerido).
 */
import { state, porId, mezclasActivas } from "../config.js";
import { esc, num, trimNum, fmtMoney, nombreMezclaLimpio } from "../../../shared/formatters.js";
import { UNIDAD_LABEL } from "../../../shared/inventory-rules.js";

/**
 * Costo por ml de la mezcla base (seleccionada o promedio de activas).
 * @param {string|number} mezclaSel Id de mezcla o "__promedio__".
 * @returns {number} Costo por ml.
 */
export function costoMezclaBase(mezclaSel) {
  if (mezclaSel && mezclaSel !== "__promedio__") {
    const m = porId(state.mezclas, Number(mezclaSel));
    return m ? num(m.costo_por_ml) : 0;
  }
  const activas = mezclasActivas();
  if (!activas.length) return 0;
  const suma = activas.reduce((a, m) => a + num(m.costo_por_ml), 0);
  return suma / activas.length;
}

/**
 * Genera las opciones del selector de mezcla base (promedio + activas).
 * @param {string|number} sel Mezcla seleccionada.
 * @returns {string} HTML de las opciones.
 */
function viabMezclaOptions(sel) {
  let html =
    '<option value="__promedio__"' +
    (sel === "__promedio__" ? " selected" : "") +
    ">Promedio de mezclas activas</option>";
  mezclasActivas().forEach((m) => {
    html +=
      '<option value="' +
      m.id +
      '"' +
      (String(sel) === String(m.id) ? " selected" : "") +
      ">" +
      esc(nombreMezclaLimpio(m.nombre)) +
      " · " +
      fmtMoney(m.costo_por_ml) +
      "/ml</option>";
  });
  return html;
}

/**
 * Tarjeta de una métrica financiera.
 * @param {string} label Etiqueta.
 * @param {string|number} value Valor.
 * @param {string|null} foot Pie opcional.
 * @param {string|null} tone Tono ("ok" | "warn" | "danger" | "accent" | "muted").
 * @returns {string} HTML de la métrica.
 */
function viabMetric(label, value, foot, tone) {
  return (
    '<div class="viab-metric' +
    (tone ? " viab-metric--" + tone : "") +
    '"><div class="viab-metric-label">' +
    esc(label) +
    '</div><div class="viab-metric-value">' +
    esc(value) +
    "</div>" +
    (foot ? '<div class="viab-metric-foot">' + esc(foot) + "</div>" : "") +
    "</div>"
  );
}

/**
 * Métrica de Food Cost con semáforo de salud (óptimo / aceptable / revisar).
 * @param {number} foodCost Food cost en porcentaje.
 * @returns {string} HTML de la métrica.
 */
function viabMetricFood(foodCost) {
  let salud, tone, pill;
  if (foodCost <= 30) {
    salud = "Óptimo";
    tone = "ok";
    pill = "ok";
  } else if (foodCost <= 40) {
    salud = "Aceptable";
    tone = "warn";
    pill = "alerta";
  } else {
    salud = "Revisar precio";
    tone = "danger";
    pill = "critico";
  }
  return (
    '<div class="viab-metric viab-metric--' +
    tone +
    '"><div class="viab-metric-label">Food Cost</div><div class="viab-metric-value">' +
    esc(trimNum(foodCost.toFixed(1))) +
    '%</div><div class="viab-metric-foot"><span class="pill pill--' +
    pill +
    '">' +
    esc(salud) +
    "</span></div></div>"
  );
}

/**
 * Desglose unitario de costos de un producto (líneas + COGS total).
 * @param {Object} draft Borrador del producto.
 * @param {number} costoBase Costo por ml de la mezcla base.
 * @returns {{lineas: Array<Object>, total: number}} Líneas y total.
 */
export function desgloseCostos(draft, costoBase) {
  const lineas = [];
  if (draft.categoria === "COMPUESTO") {
    (draft.receta || []).forEach((r) => {
      const cant = num(r.cantidad_requerida);
      if (r.es_liquido_tanque) {
        lineas.push({
          nombre: "Base de granizado",
          cantidad: cant,
          unidad: "ml",
          costoUnit: num(costoBase),
          subtotal: cant * num(costoBase),
        });
        return;
      }
      const ins = porId(state.insumos, r.insumo_id);
      if (!ins) return;
      const cu = num(ins.costo_promedio_unidad);
      lineas.push({
        nombre: ins.nombre,
        cantidad: cant,
        unidad: UNIDAD_LABEL[ins.unidad_medida] || ins.unidad_medida,
        costoUnit: cu,
        subtotal: cant * cu,
      });
    });
  } else {
    (draft.receta || []).forEach((r) => {
      if (r.es_liquido_tanque) return;
      const ins = porId(state.insumos, r.insumo_id);
      if (!ins) return;
      const cant = num(r.cantidad_requerida);
      const cu = num(ins.costo_promedio_unidad);
      lineas.push({
        nombre: ins.nombre,
        cantidad: cant,
        unidad: UNIDAD_LABEL[ins.unidad_medida] || ins.unidad_medida,
        costoUnit: cu,
        subtotal: cant * cu,
      });
    });
    const insumoId = draft.categoria === "DIRECTO" ? draft.insumo_directo_id : null;
    if (!lineas.length && insumoId) {
      const insD = porId(state.insumos, insumoId);
      if (insD) {
        const cu2 = num(insD.costo_promedio_unidad);
        lineas.push({
          nombre: insD.nombre,
          cantidad: 1,
          unidad: UNIDAD_LABEL[insD.unidad_medida] || insD.unidad_medida,
          costoUnit: cu2,
          subtotal: cu2,
        });
      }
    }
  }
  const total = lineas.reduce((a, l) => a + l.subtotal, 0);
  return { lineas: lineas, total: total };
}

/**
 * Cuerpo interno del analizador (desglose + métricas), repintable.
 * @param {Object} draft Borrador del producto.
 * @param {{precioSim?: string|number, mezclaId?: string|number}} [opts] Simulación.
 * @returns {string} HTML interno del analizador.
 */
function viabilidadInner(draft, opts = {}) {
  const sim =
    opts.precioSim != null && opts.precioSim !== "" ? num(opts.precioSim) : num(draft.precio_venta);
  const mezclaSel = opts.mezclaId != null ? opts.mezclaId : "__promedio__";
  const desg = desgloseCostos(draft, costoMezclaBase(mezclaSel));
  const cogs = desg.total;
  const margen = sim - cogs;
  const margenPct = sim > 0 ? (margen / sim) * 100 : 0;
  const roi = cogs > 0 ? (margen / cogs) * 100 : 0;
  const foodCost = sim > 0 ? (cogs / sim) * 100 : 0;
  const mult = cogs > 0 ? sim / cogs : 0;
  const precioSugerido = cogs > 0 ? cogs / 0.3 : 0;
  const ganancia100 = margen * 100;

  let html = "";
  html += '<div class="section-label first">Desglose unitario de costos</div>';
  if (draft.categoria === "COMPUESTO" && draft.descuenta_tanque) {
    html +=
      '<label class="field"><span class="field-label">Mezcla de referencia (base de granizado)</span><select id="viab-mezcla">' +
      viabMezclaOptions(mezclaSel) +
      "</select></label>";
  }
  if (!desg.lineas.length) {
    html +=
      '<div class="receta-empty">Sin costos registrados. Agrega insumos a la receta o vincula un insumo directo.</div>';
  } else {
    html += '<div class="viab-table">';
    html +=
      '<div class="viab-row viab-row--head"><div>Insumo</div><div class="r">Cantidad</div><div class="r">Costo unit.</div><div class="r">Subtotal</div><div class="r">%</div></div>';
    desg.lineas.forEach((l) => {
      const pct = cogs > 0 ? (l.subtotal / cogs) * 100 : 0;
      html +=
        '<div class="viab-row"><div class="viab-nm">' +
        esc(l.nombre) +
        '</div><div class="r">' +
        esc(trimNum(l.cantidad)) +
        " " +
        esc(l.unidad) +
        '</div><div class="r">' +
        fmtMoney(l.costoUnit) +
        '</div><div class="r">' +
        fmtMoney(l.subtotal) +
        '</div><div class="r">' +
        trimNum(pct.toFixed(1)) +
        "%</div></div>";
    });
    html +=
      '<div class="viab-row viab-row--total"><div>COGS unitario</div><div class="r"></div><div class="r"></div><div class="r">' +
      fmtMoney(cogs) +
      '</div><div class="r">100%</div></div>';
    html += "</div>";
  }

  html += '<div class="section-label">Métricas financieras</div>';
  html += '<div class="viab-metrics">';
  html += viabMetric("Costo (COGS)", fmtMoney(cogs), null, "muted");
  html += viabMetric("Precio de venta", fmtMoney(sim), null, null);
  html += viabMetric(
    "Margen bruto",
    fmtMoney(margen) + " · " + trimNum(margenPct.toFixed(1)) + "%",
    null,
    margen >= 0 ? "ok" : "danger"
  );
  html += viabMetric(
    "ROI / Markup",
    trimNum(roi.toFixed(1)) + "%",
    "Sobre el costo",
    roi >= 0 ? "ok" : "danger"
  );
  html += viabMetricFood(foodCost);
  html += viabMetric(
    "Multiplicador",
    mult > 0 ? trimNum(mult.toFixed(2)) + "×" : "—",
    "Precio / Costo",
    null
  );
  html += viabMetric("Precio sugerido", fmtMoney(precioSugerido), "Food cost 30%", "accent");
  html += viabMetric("Ganancia / 100 uds", fmtMoney(ganancia100), null, "ok");
  html += "</div>";
  return html;
}

/**
 * HTML completo de la pestaña "Analizar viabilidad" (simulador + raíz).
 * @param {Object} draft Borrador del producto.
 * @returns {string} HTML de la pestaña.
 */
export function viabilidadHtml(draft) {
  return (
    '<div class="form-grid"><label class="field"><span class="field-label">Simular precio de venta</span>' +
    '<input id="viab-precio" type="number" step="any" min="0" value="' +
    esc(num(draft.precio_venta)) +
    '"></label></div>' +
    '<div id="viab-root">' +
    viabilidadInner(draft, {}) +
    "</div>"
  );
}

/**
 * Conecta el simulador de precio y el selector de mezcla del analizador.
 * @param {HTMLElement} bodyEl Cuerpo del drawer.
 * @param {Object} draft Borrador del producto.
 * @returns {void}
 */
export function wireViabilidad(bodyEl, draft) {
  const root = bodyEl.querySelector("#viab-root");
  const precioEl = bodyEl.querySelector("#viab-precio");
  const estado = { precioSim: null, mezclaId: null };

  /**
   * Conecta el selector de mezcla base dentro de la raíz repintada.
   * @returns {void}
   */
  function wireRoot() {
    if (!root) return;
    const sel = root.querySelector("#viab-mezcla");
    if (sel) {
      sel.addEventListener("change", () => {
        estado.mezclaId = sel.value;
        repintar();
      });
    }
  }

  /**
   * Repinta el analizador con el estado de simulación actual.
   * @returns {void}
   */
  function repintar() {
    if (!root) return;
    root.innerHTML = viabilidadInner(draft, estado);
    wireRoot();
  }

  if (precioEl) {
    precioEl.addEventListener("input", () => {
      estado.precioSim = precioEl.value;
      repintar();
    });
  }
  wireRoot();
}
