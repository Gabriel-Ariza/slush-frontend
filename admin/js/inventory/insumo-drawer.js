/**
 * @module admin/inventory/insumo-drawer
 * Drawer de Insumo: ajuste de stock, formulario de datos/subcategoría y
 * eliminación segura con consulta previa del impacto en recetas/productos.
 */
import { state, replaceInsumo, render } from "../config.js";
import { esc, num } from "../../../shared/formatters.js";
import { SUBCATEGORIAS, TIPO_LABEL, UNIDAD_LABEL, subcatLabel } from "../../../shared/inventory-rules.js";
import { optionsHTML, switchRow, btnLoading } from "../ui/primitives.js";
import { ajustarHtml, wireAjustar } from "./stock-adjust.js";
import { presentOrOpen, setDrawerTabHandler, closeDrawer } from "../ui/drawer.js";
import { toast } from "../ui/toast.js";
import { apiRequest, cargarInsumos } from "../api-client.js";

/**
 * Indica si una subcategoría pertenece al set conocido de un tipo de insumo.
 * @param {string} tipo Tipo de insumo.
 * @param {string} valor Subcategoría.
 * @returns {boolean} `true` si es conocida.
 */
function subcatEsConocida(tipo, valor) {
  const lista = SUBCATEGORIAS[tipo] || [];
  return lista.indexOf(valor) !== -1;
}

/**
 * Genera las opciones del select de subcategoría (incluye "+ Otra personalizada").
 * @param {string} tipo Tipo de insumo.
 * @param {string} valor Subcategoría actual.
 * @returns {string} HTML de las opciones.
 */
function subcatSelectOptions(tipo, valor) {
  const lista = SUBCATEGORIAS[tipo] || [];
  const conocida = !!valor && subcatEsConocida(tipo, valor);
  let html = '<option value="">Sin subcategoría</option>';
  lista.forEach((s) => {
    html +=
      '<option value="' +
      esc(s) +
      '"' +
      (conocida && s === valor ? " selected" : "") +
      ">" +
      esc(subcatLabel(s)) +
      "</option>";
  });
  const esOtra = !!valor && !conocida;
  html += '<option value="__otra__"' + (esOtra ? " selected" : "") + ">+ Otra personalizada…</option>";
  return html;
}

/**
 * HTML del pie del drawer en la pestaña de datos.
 * @param {boolean} esNuevo Si el insumo es nuevo.
 * @returns {string} HTML del pie.
 */
function footInsumoDatosHtml(esNuevo) {
  let html = "";
  if (!esNuevo) {
    html += '<button class="btn btn-danger" type="button" data-role="eliminar">Eliminar insumo</button>';
  }
  html += '<span class="spacer"></span>';
  html +=
    '<button class="btn btn-primary" type="button" data-role="guardar">' +
    (esNuevo ? "Crear insumo" : "Guardar cambios") +
    "</button>";
  return html;
}

/**
 * Consulta el impacto del insumo y ejecuta la eliminación/archivado seguro.
 * @param {Object} insumo Insumo a eliminar.
 * @param {HTMLElement} footEl Pie del drawer.
 * @param {Function} repintar Callback para repintar el drawer.
 * @returns {void}
 */
function eliminarInsumo(insumo, footEl, repintar) {
  footEl.innerHTML = '<div class="confirm-note">Consultando el impacto…</div>';
  apiRequest("/api/v1/admin/insumos/" + insumo.id + "/impacto")
    .then((imp) => {
      const recetas = imp.recetas_afectadas || [];
      const directos = imp.productos_directos_afectados || [];
      const partes = [];
      if (recetas.length) {
        partes.push("<strong>Recetas:</strong> " + recetas.map(esc).join(", "));
      }
      if (directos.length) {
        partes.push(
          "<strong>Venta directa:</strong> " + directos.map(esc).join(", ") + " (se desactivarán)"
        );
      }
      const aviso = partes.length
        ? "<div>" + partes.join("<br>") + "</div>"
        : "<div>No está asociado a ninguna receta ni producto.</div>";
      const destino = imp.tiene_historial_contable
        ? "Tiene historial contable: se <strong>archivará</strong> (no se borra el kardex)."
        : "Se <strong>eliminará</strong> definitivamente del catálogo.";
      footEl.innerHTML =
        '<div class="confirm-box"><div>¿Eliminar «' +
        esc(insumo.nombre) +
        "»?</div>" +
        aviso +
        '<div style="margin-top:8px">' +
        destino +
        "</div>" +
        '<div class="confirm-actions">' +
        '<button class="btn btn-danger-solid btn-sm" type="button" data-role="confirmar">Sí, eliminar</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-role="cancelar">Cancelar</button>' +
        "</div></div>";
      footEl.querySelector("[data-role='cancelar']").addEventListener("click", () => repintar());
      const confirmar = footEl.querySelector("[data-role='confirmar']");
      confirmar.addEventListener("click", async () => {
        btnLoading(confirmar, true);
        try {
          const res = await apiRequest("/api/v1/admin/insumos/" + insumo.id, { method: "DELETE" });
          const archivado = res.accion === "ARCHIVADO";
          toast(
            archivado ? "Insumo archivado" : "Insumo eliminado",
            res.mensaje,
            archivado ? "warn" : "ok"
          );
          await cargarInsumos();
          closeDrawer();
          render();
        } catch (err) {
          btnLoading(confirmar, false);
          toast("No se pudo eliminar", err.message, "error");
        }
      });
    })
    .catch((err) => {
      repintar();
      toast("No se pudo consultar el impacto", err.message, "error");
    });
}

/**
 * Abre el drawer de un insumo (crear con `null` o editar uno existente).
 * @param {Object|null} insumo Insumo a editar o `null` para crear.
 * @returns {void}
 */
export function abrirDrawerInsumo(insumo) {
  const esNuevo = !insumo;
  let tab = esNuevo ? "datos" : "ajustar";

  /**
   * Repinta el contenido del drawer según la pestaña activa.
   * @returns {void}
   */
  function pintar() {
    const tabs = esNuevo
      ? []
      : [
          { id: "ajustar", label: "Ajustar cantidad", activo: tab === "ajustar" },
          { id: "datos", label: "Datos y configuración", activo: tab === "datos" },
        ];
    presentOrOpen({
      titulo: esNuevo ? "Nuevo insumo" : insumo.nombre,
      eyebrow: esNuevo
        ? "Crear insumo"
        : "Insumo · " + (TIPO_LABEL[insumo.tipo_insumo] || insumo.tipo_insumo),
      tabs,
      bodyHtml: tab === "ajustar" ? ajustarHtml(insumo, "insumo") : datosInsumoHtml(insumo, esNuevo),
      footHtml:
        tab === "ajustar"
          ? '<button class="btn btn-primary" type="button" data-role="aplicar">Aplicar ajuste</button>'
          : footInsumoDatosHtml(esNuevo),
      onMount: (bodyEl, footEl) => {
        if (tab === "ajustar") wireAjustar(bodyEl, footEl, "insumo", insumo);
        else wireDatosInsumo(bodyEl, footEl, insumo, esNuevo, pintar);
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
 * HTML del formulario de datos/configuración de un insumo.
 * @param {Object|null} insumo Insumo a editar o `null`.
 * @param {boolean} esNuevo Si es nuevo.
 * @returns {string} HTML del formulario.
 */
function datosInsumoHtml(insumo, esNuevo) {
  const i = insumo || {};
  return (
    '<div class="form-grid">' +
    '<label class="field" style="grid-column:1/-1"><span class="field-label">Nombre</span>' +
    '<input id="f-nombre" type="text" maxlength="120" value="' +
    esc(i.nombre || "") +
    '"></label>' +
    '<label class="field"><span class="field-label">Tipo</span><select id="f-tipo">' +
    optionsHTML(["MATERIA_PRIMA", "EMPAQUE", "VENTA_DIRECTA"], TIPO_LABEL, i.tipo_insumo || "MATERIA_PRIMA") +
    "</select></label>" +
    '<label class="field"><span class="field-label">Unidad de medida</span><select id="f-unidad">' +
    optionsHTML(["UNIDAD", "ML", "GR"], UNIDAD_LABEL, i.unidad_medida || "UNIDAD") +
    "</select></label>" +
    '<label class="field"><span class="field-label">Subcategoría</span>' +
    '<select id="f-subcategoria">' +
    subcatSelectOptions(i.tipo_insumo || "MATERIA_PRIMA", i.subcategoria || "") +
    "</select></label>" +
    '<label class="field" id="f-subcategoria-otra-field"' +
    (i.subcategoria && !subcatEsConocida(i.tipo_insumo || "MATERIA_PRIMA", i.subcategoria) ? "" : " hidden") +
    '><span class="field-label">Subcategoría personalizada</span>' +
    '<input id="f-subcategoria-otra" type="text" maxlength="40" value="' +
    esc(i.subcategoria || "") +
    '"></label>' +
    '<label class="field"><span class="field-label">Proveedor</span>' +
    '<input id="f-proveedor" type="text" maxlength="100" value="' +
    esc(i.proveedor || "") +
    '"></label>' +
    (esNuevo
      ? '<label class="field"><span class="field-label">Stock inicial</span><input id="f-stock-inicial" type="number" step="any" min="0" value="0"></label>'
      : "") +
    '<label class="field"><span class="field-label">Stock mínimo</span><input id="f-min" type="number" step="any" min="0" value="' +
    esc(i.stock_minimo != null ? i.stock_minimo : 0) +
    '"></label>' +
    '<label class="field"><span class="field-label">Costo unitario</span><input id="f-costo" type="number" step="any" min="0" value="' +
    esc(i.costo_promedio_unidad != null ? i.costo_promedio_unidad : 0) +
    '"></label>' +
    '<label class="field"><span class="field-label">Prioridad en Merma</span><input id="f-prioridad" type="number" step="1" min="0" value="' +
    esc(i.prioridad_merma != null ? i.prioridad_merma : 100) +
    '"></label>' +
    "</div>" +
    '<div class="section-label">Visibilidad</div><div class="form-grid">' +
    switchRow("f-visible", "Visible en Merma (TMA)", i.visible_en_merma !== false) +
    // `InsumoCrearRequest` usa extra="forbid": `activo` SOLO se envía en el PATCH.
    (esNuevo ? "" : switchRow("f-activo", "Activo", i.activo !== false)) +
    "</div>"
  );
}

/**
 * Conecta el formulario de datos del insumo (subcategoría, guardar y eliminar).
 * @param {HTMLElement} bodyEl Cuerpo del drawer.
 * @param {HTMLElement} footEl Pie del drawer.
 * @param {Object|null} insumo Insumo a editar o `null`.
 * @param {boolean} esNuevo Si es nuevo.
 * @param {Function} repintar Callback para repintar el drawer.
 * @returns {void}
 */
function wireDatosInsumo(bodyEl, footEl, insumo, esNuevo, repintar) {
  const btn = footEl.querySelector("[data-role='guardar']");
  const tipoEl = bodyEl.querySelector("#f-tipo");
  const subcatEl = bodyEl.querySelector("#f-subcategoria");
  const otraField = bodyEl.querySelector("#f-subcategoria-otra-field");
  const otraInput = bodyEl.querySelector("#f-subcategoria-otra");

  /**
   * Muestra u oculta el campo de subcategoría personalizada.
   * @returns {void}
   */
  function syncOtra() {
    if (!subcatEl || !otraField) return;
    const mostrar = subcatEl.value === "__otra__";
    otraField.hidden = !mostrar;
    if (mostrar && otraInput) otraInput.focus();
  }

  /**
   * Resuelve el valor de subcategoría a enviar (o personalizado).
   * @returns {string|null} Subcategoría o `null`.
   */
  function valorSubcategoria() {
    if (!subcatEl) return null;
    if (subcatEl.value === "__otra__") {
      const v = otraInput ? otraInput.value.trim() : "";
      return v || null;
    }
    return subcatEl.value || null;
  }

  if (tipoEl && subcatEl) {
    tipoEl.addEventListener("change", () => {
      subcatEl.innerHTML = subcatSelectOptions(tipoEl.value, "");
      syncOtra();
    });
  }
  if (subcatEl) subcatEl.addEventListener("change", syncOtra);
  syncOtra();

  btn.addEventListener("click", async () => {
    const nombre = bodyEl.querySelector("#f-nombre").value.trim();
    if (!nombre) {
      toast("Falta el nombre", "El insumo necesita un nombre.", "warn");
      return;
    }
    const payload = {
      nombre: nombre,
      tipo_insumo: tipoEl.value,
      unidad_medida: bodyEl.querySelector("#f-unidad").value,
      subcategoria: valorSubcategoria(),
      proveedor: bodyEl.querySelector("#f-proveedor").value.trim() || null,
      stock_minimo: String(num(bodyEl.querySelector("#f-min").value)),
      costo_promedio_unidad: String(num(bodyEl.querySelector("#f-costo").value)),
      prioridad_merma: parseInt(bodyEl.querySelector("#f-prioridad").value, 10) || 0,
      visible_en_merma: bodyEl.querySelector("#f-visible").checked,
    };
    if (esNuevo) {
      // Alta: `InsumoCrearRequest` usa extra="forbid" y NO acepta `activo`.
      payload.stock_actual = String(num(bodyEl.querySelector("#f-stock-inicial").value));
    } else {
      // Edición: el toggle existe y `activo` viaja en el PATCH.
      const activoEl = bodyEl.querySelector("#f-activo");
      if (activoEl) payload.activo = activoEl.checked;
    }
    btnLoading(btn, true);
    try {
      const u = esNuevo
        ? await apiRequest("/api/v1/admin/insumos", { method: "POST", body: payload })
        : await apiRequest("/api/v1/admin/insumos/" + insumo.id, { method: "PATCH", body: payload });
      toast(esNuevo ? "Insumo creado" : "Insumo actualizado", u.nombre, "ok");
      if (esNuevo) state.insumos.push(u);
      else replaceInsumo(u);
      closeDrawer();
      render();
    } catch (err) {
      btnLoading(btn, false);
      toast("No se pudo guardar", err.message, "error");
    }
  });

  const eliminar = footEl.querySelector("[data-role='eliminar']");
  if (eliminar) {
    eliminar.addEventListener("click", () => {
      eliminarInsumo(insumo, footEl, repintar);
    });
  }
}
