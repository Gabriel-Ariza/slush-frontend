/**
 * @module admin/inventory/mezcla-drawer
 * Drawer de Mezcla: ajuste de stock, formulario de datos y eliminación segura
 * (solo permitida con 0 ml y sin tanque activo).
 */
import { state, replaceMezcla, render } from "../config.js";
import { esc, num, nombreMezclaLimpio } from "../../../shared/formatters.js";
import { switchRow, btnLoading } from "../ui/primitives.js";
import { ajustarHtml, wireAjustar } from "./stock-adjust.js";
import { presentOrOpen, setDrawerTabHandler, closeDrawer } from "../ui/drawer.js";
import { toast } from "../ui/toast.js";
import { apiRequest, cargarMezclas } from "../api-client.js";

/**
 * HTML del pie del drawer en la pestaña de datos.
 * @param {boolean} esNuevo Si la mezcla es nueva.
 * @param {Object} mezcla Mezcla (para decidir si es eliminable).
 * @returns {string} HTML del pie.
 */
function footMezclaDatosHtml(esNuevo, mezcla) {
  let html = "";
  if (!esNuevo) {
    if (num(mezcla.stock_ml) <= 0 && !mezcla.en_tanque_activo) {
      html += '<button class="btn btn-danger" type="button" data-role="eliminar">Eliminar mezcla</button>';
    } else {
      html +=
        '<span class="muted" style="font-size:11.5px">Solo se elimina con 0 ml y sin tanque activo.</span>';
    }
  }
  html += '<span class="spacer"></span>';
  html +=
    '<button class="btn btn-primary" type="button" data-role="guardar">' +
    (esNuevo ? "Crear mezcla" : "Guardar cambios") +
    "</button>";
  return html;
}

/**
 * Pide confirmación y elimina (o archiva) la mezcla.
 * @param {Object} mezcla Mezcla a eliminar.
 * @param {HTMLElement} footEl Pie del drawer.
 * @param {Function} repintar Callback para repintar el drawer.
 * @returns {void}
 */
function eliminarMezcla(mezcla, footEl, repintar) {
  footEl.innerHTML =
    '<div class="confirm-box">¿Eliminar «' +
    esc(nombreMezclaLimpio(mezcla.nombre)) +
    "»?<small>Si tiene historial operativo se archivará para conservar los reportes.</small>" +
    '<div class="confirm-actions"><button class="btn btn-danger-solid btn-sm" type="button" data-role="confirmar">Sí, eliminar</button>' +
    '<button class="btn btn-ghost btn-sm" type="button" data-role="cancelar">Cancelar</button></div></div>';
  footEl.querySelector("[data-role='cancelar']").addEventListener("click", () => repintar());
  const confirmar = footEl.querySelector("[data-role='confirmar']");
  confirmar.addEventListener("click", async () => {
    btnLoading(confirmar, true);
    try {
      const res = await apiRequest("/api/v1/admin/mezclas/" + mezcla.id, { method: "DELETE" });
      const archivado = res.accion === "ARCHIVADO";
      toast(
        archivado ? "Mezcla archivada" : "Mezcla eliminada",
        res.mensaje,
        archivado ? "warn" : "ok"
      );
      await cargarMezclas();
      closeDrawer();
      render();
    } catch (err) {
      btnLoading(confirmar, false);
      toast("No se pudo eliminar", err.message, "error");
    }
  });
}

/**
 * Abre el drawer de una mezcla (crear con `null` o editar una existente).
 * @param {Object|null} mezcla Mezcla a editar o `null` para crear.
 * @returns {void}
 */
export function abrirDrawerMezcla(mezcla) {
  const esNuevo = !mezcla;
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
      titulo: esNuevo ? "Nueva mezcla" : nombreMezclaLimpio(mezcla.nombre),
      eyebrow: esNuevo ? "Crear mezcla" : "Mezcla de granizado",
      tabs,
      bodyHtml: tab === "ajustar" ? ajustarHtml(mezcla, "mezcla") : datosMezclaHtml(mezcla, esNuevo),
      footHtml:
        tab === "ajustar"
          ? '<button class="btn btn-primary" type="button" data-role="aplicar">Aplicar ajuste</button>'
          : footMezclaDatosHtml(esNuevo, mezcla),
      onMount: (bodyEl, footEl) => {
        if (tab === "ajustar") wireAjustar(bodyEl, footEl, "mezcla", mezcla);
        else wireDatosMezcla(bodyEl, footEl, mezcla, esNuevo, pintar);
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
 * HTML del formulario de datos/configuración de una mezcla.
 * @param {Object|null} mezcla Mezcla a editar o `null`.
 * @param {boolean} esNuevo Si es nueva.
 * @returns {string} HTML del formulario.
 */
function datosMezclaHtml(mezcla, esNuevo) {
  const m = mezcla || {};
  return (
    '<div class="form-grid">' +
    '<label class="field" style="grid-column:1/-1"><span class="field-label">Nombre</span>' +
    '<input id="f-nombre" type="text" maxlength="120" value="' +
    esc(m.nombre || "") +
    '"></label>' +
    '<label class="field"><span class="field-label">Proveedor</span>' +
    '<input id="f-proveedor" type="text" maxlength="100" value="' +
    esc(m.proveedor || "") +
    '"></label>' +
    '<label class="field"><span class="field-label">Color del sabor</span>' +
    '<input id="f-color" type="color" value="' +
    esc(m.color_hex || "#10B981") +
    '"></label>' +
    (esNuevo
      ? '<label class="field"><span class="field-label">Stock inicial (ml)</span><input id="f-stock" type="number" step="any" min="0" value="0"></label>'
      : "") +
    '<label class="field"><span class="field-label">Capacidad bolsa (ml)</span><input id="f-capacidad" type="number" step="any" min="1" value="' +
    esc(m.capacidad_bolsa_ml != null ? m.capacidad_bolsa_ml : 6000) +
    '"></label>' +
    '<label class="field"><span class="field-label">Stock mínimo (ml)</span><input id="f-min" type="number" step="any" min="0" value="' +
    esc(m.stock_minimo_ml != null ? m.stock_minimo_ml : 0) +
    '"></label>' +
    '<label class="field"><span class="field-label">Costo por ml</span><input id="f-costo" type="number" step="any" min="0" value="' +
    esc(m.costo_por_ml != null ? m.costo_por_ml : 0) +
    '"></label>' +
    '<label class="field"><span class="field-label">Graduación (%vol)</span><input id="f-graduacion" type="number" step="any" min="0" max="100" value="' +
    esc(m.graduacion_alcohol != null ? m.graduacion_alcohol : 0) +
    '"></label>' +
    '<label class="field" style="grid-column:1/-1"><span class="field-label">Licores (separados por coma)</span>' +
    '<input id="f-licores" type="text" placeholder="Vodka, Ron" value="' +
    esc((m.licores || []).join(", ")) +
    '"></label>' +
    "</div>" +
    '<div class="section-label">Estado</div><div class="form-grid">' +
    switchRow("f-activo", "Activa", m.activo !== false) +
    "</div>"
  );
}

/**
 * Conecta el formulario de datos de la mezcla (guardar y eliminar).
 * @param {HTMLElement} bodyEl Cuerpo del drawer.
 * @param {HTMLElement} footEl Pie del drawer.
 * @param {Object|null} mezcla Mezcla a editar o `null`.
 * @param {boolean} esNuevo Si es nueva.
 * @param {Function} repintar Callback para repintar el drawer.
 * @returns {void}
 */
function wireDatosMezcla(bodyEl, footEl, mezcla, esNuevo, repintar) {
  const btn = footEl.querySelector("[data-role='guardar']");
  btn.addEventListener("click", async () => {
    const nombre = bodyEl.querySelector("#f-nombre").value.trim();
    if (!nombre) {
      toast("Falta el nombre", "La mezcla necesita un nombre.", "warn");
      return;
    }
    const licores = bodyEl
      .querySelector("#f-licores")
      .value.split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const payload = {
      nombre: nombre,
      proveedor: bodyEl.querySelector("#f-proveedor").value.trim() || null,
      licores: licores,
      graduacion_alcohol: String(num(bodyEl.querySelector("#f-graduacion").value)),
      color_hex: bodyEl.querySelector("#f-color").value || "#10B981",
      capacidad_bolsa_ml: String(num(bodyEl.querySelector("#f-capacidad").value)),
      stock_minimo_ml: String(num(bodyEl.querySelector("#f-min").value)),
      costo_por_ml: String(num(bodyEl.querySelector("#f-costo").value)),
    };
    if (esNuevo) {
      payload.stock_ml = String(num(bodyEl.querySelector("#f-stock").value));
    } else {
      payload.activo = bodyEl.querySelector("#f-activo").checked;
    }
    btnLoading(btn, true);
    try {
      const u = esNuevo
        ? await apiRequest("/api/v1/admin/mezclas", { method: "POST", body: payload })
        : await apiRequest("/api/v1/admin/mezclas/" + mezcla.id, { method: "PATCH", body: payload });
      toast(esNuevo ? "Mezcla creada" : "Mezcla actualizada", nombreMezclaLimpio(u.nombre), "ok");
      if (esNuevo) state.mezclas.push(u);
      else replaceMezcla(u);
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
      eliminarMezcla(mezcla, footEl, repintar);
    });
  }
}
