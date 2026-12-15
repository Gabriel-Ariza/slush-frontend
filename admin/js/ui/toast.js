/**
 * @module admin/ui/toast
 * Notificaciones efímeras (toasts) en la esquina superior derecha.
 */
import { $ } from "../dom.js";
import { esc } from "../../../shared/formatters.js";

/**
 * Muestra un toast temporal en la región de notificaciones.
 * @param {string} titulo Título principal del toast.
 * @param {string} [detalle] Texto secundario opcional.
 * @param {"ok"|"warn"|"error"} [tipo="ok"] Variante visual.
 * @returns {void}
 */
export function toast(titulo, detalle, tipo) {
  const region = $("#toast-region");
  if (!region) return;
  const el = document.createElement("div");
  el.className = "toast toast--" + (tipo || "ok");
  el.setAttribute("role", "status");
  el.innerHTML =
    "<div>" + esc(titulo) + (detalle ? "<small>" + esc(detalle) + "</small>" : "") + "</div>";
  region.appendChild(el);

  let timer = setTimeout(cerrar, 3000);
  function cerrar() {
    clearTimeout(timer);
    if (el.parentNode) el.parentNode.removeChild(el);
  }
  el.addEventListener("click", cerrar);
}
