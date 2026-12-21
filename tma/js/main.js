/**
 * @module tma/main
 * Orquestador de la Mini App de Telegram: registra los hooks de las vistas,
 * enlaza eventos, cambia de vista, aplica el bootstrap y arranca la app.
 */
import { CONFIG, state, telegram, ROLES_TANQUES, setHooks } from "./config.js";
import { $, $$, elements } from "./dom.js";
import { ApiError, api } from "./api-client.js";
import { showToast, setServiceStatus, showFatalState, renderEstadoCaja } from "./ui/toast.js";
import {
  normalizeBootstrap, renderCategories, renderProducts, openProductDialog, updateModalPrice,
  maxDisponibleProducto, saveProductToCart
} from "./views/menu.js";
import {
  renderCart, renderPaymentMethods, syncMixedAmounts, updateSummaryTotals,
  clampDeliveryFee, deliveryFee, submitOrder
} from "./views/cart.js";
import { refreshTanks } from "./views/tanks.js";
import { refreshMerma, closeMermaSheet } from "./views/merma.js";

// Timestamp del último bootstrap aplicado (para el cooldown de la recarga silenciosa).
let lastBootstrapAt = 0;

/**
 * Cambia de vista (Menú | Comanda | Tanques | Merma) y sincroniza la barra inferior.
 * @param {"menu"|"cart"|"tanks"|"merma"} view Vista destino.
 * @returns {void}
 */
export function switchView(view) {
  const target = ["cart", "tanks", "merma"].includes(view) ? view : "menu";
  const isCart = target === "cart";
  const isTanks = target === "tanks";
  const isMerma = target === "merma";
  state.currentView = target;
  if (elements.menuView) elements.menuView.hidden = target !== "menu";
  if (elements.cartView) elements.cartView.hidden = !isCart;
  if (elements.tanksView) elements.tanksView.hidden = !isTanks;
  if (elements.mermaView) elements.mermaView.hidden = !isMerma;
  // El bloque hero ("SERVICIO DE HOY / Tomar pedido") se oculta en Tanques/Merma.
  if (elements.welcomeRow) elements.welcomeRow.hidden = isTanks || isMerma;
  $$("[data-nav]").forEach(button => {
    const active = button.dataset.nav === target;
    button.classList.toggle("is-active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  if (isCart) renderCart();
  if (isTanks) refreshTanks();
  if (isMerma) refreshMerma();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/**
 * Aplica un bootstrap ya recibido a la vista (sin red). Reutilizable por la carga
 * inicial, el botón de refresco y la recarga silenciosa.
 * @param {Object} data Bootstrap del catálogo.
 * @returns {void}
 */
function applyBootstrap(data) {
  const normalized = normalizeBootstrap(data);
  state.products = normalized.products;
  state.flavors = normalized.flavors;
  state.addons = normalized.addons;
  state.paymentMethods = Array.isArray(data.metodos_pago_activos)
    ? data.metodos_pago_activos
    : (Array.isArray(data.metodos_pago) ? data.metodos_pago : []);
  state.branch = data.sede ?? data.branch ?? null;

  const userName = data.usuario?.nombre ?? data.user?.name ?? state.user?.nombre ?? state.user?.name ?? "Mesero";
  elements.staffName.textContent = userName;
  elements.staffChip.hidden = false;
  elements.branchLabel.textContent = state.branch?.nombre ?? state.branch?.name ?? "Sede autorizada";
  elements.menuUpdated.textContent = data.fecha_servicio
    ? `Disponibilidad del ${data.fecha_servicio}`
    : "Disponibilidad actual";
  // Aviso claro en Menú cuando NO hay sabores/tanques activos cargados.
  const haySaboresActivos = state.flavors.some((item) => item.available);
  if (elements.menuFlavorsEmpty) elements.menuFlavorsEmpty.hidden = haySaboresActivos;
  renderCategories();
  renderProducts();
  renderCart();
  elements.authState.hidden = true;
  elements.appContent.hidden = false;
  setServiceStatus("Menú actualizado");
  setupBottomNav();
  renderEstadoCaja(data);
}

/**
 * Carga el bootstrap del catálogo (con feedback de refresco) y lo aplica.
 * @returns {Promise<void>}
 */
async function loadMenu() {
  elements.refreshButton.disabled = true;
  setServiceStatus("Actualizando");
  try {
    const data = await api.loadBootstrap();
    applyBootstrap(data);
    lastBootstrapAt = Date.now();
  } finally {
    elements.refreshButton.disabled = false;
  }
}

/**
 * Recarga silenciosa del catálogo (sin toasts ni bloqueo). `forzar` ignora el
 * cooldown, p. ej. justo después de enviar una comanda o recibir un 409.
 * @param {Object} [opciones]
 * @param {boolean} [opciones.forzar=false] Ignora el cooldown de recarga.
 * @returns {Promise<void>}
 */
export async function refrescarCatalogo({ forzar = false } = {}) {
  if (!forzar && Date.now() - lastBootstrapAt < CONFIG.bootstrapCooldownMs) return;
  try {
    await loadMenu();
  } catch (error) {
    // Best-effort: si falla, la vista conserva el último catálogo conocido.
  }
}

/**
 * ¿El usuario puede gestionar Tanques/Merma? (roles ADMIN/SUPER_ADMIN).
 * @returns {boolean} `true` si tiene acceso.
 */
function puedeGestionarTanques() {
  const rol = String(state.user?.rol ?? "").toUpperCase();
  return ROLES_TANQUES.includes(rol);
}

/**
 * Muestra las pestañas Tanques y Merma solo para admins; si deja de serlo, vuelve a Menú.
 * @returns {void}
 */
function setupBottomNav() {
  const visible = puedeGestionarTanques();
  if (elements.navTanksTab) elements.navTanksTab.hidden = !visible;
  if (elements.navMermaTab) elements.navMermaTab.hidden = !visible;
  if (!visible && (state.currentView === "tanks" || state.currentView === "merma")) {
    switchView("menu");
  }
}

/**
 * Arranque de la Mini App: valida la sesión de Telegram, autentica y carga el menú.
 * @returns {Promise<void>}
 */
async function initialize() {
  elements.authState.hidden = false;
  elements.appContent.hidden = true;
  elements.authState.replaceChildren();
  const loader = document.createElement("div");
  loader.className = "loader";
  const title = document.createElement("h2");
  title.textContent = "Verificando acceso";
  const copy = document.createElement("p");
  copy.textContent = "Estamos validando tu sesión de Telegram y cargando el menú autorizado.";
  elements.authState.append(loader, title, copy);
  setServiceStatus("Conectando");

  if (!telegram || !telegram.initData) {
    showFatalState(
      "Abre esta miniapp desde Telegram",
      "No encontramos los datos firmados de Telegram. Abre la aplicación desde el botón oficial del bot para validar tu acceso.",
      false
    );
    setServiceStatus("Sesión no disponible", true);
    return;
  }

  try {
    telegram.ready();
    telegram.expand();
    const auth = await api.authenticate(telegram.initData);
    state.token = auth?.access_token ?? auth?.token ?? null;
    state.user = auth?.usuario ?? auth?.user ?? null;
    if (!state.token) throw new ApiError("El servidor no devolvió una sesión autorizada.");
    await loadMenu();
  } catch (error) {
    if (error.status === 401 || error.status === 403) {
      // Sesión de Telegram no vinculada: mostramos el ID para que el admin active la cuenta.
      const tgId = telegram?.initDataUnsafe?.user?.id;
      showFatalState(
        "🔒 Acceso pendiente de activación",
        "Tu cuenta de Telegram aún no está vinculada al sistema.\n\n" +
          "Compártele este ID al administrador:\n🆔 " +
          (tgId != null ? tgId : "(no disponible)")
      );
    } else {
      showFatalState(
        "No pudimos cargar la comanda",
        error.message || "Inténtalo nuevamente. Si el problema continúa, informa al administrador."
      );
    }
    setServiceStatus("No disponible", true);
  }
}

/**
 * Enlaza todos los eventos del DOM (búsqueda, refresco, navegación, diálogos,
 * domicilio, pago mixto, atajos de teclado y sincronización al volver el foco).
 * @returns {void}
 */
function bindEvents() {
  elements.productSearch.addEventListener("input", event => {
    state.query = event.target.value;
    renderProducts();
  });
  elements.refreshButton.addEventListener("click", async () => {
    try {
      await loadMenu();
      if (state.currentView === "tanks") await refreshTanks();
      if (state.currentView === "merma") await refreshMerma();
      showToast("Menú actualizado.");
    } catch (error) {
      showToast(error.message, "error");
    }
  });
  // Fase 3.3 — barra inferior de navegación (Menú | Comanda | Tanques).
  $$("[data-nav]").forEach((button) =>
    button.addEventListener("click", () => switchView(button.dataset.nav))
  );
  if (elements.closeTankDialog) {
    elements.closeTankDialog.addEventListener("click", () => elements.tankDialog.close());
  }
  if (elements.tankDialog) {
    elements.tankDialog.addEventListener("click", (event) => {
      if (event.target === elements.tankDialog) elements.tankDialog.close();
    });
  }
  // Fase 3.4 (cont.) — bottom-sheet de Merma (cierre por X o backdrop).
  if (elements.mermaSheetClose) {
    elements.mermaSheetClose.addEventListener("click", closeMermaSheet);
  }
  if (elements.mermaSheet) {
    elements.mermaSheet.addEventListener("click", (event) => {
      if (event.target === elements.mermaSheet || event.target.classList?.contains("sheet-backdrop")) {
        closeMermaSheet();
      }
    });
  }
  $("#back-to-menu").addEventListener("click", () => switchView("menu"));
  $("#empty-add-products").addEventListener("click", () => switchView("menu"));
  $("#close-product-dialog").addEventListener("click", () => elements.dialog.close());
  $("#save-product").addEventListener("click", saveProductToCart);
  $("#quantity-minus").addEventListener("click", () => {
    state.modalQuantity = Math.max(1, state.modalQuantity - 1);
    elements.quantityValue.textContent = String(state.modalQuantity);
    updateModalPrice();
  });
  $("#quantity-plus").addEventListener("click", () => {
    const product = state.activeProduct;
    // Cupo del DIRECTO: nunca superar stock_disponible menos lo ya en el carrito.
    const maxLinea = Math.min(CONFIG.maxQuantityPerLine, maxDisponibleProducto(product));
    if (state.modalQuantity >= maxLinea) {
      showToast(
        maxLinea <= 0
          ? "No quedan unidades disponibles de este producto."
          : `Solo quedan ${maxLinea} disp. de ${product?.name ?? "este producto"}.`
      );
      return;
    }
    state.modalQuantity = Math.min(maxLinea, state.modalQuantity + 1);
    elements.quantityValue.textContent = String(state.modalQuantity);
    updateModalPrice();
  });
  elements.deliveryToggle.addEventListener("change", () => {
    elements.deliveryFields.hidden = !elements.deliveryToggle.checked;
    updateSummaryTotals();
  });
  if (elements.deliveryFee) {
    // Ajuste limpio en vivo: si escriben un valor fuera de rango o negativo,
    // se corrige al instante dentro de 0..10000.
    elements.deliveryFee.addEventListener("input", () => {
      const raw = Number(elements.deliveryFee.value);
      if (Number.isFinite(raw) && (raw < 0 || raw > CONFIG.maxDeliveryFee)) {
        elements.deliveryFee.value = String(clampDeliveryFee(raw));
      }
      updateSummaryTotals();
    });
    const normalizarFee = () => {
      elements.deliveryFee.value = String(deliveryFee());
      updateSummaryTotals();
    };
    elements.deliveryFee.addEventListener("change", normalizarFee);
    elements.deliveryFee.addEventListener("blur", normalizarFee);
  }
  $$(".fee-chip", elements.deliveryFeeQuick ?? document).forEach(chip => {
    chip.addEventListener("click", () => {
      elements.deliveryFee.value = String(clampDeliveryFee(chip.dataset.fee));
      updateSummaryTotals();
    });
  });
  // Métodos de pago + reparto del pago mixto.
  renderPaymentMethods();
  if (elements.mixedAmountA) {
    elements.mixedAmountA.addEventListener("input", () => syncMixedAmounts("a"));
    elements.mixedAmountB.addEventListener("input", () => syncMixedAmounts("b"));
  }
  elements.submitOrder.addEventListener("click", submitOrder);
  document.addEventListener("keydown", event => {
    if (event.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)) {
      event.preventDefault();
      elements.productSearch.focus();
    }
  });
  elements.dialog.addEventListener("click", event => {
    if (event.target === elements.dialog) elements.dialog.close();
  });
  // Sincronización multi-celular: al volver el foco a la app, recarga el catálogo
  // en silencio (con cooldown mínimo de 15 s para evitar llamadas repetidas).
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      refrescarCatalogo();
      if (state.currentView === "tanks") refreshTanks();
      if (state.currentView === "merma") refreshMerma();
    }
  });
}

// Inyecta los hooks de orquestación, enlaza eventos y arranca la app.
setHooks({
  renderCart,
  openProductDialog,
  switchView,
  refreshCatalog: refrescarCatalogo,
  retryInitialize: initialize
});
bindEvents();
initialize();
