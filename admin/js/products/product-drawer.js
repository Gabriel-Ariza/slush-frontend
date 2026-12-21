/**
 * @module admin/products/product-drawer
 * Drawer de Producto: vista previa TMA, editor de receta, datos y guardado/
 * eliminación. Incluye la pestaña "Analizar viabilidad".
 */
import { state, render } from "../config.js";
import { esc, num, fmtMoney, fmtVolumen, trimNum } from "../../../shared/formatters.js";
import { CAT_LABEL, UNIDAD_LABEL } from "../../../shared/inventory-rules.js";
import { switchRow, btnLoading } from "../ui/primitives.js";
import { presentOrOpen, setDrawerTabHandler, closeDrawer } from "../ui/drawer.js";
import { toast } from "../ui/toast.js";
import { apiRequest, cargarProductos, cargarInsumos, cargarMezclas } from "../api-client.js";
import { viabilidadHtml, wireViabilidad } from "./viability.js";

/**
 * Construye el borrador (draft) mutable de un producto para el editor.
 * @param {Object|null} p Producto a editar o `null` para crear.
 * @returns {Object} Borrador del producto.
 */
function draftFrom(p) {
  if (!p) {
    return {
      id: null,
      nombre: "",
      categoria: "COMPUESTO",
      precio_venta: 0,
      activo: true,
      descuenta_tanque: true,
      insumo_directo_id: null,
      orden_menu: null,
      receta: [
        {
          insumo_id: null,
          es_liquido_tanque: true,
          cantidad_requerida: 200,
          afecta_disponibilidad: true,
          es_removible: false,
        },
      ],
    };
  }
  return {
    id: p.id,
    nombre: p.nombre,
    categoria: p.categoria,
    precio_venta: num(p.precio_venta),
    activo: p.activo,
    descuenta_tanque: !!p.descuenta_tanque,
    insumo_directo_id: p.insumo_directo_id,
    orden_menu: p.orden_menu != null ? p.orden_menu : null,
    receta: (p.receta || []).map((r) => ({
      insumo_id: r.insumo_id,
      es_liquido_tanque: !!r.es_liquido_tanque,
      cantidad_requerida: num(r.cantidad_requerida),
      afecta_disponibilidad: r.afecta_disponibilidad !== false,
      es_removible: !!r.es_removible,
    })),
  };
}

/**
 * Obtiene la línea de líquido de tanque de la receta (o `null`).
 * @param {Object} draft Borrador del producto.
 * @returns {Object|null} Línea de líquido.
 */
function getLiquido(draft) {
  for (let i = 0; i < draft.receta.length; i++) {
    if (draft.receta[i].es_liquido_tanque) return draft.receta[i];
  }
  return null;
}

/**
 * Fija (o elimina) el líquido de tanque de la receta del borrador.
 * @param {Object} draft Borrador del producto.
 * @param {number|string} ml Mililitros de líquido (0 para quitar).
 * @returns {void}
 */
function setLiquido(draft, ml) {
  const cantidad = num(ml);
  const liq = getLiquido(draft);
  if (cantidad <= 0) {
    draft.receta = draft.receta.filter((r) => !r.es_liquido_tanque);
    return;
  }
  if (liq) {
    liq.cantidad_requerida = cantidad;
  } else {
    draft.receta.unshift({
      insumo_id: null,
      es_liquido_tanque: true,
      cantidad_requerida: cantidad,
      afecta_disponibilidad: true,
      es_removible: false,
    });
  }
}

/**
 * HTML de la tarjeta de vista previa en la TMA.
 * @param {Object} draft Borrador del producto.
 * @returns {string} HTML de la tarjeta.
 */
export function tmaCardHtml(draft) {
  const off = !draft.activo;
  const estado = off
    ? '<span class="pill pill--off">Pausado</span>'
    : '<span class="pill pill--ok">Visible en TMA</span>';
  return (
    '<div class="tma-card' +
    (off ? " is-off" : "") +
    '"><div class="tc-name">' +
    esc(draft.nombre || "Producto sin nombre") +
    '</div><div class="tc-price">' +
    fmtMoney(draft.precio_venta) +
    '</div><div class="tc-foot">' +
    estado +
    '<span class="muted" style="font-size:11px">' +
    esc(CAT_LABEL[draft.categoria] || draft.categoria) +
    "</span></div></div>"
  );
}

/**
 * Genera las `<option>` de insumos activos no usados en la receta.
 * @param {Object} draft Borrador del producto.
 * @returns {string} HTML de las opciones.
 */
function insumoOptions(draft) {
  const usados = {};
  draft.receta.forEach((r) => {
    if (r.insumo_id) usados[r.insumo_id] = true;
  });
  return state.insumos
    .filter((i) => i.activo && !usados[i.id])
    .map((i) => '<option value="' + i.id + '">' + esc(i.nombre) + "</option>")
    .join("");
}

/**
 * Genera las `<option>` de insumos activos para venta directa.
 * @param {number|string} sel Id del insumo seleccionado.
 * @returns {string} HTML de las opciones.
 */
function insumoDirectoOptions(sel) {
  let html = '<option value="">Selecciona un insumo…</option>';
  state.insumos
    .filter((i) => i.activo)
    .forEach((i) => {
      html +=
        '<option value="' + i.id + '"' + (i.id === sel ? " selected" : "") + ">" + esc(i.nombre) + "</option>";
    });
  return html;
}

/**
 * HTML del editor de receta (ingredientes por unidad) del producto.
 * @param {Object} draft Borrador del producto.
 * @returns {string} HTML del editor de receta.
 */
export function recetaEditorHtml(draft) {
  const insumoRows = [];
  draft.receta.forEach((r, i) => {
    if (!r.es_liquido_tanque) insumoRows.push({ r: r, i: i });
  });
  let html = '<div class="section-label">Receta (ingredientes por unidad)</div>';
  html += '<div class="receta">';
  html +=
    '<div class="receta-row receta-row--head"><div>Ingrediente</div><div>Cantidad</div><div class="col-afecta">Afecta</div><div></div><div></div></div>';
  if (!insumoRows.length) {
    html += '<div class="receta-empty">Sin insumos. Agrega el primero abajo.</div>';
  } else {
    html += insumoRows
      .map((item) => {
        const r = item.r;
        const ins = state.insumos.find((x) => x.id === r.insumo_id) || null;
        const nombre = ins ? ins.nombre : "Insumo #" + r.insumo_id;
        const unidad = ins ? UNIDAD_LABEL[ins.unidad_medida] || ins.unidad_medida : "";
        const stockTxt = ins
          ? ins.unidad_medida === "ML"
            ? fmtVolumen(ins.stock_actual)
            : trimNum(ins.stock_actual) + " " + (UNIDAD_LABEL[ins.unidad_medida] || "")
          : "—";
        return (
          '<div class="receta-row" data-rindex="' +
          item.i +
          '">' +
          '<div class="receta-name"><div class="nm">' +
          esc(nombre) +
          ' <span class="unit-tag">' +
          esc(unidad) +
          '</span></div><div class="mt">Stock: ' +
          esc(stockTxt) +
          "</div></div>" +
          '<div><input type="number" step="any" min="0" data-role="receta-cantidad" value="' +
          esc(r.cantidad_requerida) +
          '"></div>' +
          '<div class="col-afecta mini-toggle"><input type="checkbox" data-role="receta-afecta"' +
          (r.afecta_disponibilidad ? " checked" : "") +
          ' title="Cuenta para la disponibilidad"></div>' +
          '<div class="receta-actions"><button type="button" class="icon-btn" data-role="receta-quitar" title="Quitar">×</button></div>' +
          "<div></div></div>"
        );
      })
      .join("");
  }
  html += "</div>";
  html +=
    '<div class="add-insumo"><select id="add-insumo"><option value="">+ Añadir insumo…</option>' +
    insumoOptions(draft) +
    '</select><input id="add-cantidad" type="number" step="any" min="0" placeholder="Cant.">' +
    '<button class="btn btn-ghost btn-sm" type="button" data-role="add-insumo">Agregar</button></div>';
  return html;
}

/**
 * HTML del formulario de datos del producto (preview TMA, datos y receta).
 * @param {Object} draft Borrador del producto.
 * @returns {string} HTML del formulario.
 */
function productoFormHtml(draft) {
  const cat = draft.categoria;
  let html =
    '<div class="tma-preview"><div class="cap">Vista previa en la TMA</div><div id="tma-preview-card"></div></div>';
  html += '<div class="form-grid">';
  html +=
    '<label class="field" style="grid-column:1/-1"><span class="field-label">Nombre</span>' +
    '<input id="p-nombre" type="text" maxlength="100" value="' +
    esc(draft.nombre) +
    '"></label>';
  html +=
    '<label class="field"><span class="field-label">Categoría</span><select id="p-categoria">' +
    '<option value="COMPUESTO"' +
    (cat === "COMPUESTO" ? " selected" : "") +
    ">Compuesto</option>" +
    '<option value="DIRECTO"' +
    (cat === "DIRECTO" ? " selected" : "") +
    ">Venta directa</option>" +
    '<option value="ADICIONAL"' +
    (cat === "ADICIONAL" ? " selected" : "") +
    ">Adicional</option>" +
    "</select></label>";
  html +=
    '<label class="field"><span class="field-label">Precio de venta</span>' +
    '<input id="p-precio" type="number" step="any" min="0" value="' +
    esc(draft.precio_venta) +
    '"></label>';
  html +=
    '<label class="field"><span class="field-label">Orden en menú (opcional)</span>' +
    '<input id="p-orden" type="number" step="1" min="1" placeholder="Auto (por ventas)" value="' +
    esc(draft.orden_menu != null ? draft.orden_menu : "") +
    `"></label>`;
  html += "</div>";

  html +=
    '<div class="form-grid">' + switchRow("p-activo", "Activo (visible en la TMA)", draft.activo) + "</div>";

  if (cat === "DIRECTO") {
    html +=
      '<div class="form-grid"><label class="field" style="grid-column:1/-1"><span class="field-label">Insumo directo (stock exacto)</span><select id="p-insumo-directo">' +
      insumoDirectoOptions(draft.insumo_directo_id) +
      "</select></label></div>";
  } else {
    if (cat === "COMPUESTO") {
      html +=
        '<div class="form-grid">' +
        switchRow("p-descuenta", "Descuenta tanque (granizado)", draft.descuenta_tanque) +
        "</div>";
      if (draft.descuenta_tanque) {
        const liq = getLiquido(draft);
        html +=
          '<div class="form-grid"><label class="field" style="grid-column:1/-1"><span class="field-label">ml de granizado por unidad (líquido de tanque)</span>' +
          '<input id="p-ml" type="number" step="any" min="0" value="' +
          esc(liq ? liq.cantidad_requerida : 0) +
          '"></label></div>';
      }
    }
    html += recetaEditorHtml(draft);
  }
  return html;
}

/**
 * HTML del pie del drawer del producto (eliminar / guardar).
 * @param {boolean} esNuevo Si el producto es nuevo.
 * @returns {string} HTML del pie.
 */
function footProductoHtml(esNuevo) {
  let html = "";
  if (!esNuevo) {
    html += '<button class="btn btn-danger" type="button" data-role="eliminar">Eliminar producto</button>';
  }
  html += '<span class="spacer"></span>';
  html +=
    '<button class="btn btn-primary" type="button" data-role="guardar">' +
    (esNuevo ? "Crear producto" : "Guardar producto") +
    "</button>";
  return html;
}

/**
 * Abre el drawer de un producto (crear con `null` o editar uno existente).
 * @param {Object|null} p Producto a editar o `null` para crear.
 * @returns {void}
 */
export function abrirDrawerProducto(p) {
  const esNuevo = !p;
  const draft = draftFrom(p);
  let tab = "datos";

  /**
   * Repinta el contenido del drawer según la pestaña activa.
   * @returns {void}
   */
  function pintar() {
    const tabs = [
      { id: "datos", label: "Datos y receta", activo: tab === "datos" },
      { id: "viabilidad", label: "Analizar viabilidad", activo: tab === "viabilidad" },
    ];
    presentOrOpen({
      titulo: esNuevo ? "Nuevo producto" : draft.nombre || "Producto",
      eyebrow: esNuevo
        ? "Crear producto"
        : "Producto · " + (CAT_LABEL[draft.categoria] || draft.categoria),
      tabs,
      bodyHtml: tab === "viabilidad" ? viabilidadHtml(draft) : productoFormHtml(draft),
      footHtml: tab === "viabilidad" ? "" : footProductoHtml(esNuevo),
      onMount: (bodyEl, footEl) => {
        if (tab === "viabilidad") wireViabilidad(bodyEl, draft);
        else wireProducto(bodyEl, footEl, draft, esNuevo, pintar);
      },
    });
  }

  setDrawerTabHandler((t) => {
    tab = t;
    pintar();
  });
  pintar();
}

/**
 * Conecta el formulario del producto (preview, receta, guardar y eliminar).
 * @param {HTMLElement} bodyEl Cuerpo del drawer.
 * @param {HTMLElement} footEl Pie del drawer.
 * @param {Object} draft Borrador del producto.
 * @param {boolean} esNuevo Si es nuevo.
 * @param {Function} repintar Callback para repintar el drawer.
 * @returns {void}
 */
function wireProducto(bodyEl, footEl, draft, esNuevo, repintar) {
  /**
   * Repinta la tarjeta de vista previa TMA.
   * @returns {void}
   */
  function pintarPreview() {
    const card = bodyEl.querySelector("#tma-preview-card");
    if (card) card.innerHTML = tmaCardHtml(draft);
  }

  const nombreEl = bodyEl.querySelector("#p-nombre");
  const precioEl = bodyEl.querySelector("#p-precio");
  const activoEl = bodyEl.querySelector("#p-activo");
  const catEl = bodyEl.querySelector("#p-categoria");
  if (nombreEl) {
    nombreEl.addEventListener("input", () => {
      draft.nombre = nombreEl.value;
      pintarPreview();
    });
  }
  if (precioEl) {
    precioEl.addEventListener("input", () => {
      draft.precio_venta = num(precioEl.value);
      pintarPreview();
    });
  }
  const ordenEl = bodyEl.querySelector("#p-orden");
  if (ordenEl) {
    ordenEl.addEventListener("input", () => {
      const v = parseInt(ordenEl.value, 10);
      draft.orden_menu = Number.isFinite(v) && v >= 1 ? v : null;
    });
  }
  if (activoEl) {
    activoEl.addEventListener("change", () => {
      draft.activo = activoEl.checked;
      pintarPreview();
    });
  }
  if (catEl) {
    catEl.addEventListener("change", () => {
      draft.categoria = catEl.value;
      if (draft.categoria !== "COMPUESTO") {
        draft.receta = draft.receta.filter((r) => !r.es_liquido_tanque);
      } else if (draft.descuenta_tanque && !getLiquido(draft)) {
        setLiquido(draft, 200);
      }
      repintar();
    });
  }
  const descEl = bodyEl.querySelector("#p-descuenta");
  if (descEl) {
    descEl.addEventListener("change", () => {
      draft.descuenta_tanque = descEl.checked;
      if (draft.descuenta_tanque) {
        setLiquido(draft, 200);
      } else {
        draft.receta = draft.receta.filter((r) => !r.es_liquido_tanque);
      }
      repintar();
    });
  }
  const mlEl = bodyEl.querySelector("#p-ml");
  if (mlEl) {
    mlEl.addEventListener("input", () => {
      setLiquido(draft, mlEl.value);
    });
  }
  const insumoDirectoEl = bodyEl.querySelector("#p-insumo-directo");
  if (insumoDirectoEl) {
    insumoDirectoEl.addEventListener("change", () => {
      draft.insumo_directo_id = Number(insumoDirectoEl.value) || null;
    });
  }

  bodyEl.querySelectorAll(".receta-row[data-rindex]").forEach((row) => {
    const idx = Number(row.getAttribute("data-rindex"));
    const qty = row.querySelector('[data-role="receta-cantidad"]');
    const afecta = row.querySelector('[data-role="receta-afecta"]');
    const quitar = row.querySelector('[data-role="receta-quitar"]');
    if (qty) {
      qty.addEventListener("change", () => {
        draft.receta[idx].cantidad_requerida = num(qty.value);
      });
    }
    if (afecta) {
      afecta.addEventListener("change", () => {
        draft.receta[idx].afecta_disponibilidad = afecta.checked;
      });
    }
    if (quitar) {
      quitar.addEventListener("click", () => {
        draft.receta.splice(idx, 1);
        repintar();
      });
    }
  });
  const addSel = bodyEl.querySelector("#add-insumo");
  const addCant = bodyEl.querySelector("#add-cantidad");
  const addBtn = bodyEl.querySelector('[data-role="add-insumo"]');
  if (addBtn) {
    addBtn.addEventListener("click", () => {
      const id = Number(addSel.value);
      const cant = num(addCant.value);
      if (!id) {
        toast("Elige un insumo", "Selecciona el insumo a agregar.", "warn");
        return;
      }
      if (!(cant > 0)) {
        toast("Cantidad inválida", "La cantidad debe ser mayor a cero.", "warn");
        return;
      }
      draft.receta.push({
        insumo_id: id,
        es_liquido_tanque: false,
        cantidad_requerida: cant,
        afecta_disponibilidad: true,
        es_removible: false,
      });
      repintar();
    });
  }

  pintarPreview();

  const guardar = footEl.querySelector('[data-role="guardar"]');
  if (guardar) {
    guardar.addEventListener("click", () => {
      guardarProducto(draft, esNuevo, guardar);
    });
  }
  const eliminar = footEl.querySelector('[data-role="eliminar"]');
  if (eliminar) {
    eliminar.addEventListener("click", () => {
      eliminarProducto(draft, footEl, repintar);
    });
  }
}

/**
 * Valida y guarda el producto (crear o editar + sincronizar receta).
 * @param {Object} draft Borrador del producto.
 * @param {boolean} esNuevo Si es nuevo.
 * @param {HTMLButtonElement} btn Botón de guardado.
 * @returns {Promise<void>}
 */
async function guardarProducto(draft, esNuevo, btn) {
  if (!draft.nombre.trim()) {
    toast("Falta el nombre", "El producto necesita un nombre.", "warn");
    return;
  }
  if (draft.categoria === "DIRECTO" && !draft.insumo_directo_id) {
    toast("Falta el insumo", "Selecciona el insumo de la venta directa.", "warn");
    return;
  }
  const meta = {
    nombre: draft.nombre.trim(),
    categoria: draft.categoria,
    precio_venta: String(num(draft.precio_venta)),
    activo: !!draft.activo,
    descuenta_tanque: draft.categoria === "COMPUESTO" ? !!draft.descuenta_tanque : false,
    insumo_directo_id: draft.categoria === "DIRECTO" ? draft.insumo_directo_id : null,
    orden_menu: draft.orden_menu != null ? draft.orden_menu : null,
  };
  const receta = draft.receta.map((r) => ({
    insumo_id: r.es_liquido_tanque ? null : r.insumo_id,
    es_liquido_tanque: !!r.es_liquido_tanque,
    cantidad_requerida: String(num(r.cantidad_requerida)),
    afecta_disponibilidad: r.afecta_disponibilidad !== false,
    es_removible: !!r.es_removible,
  }));
  btnLoading(btn, true);
  try {
    let final;
    if (esNuevo) {
      final = await apiRequest("/api/v1/admin/productos", {
        method: "POST",
        body: { ...meta, receta: receta },
      });
    } else {
      final = await apiRequest("/api/v1/admin/productos/" + draft.id, { method: "PATCH", body: meta });
      // En edición se sincroniza la receta (los DIRECTO no tienen receta).
      if (draft.categoria !== "DIRECTO") {
        const recetaRes = await apiRequest("/api/v1/admin/productos/" + draft.id + "/receta", {
          method: "PUT",
          body: { receta: receta },
        });
        final = recetaRes || final;
      }
    }
    toast(esNuevo ? "Producto creado" : "Producto actualizado", final.nombre, "ok");
    await Promise.all([cargarProductos(), cargarInsumos(), cargarMezclas()]);
    closeDrawer();
    render();
  } catch (err) {
    btnLoading(btn, false);
    toast("No se pudo guardar", err.message, "error");
  }
}

/**
 * Pide confirmación y elimina (o archiva) el producto.
 * @param {Object} draft Borrador del producto.
 * @param {HTMLElement} footEl Pie del drawer.
 * @param {Function} repintar Callback para repintar el drawer.
 * @returns {void}
 */
function eliminarProducto(draft, footEl, repintar) {
  footEl.innerHTML =
    '<div class="confirm-box">¿Eliminar «' +
    esc(draft.nombre) +
    "»?<small>Si el producto tiene ventas históricas, se archivará (se conserva para los reportes).</small>" +
    '<div class="confirm-actions"><button class="btn btn-danger-solid btn-sm" type="button" data-role="confirmar">Sí, eliminar</button>' +
    '<button class="btn btn-ghost btn-sm" type="button" data-role="cancelar">Cancelar</button></div></div>';
  footEl.querySelector('[data-role="cancelar"]').addEventListener("click", () => repintar());
  const confirmar = footEl.querySelector('[data-role="confirmar"]');
  confirmar.addEventListener("click", async () => {
    btnLoading(confirmar, true);
    try {
      const res = await apiRequest("/api/v1/admin/productos/" + draft.id, { method: "DELETE" });
      const archivado = res.accion === "ARCHIVADO";
      toast(
        archivado ? "Producto archivado" : "Producto eliminado",
        res.mensaje,
        archivado ? "warn" : "ok"
      );
      await cargarProductos();
      closeDrawer();
      render();
    } catch (err) {
      btnLoading(confirmar, false);
      toast("No se pudo eliminar", err.message, "error");
    }
  });
}
