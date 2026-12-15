/**
 * @module admin/inventory/stock-adjust
 * Pestaña "Ajustar cantidad" del drawer, compartida por insumos y mezclas.
 * Permite fijar un conteo real o aplicar una diferencia (delta) con motivo.
 */
import { render, replaceInsumo, replaceMezcla } from "../config.js";
import { esc, num, trimNum, fmtVolumen } from "../../../shared/formatters.js";
import { UNIDAD_LABEL } from "../../../shared/inventory-rules.js";
import { btnLoading } from "../ui/primitives.js";
import { apiRequest } from "../api-client.js";
import { closeDrawer } from "../ui/drawer.js";
import { toast } from "../ui/toast.js";
import { $$ } from "../dom.js";

/**
 * Construye el HTML del formulario de ajuste de stock.
 * @param {Object} entidad Insumo o mezcla.
 * @param {"insumo"|"mezcla"} tipo Tipo de entidad.
 * @returns {string} HTML del formulario.
 */
export function ajustarHtml(entidad, tipo) {
  const esMezcla = tipo === "mezcla";
  const actual = esMezcla ? num(entidad.stock_ml) : num(entidad.stock_actual);
  const unit = esMezcla ? "ml" : UNIDAD_LABEL[entidad.unidad_medida] || entidad.unidad_medida;
  const stockTxt = esMezcla ? fmtVolumen(actual) : trimNum(actual) + " " + unit;
  return (
    '<div class="stock-hero"><div class="stock-label">Stock actual</div><div class="stock-value">' +
    esc(stockTxt) +
    "</div></div>" +
    '<div class="mode-toggle">' +
    '<button type="button" class="mode-opt is-active" data-mod="nuevo"><strong>Fijar conteo real</strong><span>Reemplaza el saldo</span></button>' +
    '<button type="button" class="mode-opt" data-mod="delta"><strong>Sumar / Restar</strong><span>Ajusta por diferencia</span></button>' +
    "</div>" +
    '<label class="field"><span class="field-label" id="aj-label">Nuevo conteo real (' +
    esc(unit) +
    ')</span><input id="aj-valor" type="number" step="any" min="0" placeholder="0" value=""></label>' +
    '<div class="preview-line" id="aj-preview"><span class="label">Saldo resultante</span><span class="value">' +
    esc(esMezcla ? fmtVolumen(actual) : trimNum(actual)) +
    "</span></div>" +
    '<label class="field"><span class="field-label">Motivo (obligatorio)</span>' +
    '<input id="aj-motivo" type="text" maxlength="120" placeholder="Ej. Conteo físico de cierre"></label>' +
    '<div class="quick-chips">' +
    ["Conteo físico", "Compra / Ingreso", "Corrección", "Merma"]
      .map((m) => '<button type="button" class="chip" data-motivo="' + esc(m) + '">' + esc(m) + "</button>")
      .join("") +
    "</div>"
  );
}

/**
 * Conecta el formulario de ajuste y envía el movimiento a la API.
 * @param {HTMLElement} bodyEl Contenedor del cuerpo del drawer.
 * @param {HTMLElement} footEl Contenedor del pie del drawer.
 * @param {"insumo"|"mezcla"} tipo Tipo de entidad.
 * @param {Object} entidad Insumo o mezcla.
 * @returns {void}
 */
export function wireAjustar(bodyEl, footEl, tipo, entidad) {
  const esMezcla = tipo === "mezcla";
  const actual = esMezcla ? num(entidad.stock_ml) : num(entidad.stock_actual);
  const unit = esMezcla ? "ml" : UNIDAD_LABEL[entidad.unidad_medida] || entidad.unidad_medida;
  let modo = "nuevo";
  const valor = bodyEl.querySelector("#aj-valor");
  const preview = bodyEl.querySelector("#aj-preview");
  const label = bodyEl.querySelector("#aj-label");
  const motivo = bodyEl.querySelector("#aj-motivo");
  const previewVal = preview.querySelector(".value");

  /**
   * Calcula el saldo resultante según el modo activo.
   * @returns {number} Saldo resultante.
   */
  function calc() {
    if (valor.value === "") return actual;
    return modo === "nuevo" ? num(valor.value) : actual + num(valor.value);
  }

  /**
   * Refresca la previsualización del saldo resultante.
   * @returns {void}
   */
  function renderPreview() {
    const nuevo = calc();
    preview.classList.toggle("is-neg", nuevo < 0);
    previewVal.textContent = esMezcla ? fmtVolumen(nuevo) : trimNum(nuevo) + " " + unit;
  }

  $$(".mode-opt", bodyEl).forEach((b) => {
    b.addEventListener("click", () => {
      modo = b.getAttribute("data-mod");
      $$(".mode-opt", bodyEl).forEach((x) => {
        x.classList.toggle("is-active", x === b);
      });
      label.textContent = (modo === "nuevo" ? "Nuevo conteo real" : "Diferencia (+/-)") + " (" + unit + ")";
      valor.min = modo === "nuevo" ? "0" : "";
      valor.value = "";
      renderPreview();
    });
  });
  valor.addEventListener("input", renderPreview);
  $$(".chip[data-motivo]", bodyEl).forEach((c) => {
    c.addEventListener("click", () => {
      motivo.value = c.getAttribute("data-motivo");
      motivo.focus();
    });
  });

  const aplicar = footEl.querySelector("[data-role='aplicar']");
  aplicar.addEventListener("click", async () => {
    const m = motivo.value.trim();
    if (!m) {
      toast("Falta el motivo", "Escribe por qué ajustas el stock.", "warn");
      motivo.focus();
      return;
    }
    if (valor.value === "") {
      toast("Falta el valor", "Indica el conteo o la diferencia.", "warn");
      valor.focus();
      return;
    }
    if (modo === "nuevo" && num(valor.value) < 0) {
      toast("Valor inválido", "El conteo no puede ser negativo.", "warn");
      return;
    }
    const body = { motivo: m };
    body[modo === "nuevo" ? "stock_nuevo" : "delta"] = String(num(valor.value));
    const path = esMezcla
      ? "/api/v1/admin/mezclas/" + entidad.id + "/ajustar-stock"
      : "/api/v1/admin/insumos/" + entidad.id + "/ajustar-stock";
    btnLoading(aplicar, true);
    try {
      const updated = await apiRequest(path, { method: "POST", body });
      toast("Ajuste aplicado", "El movimiento quedó registrado en el kardex.", "ok");
      if (esMezcla) replaceMezcla(updated);
      else replaceInsumo(updated);
      closeDrawer();
      render();
    } catch (err) {
      btnLoading(aplicar, false);
      toast("No se pudo ajustar", err.message, "error");
    }
  });

  renderPreview();
}
