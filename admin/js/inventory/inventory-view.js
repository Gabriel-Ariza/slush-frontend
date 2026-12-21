/**
 * @module admin/inventory/inventory-view
 * Sección Inventario: KPIs (insumos y mezclas), filtros, tablas activas e
 * históricos (agotados / inactivos) y la proyección neta de 16 oz.
 */
import { state, mezclasActivas, nombreSede } from "../config.js";
import {
  esc,
  num,
  trimNum,
  fmtMoney,
  fmtVolumen,
  nombreMezclaLimpio,
  debounce,
} from "../../../shared/formatters.js";
import {
  subcatLabel,
  estadoStock,
  ESTADO_LABEL,
  ESTADO_CLASS,
  TIPO_LABEL,
  UNIDAD_LABEL,
} from "../../../shared/inventory-rules.js";
import {
  kpiHTML,
  kpiClearHTML,
  kpiSplitHTML,
  kpiInfoHTML,
  chipHTML,
  emptyRow,
  kpiFiltroActual,
  kpiFiltroActivo,
  KPI_FILTRO_LABEL,
} from "../ui/primitives.js";
import { $ } from "../dom.js";

/**
 * Indica si un insumo pasa el filtro activo de la pestaña Insumos. Solo pasan
 * insumos ACTIVOS con stock; los agotados y archivados van a los históricos.
 * @param {Object} i Insumo.
 * @returns {boolean} `true` si debe mostrarse en la lista principal.
 */
function insumoPasaFiltro(i) {
  if (!i.activo) return false;
  if (num(i.stock_actual) <= 0) return false;
  const v = state.invFiltro;
  const q = v.q.trim().toLowerCase();
  if (q) {
    const blob = (i.nombre + " " + (i.subcategoria || "") + " " + (i.proveedor || "")).toLowerCase();
    if (blob.indexOf(q) === -1) return false;
  }
  if (v.subcat && (i.subcategoria || "") !== v.subcat) return false;
  const e = i.estado;
  switch (v.pill) {
    case "empaques":
      return i.tipo_insumo === "EMPAQUE";
    case "materias":
      return i.tipo_insumo === "MATERIA_PRIMA";
    case "venta_directa":
      return i.tipo_insumo === "VENTA_DIRECTA";
    case "solo_alertas":
      return e === "ALERTA" || e === "CRITICO" || e === "AGOTADO";
    case "alerta":
      return e === "ALERTA";
    case "criticos":
      return e === "CRITICO" || e === "AGOTADO";
    default:
      return true;
  }
}

/**
 * Indica si un insumo coincide con la búsqueda por texto (para históricos).
 * @param {Object} i Insumo.
 * @returns {boolean} `true` si coincide.
 */
function insumoPasaBusqueda(i) {
  const q = state.invFiltro.q.trim().toLowerCase();
  if (!q) return true;
  const blob = (i.nombre + " " + (i.subcategoria || "") + " " + (i.proveedor || "")).toLowerCase();
  return blob.indexOf(q) !== -1;
}

/**
 * Clave de orden alfabético (A–Z) por nombre limpio de mezcla.
 * @param {Object} m Mezcla.
 * @returns {string} Nombre normalizado.
 */
function mezclaNombreOrden(m) {
  return nombreMezclaLimpio(m.nombre).toLowerCase();
}

/**
 * Comparador de mezclas por nombre limpio en español.
 * @param {Object} a Mezcla A.
 * @param {Object} b Mezcla B.
 * @returns {number} Resultado de `localeCompare`.
 */
function ordenarMezclas(a, b) {
  return mezclaNombreOrden(a).localeCompare(mezclaNombreOrden(b), "es");
}

/**
 * Indica si una mezcla coincide con la búsqueda por texto.
 * @param {Object} m Mezcla.
 * @param {string} q Consulta en minúsculas.
 * @returns {boolean} `true` si coincide.
 */
function mezclaPasaBusqueda(m, q) {
  if (!q) return true;
  return mezclaNombreOrden(m).indexOf(q) !== -1;
}

/**
 * Aplica el filtro de píldora activo de la pestaña Mezclas.
 * @param {Object} m Mezcla.
 * @returns {boolean} `true` si pasa el filtro.
 */
function mezclaPasaFiltroPill(m) {
  const p = state.mezFiltro.pill;
  if (p === "en_tanque") return !!m.en_tanque_activo;
  if (p === "bajo_stock")
    return num(m.stock_ml) <= num(m.stock_minimo_ml) && num(m.stock_ml) > 0;
  const est = estadoStock(m.stock_ml, m.stock_minimo_ml);
  if (p === "alerta") return est === "ALERTA";
  if (p === "criticos") return est === "CRITICO" || est === "AGOTADO";
  return true;
}

/**
 * Construye la fila HTML de un insumo.
 * @param {Object} i Insumo.
 * @returns {string} HTML de la fila.
 */
function insumoRowHTML(i) {
  let badges = "";
  if (i.subcategoria) badges += '<span class="badge">' + esc(subcatLabel(i.subcategoria)) + "</span>";
  if (!i.visible_en_merma) badges += '<span class="badge badge--off">Oculto en Merma</span>';
  if (!i.activo) badges += '<span class="badge badge--off">Inactivo</span>';
  const unit = UNIDAD_LABEL[i.unidad_medida] || i.unidad_medida;
  const sub =
    esc(i.proveedor || "Sin proveedor") +
    (i.prioridad_merma != null ? " · prioridad " + esc(i.prioridad_merma) : "");
  return (
    '<div class="row grid-insumo' +
    (i.activo ? "" : " is-dim") +
    '" data-action="open-insumo" data-id="' +
    i.id +
    '">' +
    '<div class="cell-main"><div class="cell-title"><span class="name">' +
    esc(i.nombre) +
    "</span>" +
    badges +
    '</div><div class="cell-sub">' +
    sub +
    "</div></div>" +
    '<div class="cell-num col-hide-md">' +
    esc(TIPO_LABEL[i.tipo_insumo] || i.tipo_insumo) +
    "</div>" +
    '<div><span class="pill ' +
    (ESTADO_CLASS[i.estado] || "") +
    '">' +
    trimNum(i.stock_actual) +
    " " +
    esc(unit) +
    " · " +
    esc(ESTADO_LABEL[i.estado] || i.estado) +
    "</span></div>" +
    '<div class="cell-num col-hide-sm">' +
    trimNum(i.stock_minimo) +
    "</div>" +
    '<div class="cell-num col-hide-md">' +
    fmtMoney(i.costo_promedio_unidad) +
    "</div>" +
    '<div class="chev">›</div>' +
    "</div>"
  );
}

/**
 * Construye la fila HTML de una mezcla.
 * @param {Object} m Mezcla.
 * @returns {string} HTML de la fila.
 */
function mezclaRowHTML(m) {
  const color = m.color_hex || "#10B981";
  let badges = "";
  if (m.en_tanque_activo) badges += '<span class="badge badge--warn">En tanque</span>';
  if (m.es_combinada) badges += '<span class="badge">Combinada</span>';
  if (m.archivada) badges += '<span class="badge badge--off">Archivada</span>';
  if (!m.activo) badges += '<span class="badge badge--off">Inactiva</span>';
  // Semáforo UNIFICADO con insumos (`estado_stock` del backend).
  const estado = estadoStock(m.stock_ml, m.stock_minimo_ml);
  return (
    '<div class="row grid-mezcla" data-action="open-mezcla" data-id="' +
    m.id +
    '">' +
    '<div class="cell-main"><div class="cell-title"><span class="dot dot--lg" style="background:' +
    esc(color) +
    '"></span><span class="name">' +
    esc(nombreMezclaLimpio(m.nombre)) +
    "</span>" +
    badges +
    '</div><div class="cell-sub">' +
    esc((m.licores || []).join(" · ") || "Sin licores") +
    "</div></div>" +
    '<div class="cell-num col-hide-md">' +
    esc(fmtVolumen(m.capacidad_bolsa_ml)) +
    "</div>" +
    '<div><span class="pill ' +
    (ESTADO_CLASS[estado] || "") +
    '">' +
    fmtVolumen(m.stock_ml) +
    " · " +
    esc(ESTADO_LABEL[estado] || estado) +
    "</span></div>" +
    '<div class="cell-num col-hide-sm">' +
    fmtMoney(m.costo_por_ml) +
    "/ml</div>" +
    '<div class="chev">›</div>' +
    "</div>"
  );
}

const LIST_HEAD_INSUMO =
  '<div class="list-head grid-insumo"><div>Insumo</div><div class="col-hide-md">Tipo</div><div>Stock</div><div class="col-hide-sm">Mínimo</div><div class="col-hide-md">Costo unit.</div><div></div></div>';
const LIST_HEAD_MEZCLA =
  '<div class="list-head grid-mezcla"><div>Mezcla</div><div class="col-hide-md">Presentación</div><div>Stock</div><div class="col-hide-sm">Costo/ml</div><div></div></div>';

/**
 * Pinta la lista principal (insumos o mezclas) y sus históricos en `#list-region`.
 * @returns {void}
 */
export function renderInvList() {
  const region = $("#list-region");
  if (!region) return;
  let html = "";
  if (state.invTab === "insumos") {
    const items = state.insumos.filter(insumoPasaFiltro);
    // Chip removible del filtro de KPI activo (En alerta / Críticos).
    if (kpiFiltroActivo()) {
      html +=
        '<div style="margin-bottom:10px"><button type="button" class="chip chip--filter" data-action="clear-kpi">Filtro activo: ' +
        esc(KPI_FILTRO_LABEL[kpiFiltroActual()] || "estado") +
        " ×</button></div>";
    }
    html += '<div class="list">';
    html += LIST_HEAD_INSUMO;
    html += items.length
      ? items.map(insumoRowHTML).join("")
      : emptyRow("Ajusta el filtro o crea uno nuevo.");
    html += "</div>";

    // Desplegable histórico de insumos AGOTADOS (activos con 0 de stock).
    const agotados = state.insumos
      .filter((i) => i.activo && num(i.stock_actual) <= 0 && insumoPasaBusqueda(i))
      .sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), "es"));
    if (agotados.length) {
      html +=
        '<details class="hist"><summary>Histórico · Insumos agotados (' +
        agotados.length +
        ')</summary><div class="list">' +
        LIST_HEAD_INSUMO +
        agotados.map(insumoRowHTML).join("") +
        "</div></details>";
    }

    // Desplegable discreto con los insumos archivados (`activo = false`).
    const inactivos = state.insumos
      .filter((i) => !i.activo && insumoPasaBusqueda(i))
      .sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), "es"));
    if (inactivos.length) {
      html +=
        '<details class="hist"><summary>Inactivos · Archivados (' +
        inactivos.length +
        ')</summary><div class="list">' +
        LIST_HEAD_INSUMO +
        inactivos.map(insumoRowHTML).join("") +
        "</div></details>";
    }
  } else {
    html += renderMezclasHTML();
  }
  region.innerHTML = html;
  syncInvActive();
}

/**
 * Construye el HTML completo de la pestaña Mezclas (disponibles + histórico).
 * @returns {string} HTML de la lista de mezclas.
 */
function renderMezclasHTML() {
  const q = state.mezFiltro.q.trim().toLowerCase();
  const todas = state.mezclas.slice();
  // Tabla principal: SOLO mezclas disponibles (`stock_ml > 0`), orden A–Z.
  const disponibles = todas
    .filter((m) => m.activo && num(m.stock_ml) > 0 && mezclaPasaBusqueda(m, q) && mezclaPasaFiltroPill(m))
    .sort(ordenarMezclas);
  // Histórico: mezclas ACTIVAS agotadas (`stock_ml <= 0`), orden A–Z.
  const agotadas = todas
    .filter((m) => m.activo && num(m.stock_ml) <= 0 && mezclaPasaBusqueda(m, q))
    .sort(ordenarMezclas);

  let html = "";
  if (kpiFiltroActivo()) {
    html +=
      '<div style="margin-bottom:10px"><button type="button" class="chip chip--filter" data-action="clear-kpi">Filtro activo: ' +
      esc(KPI_FILTRO_LABEL[kpiFiltroActual()] || "estado") +
      " ×</button></div>";
  }
  html += '<div class="list">';
  html += LIST_HEAD_MEZCLA;
  html += disponibles.length
    ? disponibles.map(mezclaRowHTML).join("")
    : emptyRow("No hay mezclas disponibles con ese criterio.");
  html += "</div>";

  if (agotadas.length) {
    html +=
      '<details class="hist"><summary>Histórico · Mezclas agotadas (' +
      agotadas.length +
      ')</summary><div class="list">' +
      agotadas.map(mezclaRowHTML).join("") +
      "</div></details>";
  }
  return html;
}

/**
 * Sincroniza el estado visual de chips y KPIs con los filtros del estado.
 * @returns {void}
 */
function syncInvActive() {
  document.querySelectorAll(".chip[data-invpill]").forEach((c) => {
    c.classList.toggle("is-active", c.getAttribute("data-invpill") === state.invFiltro.pill);
  });
  document.querySelectorAll(".chip[data-mezpill]").forEach((c) => {
    c.classList.toggle("is-active", c.getAttribute("data-mezpill") === state.mezFiltro.pill);
  });
  document.querySelectorAll(".kpi[data-filter]").forEach((k) => {
    k.classList.toggle("is-active", k.getAttribute("data-filter") === kpiFiltroActual());
  });
  document.querySelectorAll('.kpi[data-action="kpi-clear"]').forEach((k) => {
    const p = kpiFiltroActual();
    k.classList.toggle("is-active", !p || p === "todos" || p === "todas");
  });
}

/**
 * Genera las `<option>` de subcategoría disponibles en los insumos cargados.
 * @param {string} sel Subcategoría seleccionada.
 * @returns {string} HTML de las opciones.
 */
function subcatOptions(sel) {
  const set = {};
  state.insumos.forEach((i) => {
    if (i.subcategoria) set[i.subcategoria] = true;
  });
  let html = '<option value="">Todas las subcategorías</option>';
  Object.keys(set)
    .sort()
    .forEach((s) => {
      html +=
        '<option value="' +
        esc(s) +
        '"' +
        (sel === s ? " selected" : "") +
        ">" +
        esc(subcatLabel(s)) +
        "</option>";
    });
  return html;
}

/**
 * Busca el producto compuesto de 16 oz (base de la proyección neta).
 * @returns {Object|null} Producto "…16oz…" (o con receta líquida de 473 ml) o `null`.
 */
export function producto16oz() {
  // 1) Preferencia: un COMPUESTO cuyo nombre mencione "16oz"/"16 oz" (tolera el typo "160z").
  const porNombre = state.productos.find(
    (p) => p.categoria === "COMPUESTO" && /16\s*[o0]z/i.test(String(p.nombre || ""))
  );
  if (porNombre) return porNombre;
  // 2) Respaldo: primer COMPUESTO activo cuya receta líquida sea de 473 ml (16 oz).
  return (
    state.productos.find(
      (p) =>
        p.categoria === "COMPUESTO" &&
        p.activo !== false &&
        (p.receta || []).some(
          (r) => r.es_liquido_tanque && Math.round(num(r.cantidad_requerida)) === 473
        )
    ) || null
  );
}

/**
 * Costo de los insumos de la receta excluyendo el líquido de tanque.
 * @param {Object} p Producto.
 * @returns {number} Costo de insumos sin líquido.
 */
export function costoInsumosSinLiquido(p) {
  if (!p || !p.receta) return 0;
  return p.receta.reduce((a, r) => {
    if (r.es_liquido_tanque) return a;
    const ins = state.insumos.find((x) => x.id === r.insumo_id);
    if (!ins) return a;
    return a + num(r.cantidad_requerida) * num(ins.costo_promedio_unidad);
  }, 0);
}

/**
 * Proyección neta de granizados de 16 oz a partir del volumen de mezclas.
 * @param {number} totalMl Volumen total disponible en ml.
 * @returns {{cantidad:number, ml16oz:number, precio:number, costoSinLiquido:number, netoPorVaso:number, neto:number, sinInsumos:boolean, nota:string}}
 *   Métricas de la proyección (base 473 ml si no hay receta de 16 oz).
 */
export function proyeccion16oz(totalMl) {
  const p = producto16oz();
  let ml16 = 473;
  if (p) {
    let liq = 0;
    (p.receta || []).forEach((r) => {
      if (r.es_liquido_tanque) liq += num(r.cantidad_requerida);
    });
    if (liq > 0) ml16 = liq;
  }
  const cantidad = Math.floor(num(totalMl) / ml16);
  const precio = p ? num(p.precio_venta) : 0;
  const costoSinLiquido = costoInsumosSinLiquido(p);
  // Sin insumos no líquidos el neto por vaso sigue siendo el precio (no cae a $0).
  const netoPorVaso = Math.max(0, precio - costoSinLiquido);
  const sinInsumos = !!p && !(p.receta || []).some((r) => !r.es_liquido_tanque);
  return {
    cantidad,
    ml16oz: ml16,
    precio,
    costoSinLiquido,
    netoPorVaso,
    neto: cantidad * netoPorVaso,
    sinInsumos,
    nota: sinInsumos ? "Sin insumos cargados en receta 16oz" : "",
  };
}

/**
 * KPIs de la pestaña Insumos (independientes de los de Mezclas).
 * @returns {string} HTML de las tarjetas KPI.
 */
export function kpisInsumosHTML() {
  const activos = state.insumos.filter((i) => i.activo);
  const conStock = activos.filter((i) => num(i.stock_actual) > 0);
  const agotados = activos.filter((i) => num(i.stock_actual) <= 0);
  const enAlerta = activos.filter((i) => i.estado === "ALERTA").length;
  const criticos = activos.filter((i) => num(i.stock_actual) > 0 && i.estado === "CRITICO").length;
  const valor = activos.reduce((a, i) => a + num(i.stock_actual) * num(i.costo_promedio_unidad), 0);
  return (
    kpiClearHTML(
      "Total insumos",
      activos.length,
      conStock.length + " con stock · " + agotados.length + " agotados"
    ) +
    kpiHTML("En alerta", enAlerta, "Insumos ±25 % del mínimo", "warn", "alerta") +
    kpiSplitHTML("Críticos / Agotados", criticos, agotados.length, "Críticos - Agotados", "criticos") +
    kpiHTML("Valor inventario", fmtMoney(valor), activos.length + " insumos activos", null)
  );
}

/**
 * KPIs de la pestaña Mezclas (proyección neta de 16 oz incluida).
 * @returns {string} HTML de las tarjetas KPI.
 */
export function kpisMezclasHTML() {
  const activas = mezclasActivas();
  const totalMl = activas.reduce((a, m) => a + num(m.stock_ml), 0);
  const valor = activas.reduce((a, m) => a + num(m.stock_ml) * num(m.costo_por_ml), 0);
  const bolsas = Math.floor(totalMl / 6000);
  const enAlerta = activas.filter(
    (m) => estadoStock(m.stock_ml, m.stock_minimo_ml) === "ALERTA"
  ).length;
  const criticos = activas.filter(
    (m) => num(m.stock_ml) > 0 && estadoStock(m.stock_ml, m.stock_minimo_ml) === "CRITICO"
  ).length;
  const agotadas = activas.filter((m) => num(m.stock_ml) <= 0).length;
  const litros = Math.floor(totalMl / 1000);
  const proy = proyeccion16oz(totalMl);
  const title =
    "Base " +
    trimNum(proy.ml16oz) +
    " ml/granizado 16oz · Precio " +
    fmtMoney(proy.precio) +
    " − insumos sin líquido " +
    fmtMoney(proy.costoSinLiquido) +
    " = " +
    fmtMoney(proy.netoPorVaso) +
    " neto × " +
    proy.cantidad +
    " unidades." +
    (proy.nota ? " · " + proy.nota : "");
  return (
    kpiClearHTML("Total bolsas", bolsas, fmtMoney(valor) + " en inventario") +
    kpiHTML("En alerta", enAlerta, "Mezclas ±25 % del mínimo", "warn", "alerta") +
    kpiSplitHTML("Críticos / Agotados", criticos, agotadas, "Críticos - Agotados", "criticos") +
    kpiInfoHTML("Volumen en mezclas", litros + "L", [
      "~" + proy.cantidad + " granizados 16oz",
      "Neto est. " + fmtMoney(proy.neto),
    ], title)
  );
}

/**
 * Renderiza la sección Inventario completa (cabecera, KPIs, toolbar, filtros).
 * @returns {void}
 */
export function renderInventario() {
  const esInsumos = state.invTab === "insumos";
  const content = $("#content");
  if (!content) return;

  let html = "";
  html +=
    '<div class="section-head"><div><h1>Inventario</h1><div class="section-sub">' +
    '<span class="pill pill--accent">' +
    esc(nombreSede()) +
    "</span><span>" +
    state.insumos.length +
    " insumos · " +
    state.mezclas.length +
    " mezclas</span></div></div>" +
    '<div class="section-actions">' +
    '<button class="btn btn-ghost" type="button" data-action="refresh">↻ Actualizar</button>' +
    '<button class="btn btn-primary" type="button" data-action="new-inv">' +
    (esInsumos ? "+ Nuevo insumo" : "+ Nueva mezcla") +
    "</button></div></div>";

  html += '<div class="kpis">' + (esInsumos ? kpisInsumosHTML() : kpisMezclasHTML()) + "</div>";

  html +=
    '<div class="toolbar"><div class="segmented">' +
    '<button type="button" data-action="inv-tab" data-tab="insumos" class="' +
    (esInsumos ? "is-active" : "") +
    '">Insumos</button>' +
    '<button type="button" data-action="inv-tab" data-tab="mezclas" class="' +
    (!esInsumos ? "is-active" : "") +
    '">Mezclas de granizado</button>' +
    "</div></div>";

  if (esInsumos) {
    html +=
      '<div class="filterbar">' +
      '<div class="search"><input id="inv-search" type="search" placeholder="Buscar insumo…" value="' +
      esc(state.invFiltro.q) +
      '"></div>' +
      '<div class="chips">' +
      chipHTML("todos", "Todos", state.invFiltro.pill) +
      chipHTML("empaques", "Empaques", state.invFiltro.pill) +
      chipHTML("materias", "Materias Primas", state.invFiltro.pill) +
      chipHTML("venta_directa", "Venta Directa", state.invFiltro.pill) +
      chipHTML("solo_alertas", "Solo alertas", state.invFiltro.pill) +
      "</div>" +
      '<div class="filter-right"><select id="inv-subcat">' +
      subcatOptions(state.invFiltro.subcat) +
      "</select></div></div>";
  } else {
    html +=
      '<div class="filterbar">' +
      '<div class="search"><input id="mez-search" type="search" placeholder="Buscar mezcla…" value="' +
      esc(state.mezFiltro.q) +
      '"></div>' +
      '<div class="chips">' +
      chipHTML("todas", "Todas", state.mezFiltro.pill, "mez") +
      chipHTML("en_tanque", "En tanque activo", state.mezFiltro.pill, "mez") +
      chipHTML("bajo_stock", "Bajo stock", state.mezFiltro.pill, "mez") +
      "</div></div>";
  }

  html += '<div id="list-region"></div>';
  content.innerHTML = html;

  const search = $("#inv-search") || $("#mez-search");
  if (search) {
    const campo = search.id === "inv-search" ? state.invFiltro : state.mezFiltro;
    search.addEventListener(
      "input",
      debounce(() => {
        campo.q = search.value;
        renderInvList();
      }, 120)
    );
  }
  const subcatSel = $("#inv-subcat");
  if (subcatSel) {
    subcatSel.addEventListener("change", () => {
      state.invFiltro.subcat = subcatSel.value;
      renderInvList();
    });
  }

  renderInvList();
}
