/**
 * @module tma/ui/toast
 * Primitivas de feedback de la Mini App: toast popover compacto (arriba, siempre
 * por encima de modales/sheets), indicador de servicio, estado fatal de
 * autenticación y banner de estado de caja.
 */
import { state, hooks } from "../config.js";
import { elements, $ } from "../dom.js";

// Pila de toasts compactos: se ubican ARRIBA (nunca a pantalla completa), no
// bloquean clics/scroll y se cierran al tocarlos o solos a los ~2.5 s.
let toastHideTimer = null;

/** Cierra el popover del toast si ya no quedan mensajes. */
function ocultarToastRegion() {
  if (elements.toastRegion.children.length > 0) return;
  try {
    if (
      typeof elements.toastRegion.hidePopover === "function" &&
      elements.toastRegion.matches(":popover-open")
    ) {
      elements.toastRegion.hidePopover();
    }
  } catch (error) {
    /* sin soporte de Popover: no hay popover que cerrar */
  }
}

/**
 * Muestra un toast compacto arriba; alterna tono de éxito/error.
 * @param {string} message Mensaje a mostrar.
 * @param {"success"|"error"} [type="success"] Tono del toast.
 * @returns {void}
 */
export function showToast(message, type = "success") {
  const toast = document.createElement("div");
  toast.className = `toast${type === "error" ? " is-error" : ""}`;
  toast.textContent = message;
  // Cerrable al tocarlo (móvil): libera el mensaje sin esperar el temporizador.
  const cerrar = () => {
    toast.remove();
    ocultarToastRegion();
  };
  toast.addEventListener("click", cerrar);
  elements.toastRegion.replaceChildren(toast);
  // Top-layer (Popover): el toast se muestra SIEMPRE por encima de modales y
  // bottom-sheets (los `<dialog>` nativos ganan a cualquier z-index). Si el
  // webview no soporta Popover, cae al z-index alto (--z-toast).
  try {
    if (
      typeof elements.toastRegion.showPopover === "function" &&
      !elements.toastRegion.matches(":popover-open")
    ) {
      elements.toastRegion.showPopover();
    }
  } catch (error) {
    /* sin soporte de Popover: se mantiene el z-index alto */
  }
  window.clearTimeout(toastHideTimer);
  toastHideTimer = window.setTimeout(cerrar, 2500);
}

/**
 * Actualiza el indicador de servicio y el pie de conexión.
 * @param {string} message Texto de estado.
 * @param {boolean} [isError=false] Marca de error.
 * @returns {void}
 */
export function setServiceStatus(message, isError = false) {
  elements.serviceStatus.textContent = message;
  $(".service-indicator").classList.toggle("is-error", isError);
  elements.connectionLabel.textContent = isError ? "Revisa tu conexión" : "Sesión protegida";
}

/**
 * Pinta el estado fatal de autenticación/carga, con botón de reintento.
 * @param {string} title Título del panel.
 * @param {string} message Detalle para el usuario.
 * @param {boolean} [retry=true] Muestra el botón "Volver a intentar".
 * @returns {void}
 */
export function showFatalState(title, message, retry = true) {
  elements.authState.replaceChildren();
  const heading = document.createElement("h2");
  heading.textContent = title;
  const paragraph = document.createElement("p");
  paragraph.textContent = message;
  elements.authState.append(heading, paragraph);
  if (retry) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button button-primary";
    button.textContent = "Volver a intentar";
    // Reintento delegado en el orquestador vía hook (evita dependencia circular).
    button.addEventListener("click", () => hooks.retryInitialize());
    elements.authState.append(button);
  }
  elements.authState.hidden = false;
  elements.appContent.hidden = true;
}

/**
 * Fase 3.4 — Banner de estado de caja (caja cerrada / jornada prolongada).
 * Bloquea visualmente la toma de pedidos y recuerda cerrar cajas olvidadas (> 8 h).
 * @param {Object} data Bootstrap (usa `caja_abierta` / `jornada_prolongada`).
 * @returns {void}
 */
export function renderEstadoCaja(data) {
  const abierta = data?.caja_abierta !== false;
  const prolongada = Boolean(data?.jornada_prolongada);
  state.cajaAbierta = abierta;
  state.jornadaProlongada = prolongada;

  let banner = document.getElementById("caja-banner");
  if (abierta && !prolongada) {
    if (banner) banner.remove();
    return;
  }
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "caja-banner";
    banner.setAttribute("role", "alert");
    document.body.prepend(banner);
  }
  banner.replaceChildren();
  const title = document.createElement("strong");
  const copy = document.createElement("span");
  if (!abierta) {
    banner.className = "caja-banner caja-cerrada";
    title.textContent = "🔒 Caja cerrada";
    copy.textContent = "No se pueden tomar pedidos. Pide al administrador que ejecute /abrir_caja.";
  } else {
    const horas = Number(data?.jornada_horas_abierta ?? 0);
    banner.className = "caja-banner caja-prolongada";
    title.textContent = "⏰ Jornada prolongada";
    copy.textContent = `La caja lleva ~${horas.toFixed(0)} h abierta. Recuerda cerrarla con /cerrar_caja.`;
  }
  banner.append(title, copy);
}
