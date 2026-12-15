/**
 * @module admin/ui/drawer
 * Drawer lateral (slide-over) con pestañas, backdrop y cierre por Escape.
 */
import { $ } from "../dom.js";
import { esc } from "../../../shared/formatters.js";

/** @type {Object<string, HTMLElement|null>} */
let els = {};
let drawerAbierto = false;
let drawerYaAbierto = false;
let drawerTabHandler = null;

/**
 * Cachea las referencias del drawer y conecta sus listeners base. Idempotente
 * en la práctica (se llama una vez en el arranque).
 * @returns {void}
 */
export function initDrawer() {
  els.drawer = $("#drawer");
  els.backdrop = $("#drawer-backdrop");
  els.title = $("#drawer-title");
  els.eyebrow = $("#drawer-eyebrow");
  els.tabs = $("#drawer-tabs");
  els.body = $("#drawer-body");
  els.foot = $("#drawer-foot");

  if (els.tabs) {
    els.tabs.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-dtab]");
      if (!b) return;
      if (typeof drawerTabHandler === "function") {
        drawerTabHandler(b.getAttribute("data-dtab"));
      }
    });
  }
  if (els.backdrop) els.backdrop.addEventListener("click", () => closeDrawer());
  const cerrar = $("#drawer-close");
  if (cerrar) cerrar.addEventListener("click", () => closeDrawer());
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && drawerAbierto) closeDrawer();
  });
}

/**
 * Registra el handler que se invoca al pulsar una pestaña del drawer.
 * @param {(tabId: string) => void} fn Handler de cambio de pestaña.
 * @returns {void}
 */
export function setDrawerTabHandler(fn) {
  drawerTabHandler = fn;
}

/**
 * Indica si el drawer está actualmente abierto.
 * @returns {boolean} `true` si está abierto.
 */
export function isDrawerOpen() {
  return drawerAbierto;
}

/**
 * Pinta el contenido del drawer sin abrirlo (cabecera, pestañas, cuerpo y pie).
 * @param {Object} opts Opciones del drawer.
 * @param {string} [opts.titulo] Título del drawer.
 * @param {string} [opts.eyebrow] Antetítulo.
 * @param {Array<{id:string,label:string,activo?:boolean}>} [opts.tabs] Pestañas.
 * @param {string} [opts.bodyHtml] HTML del cuerpo.
 * @param {string} [opts.footHtml] HTML del pie.
 * @param {(bodyEl: HTMLElement, footEl: HTMLElement) => void} [opts.onMount] Callback tras montar.
 * @returns {void}
 */
export function presentDrawer(opts = {}) {
  if (!els.drawer) return;
  els.title.textContent = opts.titulo || "";
  els.eyebrow.textContent = opts.eyebrow || "Editar";

  if (opts.tabs && opts.tabs.length) {
    els.tabs.hidden = false;
    els.tabs.innerHTML = opts.tabs
      .map(
        (t) =>
          '<button type="button" data-dtab="' +
          esc(t.id) +
          '" class="' +
          (t.activo ? "is-active" : "") +
          '">' +
          esc(t.label) +
          "</button>"
      )
      .join("");
  } else {
    els.tabs.hidden = true;
    els.tabs.innerHTML = "";
  }

  els.body.innerHTML = opts.bodyHtml || "";
  if (opts.footHtml) {
    els.foot.hidden = false;
    els.foot.innerHTML = opts.footHtml;
  } else {
    els.foot.hidden = true;
    els.foot.innerHTML = "";
  }
  if (opts.onMount) opts.onMount(els.body, els.foot);
}

/**
 * Abre el drawer con una animación de entrada.
 * @param {Object} opts Mismas opciones que `presentDrawer`.
 * @returns {void}
 */
export function openDrawer(opts = {}) {
  if (!els.drawer) return;
  presentDrawer(opts);

  els.drawer.hidden = false;
  els.backdrop.hidden = false;
  els.drawer.setAttribute("aria-hidden", "false");
  // Forzar reflow para que la transición de entrada se ejecute.
  void els.drawer.offsetWidth;
  els.drawer.classList.add("is-open");
  els.backdrop.classList.add("is-open");
  drawerAbierto = true;
}

/**
 * Presenta el contenido reutilizando el drawer abierto o lo abre la 1ª vez.
 * @param {Object} opts Mismas opciones que `presentDrawer`.
 * @returns {void}
 */
export function presentOrOpen(opts = {}) {
  if (drawerYaAbierto) {
    presentDrawer(opts);
  } else {
    openDrawer(opts);
    drawerYaAbierto = true;
  }
}

/**
 * Cierra el drawer (con transición o de forma instantánea).
 * @param {boolean} [instant] Si `true`, oculta sin esperar la animación.
 * @returns {void}
 */
export function closeDrawer(instant) {
  if (!els.drawer) return;
  drawerAbierto = false;
  drawerYaAbierto = false;
  drawerTabHandler = null;
  els.drawer.classList.remove("is-open");
  if (els.backdrop) els.backdrop.classList.remove("is-open");
  els.drawer.setAttribute("aria-hidden", "true");
  if (instant) {
    els.drawer.hidden = true;
    if (els.backdrop) els.backdrop.hidden = true;
  } else {
    setTimeout(() => {
      if (!drawerAbierto) {
        els.drawer.hidden = true;
        if (els.backdrop) els.backdrop.hidden = true;
      }
    }, 260);
  }
}
