/**
 * @module tma/views/cart
 * Vista de Comanda: líneas del carrito, domicilio, totales, métodos de pago
 * (incluido pago mixto) y envío de la comanda a la API.
 */
import {
  state, CONFIG, MIXED_METHOD, PAYMENT_LABELS, PAYMENT_FALLBACK, formatPrice, createId, hooks
} from "../config.js";
import { elements } from "../dom.js";
import { ApiError, api } from "../api-client.js";
import { showToast } from "../ui/toast.js";
import { esProductoDirecto, esProductoCompuesto, MAX_FLAVORS } from "./menu.js";

/**
 * Total de una línea (precio unitario + adicionales × cantidad).
 * @param {Object} line Línea del carrito.
 * @returns {number} Total de la línea.
 */
function lineTotal(line) {
  const addons = line.addons.reduce((sum, addon) => sum + addon.price, 0);
  return (line.unitPrice + addons) * line.quantity;
}

/**
 * Subtotal del carrito (sin domicilio).
 * @returns {number} Subtotal en pesos.
 */
function cartSubtotal() {
  return state.cart.reduce((sum, line) => sum + lineTotal(line), 0);
}

/**
 * Valor del domicilio acotado a [$0, $10.000] (por defecto $2.000).
 * @param {number|string} raw Valor crudo del input.
 * @returns {number} Valor del domicilio normalizado.
 */
export function clampDeliveryFee(raw) {
  const value = Number(raw);
  if (!Number.isFinite(value)) return CONFIG.defaultDeliveryFee;
  return Math.min(CONFIG.maxDeliveryFee, Math.max(0, Math.round(value)));
}

/**
 * Valor del domicilio actual (input o valor por defecto).
 * @returns {number} Valor del domicilio.
 */
export function deliveryFee() {
  return elements.deliveryFee
    ? clampDeliveryFee(elements.deliveryFee.value)
    : CONFIG.defaultDeliveryFee;
}

/**
 * Total de la comanda (subtotal + domicilio si aplica).
 * @returns {number} Total en pesos.
 */
function cartTotal() {
  return cartSubtotal() + (elements.deliveryToggle.checked ? deliveryFee() : 0);
}

/**
 * Refresca los totales del resumen y reajusta el pago mixto.
 * @returns {void}
 */
export function updateSummaryTotals() {
  const esDomicilio = elements.deliveryToggle.checked;
  const fee = esDomicilio ? deliveryFee() : 0;
  elements.summarySubtotal.textContent = formatPrice(cartSubtotal());
  elements.summaryDeliveryRow.hidden = !esDomicilio;
  elements.summaryDelivery.textContent = formatPrice(fee);
  // El servidor vuelve a validar el total; aquí solo se estima para el usuario.
  elements.summaryTotal.textContent = formatPrice(cartSubtotal() + fee);
  // El pago mixto reparte el total: si este cambia, se reajusta el resto.
  syncMixedAmounts();
}

/**
 * Etiqueta legible de un método de pago.
 * @param {string} metodo Código del método (EFECTIVO, NEQUI, ...).
 * @returns {string} Etiqueta legible.
 */
function paymentLabel(metodo) {
  const key = String(metodo ?? "").toUpperCase();
  return PAYMENT_LABELS[key] ?? key;
}

/**
 * Métodos de pago disponibles (del bootstrap o respaldo local).
 * @returns {string[]} Códigos de métodos de pago.
 */
function availablePaymentMethods() {
  const desdeServidor = Array.isArray(state.paymentMethods) ? state.paymentMethods : [];
  return desdeServidor.length ? desdeServidor : PAYMENT_FALLBACK;
}

/**
 * Normaliza un monto a entero no negativo.
 * @param {number|string} raw Monto crudo.
 * @returns {number} Monto entero ≥ 0.
 */
function toMoney(raw) {
  const value = Number(raw);
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

/**
 * Construye una opción de método de pago (radio + etiqueta + pista).
 * @param {string} value Código del método.
 * @param {string} label Etiqueta legible.
 * @param {string|null} hint Texto secundario opcional.
 * @param {boolean} checked Marcado inicial.
 * @param {Function} onSelect Handler de cambio.
 * @returns {HTMLLabelElement} Nodo de la opción.
 */
function buildPaymentOption(value, label, hint, checked, onSelect) {
  const option = document.createElement("label");
  option.className = "choice-option";
  const input = document.createElement("input");
  input.type = "radio";
  input.name = "payment-method";
  input.value = value;
  input.checked = checked;
  input.addEventListener("change", onSelect);
  const copy = document.createElement("span");
  copy.className = "choice-copy";
  const strong = document.createElement("strong");
  strong.textContent = label;
  copy.append(strong);
  if (hint) {
    const small = document.createElement("small");
    small.textContent = hint;
    copy.append(small);
  }
  option.append(input, copy);
  return option;
}

/**
 * Pinta las opciones de pago (incluido "Pago mixto") y los selectores del bloque mixto.
 * @returns {void}
 */
export function renderPaymentMethods() {
  const metodos = availablePaymentMethods();
  elements.paymentOptions.replaceChildren();

  metodos.forEach(metodo => {
    elements.paymentOptions.append(
      buildPaymentOption(metodo, paymentLabel(metodo), null, state.paymentMethod === metodo, () => {
        state.paymentMethod = metodo;
        updatePaymentMixedVisibility();
        updateSummaryTotals();
      })
    );
  });

  elements.paymentOptions.append(
    buildPaymentOption(
      MIXED_METHOD,
      "Pago mixto",
      "Divide el total entre dos métodos.",
      state.paymentMethod === MIXED_METHOD,
      () => {
        state.paymentMethod = MIXED_METHOD;
        updatePaymentMixedVisibility();
        updateSummaryTotals();
      }
    )
  );

  // Selectores del bloque mixto (mismos métodos que el CHECK del esquema).
  [elements.mixedMethodA, elements.mixedMethodB].forEach((select, index) => {
    select.replaceChildren();
    metodos.forEach(metodo => {
      const option = document.createElement("option");
      option.value = metodo;
      option.textContent = paymentLabel(metodo);
      select.append(option);
    });
    select.value = metodos[Math.min(index, metodos.length - 1)];
    select.addEventListener("change", () => enforceDistinctMixedMethods(select));
  });
  enforceDistinctMixedMethods(elements.mixedMethodB);

  updatePaymentMixedVisibility();
}

/**
 * Pago mixto blindado: nunca permitir el MISMO método en las dos filas.
 * @param {HTMLSelectElement} source Selector que disparó el cambio.
 * @returns {void}
 */
function enforceDistinctMixedMethods(source) {
  const a = elements.mixedMethodA;
  const b = elements.mixedMethodB;
  if (!a || !b || a.value !== b.value) return;
  const metodos = availablePaymentMethods();
  const otro = source === a ? b : a;
  const alterno = metodos.find(metodo => metodo !== source.value);
  if (alterno) otro.value = alterno;
}

/**
 * Muestra/oculta el bloque de pago mixto según el método activo.
 * @returns {void}
 */
function updatePaymentMixedVisibility() {
  const mixto = state.paymentMethod === MIXED_METHOD;
  elements.paymentMixed.hidden = !mixto;
  if (mixto) syncMixedAmounts();
}

/**
 * Reparte el total: el usuario fija el primer monto y el resto se completa.
 * @param {"a"|"b"} [source] Fila que el usuario está editando.
 * @returns {void}
 */
export function syncMixedAmounts(source) {
  if (state.paymentMethod !== MIXED_METHOD) return;
  const total = cartTotal();
  const primero = source === "b"
    ? Math.min(total, Math.max(0, total - toMoney(elements.mixedAmountB.value)))
    : Math.min(toMoney(elements.mixedAmountA.value), total);
  elements.mixedAmountA.value = String(primero);
  elements.mixedAmountB.value = String(Math.max(0, total - primero));
}

/**
 * Desglose de pagos de la comanda (uno simple o dos en pago mixto).
 * @returns {Object[]} Lista `{ metodo, monto }`.
 */
function pagosActuales() {
  const total = cartTotal();
  if (state.paymentMethod !== MIXED_METHOD) {
    return [{ metodo: state.paymentMethod, monto: total }];
  }
  const partes = [];
  const a = toMoney(elements.mixedAmountA.value);
  const b = toMoney(elements.mixedAmountB.value);
  if (a > 0) partes.push({ metodo: elements.mixedMethodA.value, monto: a });
  if (b > 0) partes.push({ metodo: elements.mixedMethodB.value, monto: b });
  return partes;
}

/**
 * Pinta las líneas del carrito, el contador y los totales.
 * @returns {void}
 */
export function renderCart() {
  elements.cartLines.replaceChildren();
  state.cart.forEach(line => {
    const article = document.createElement("article");
    article.className = "cart-line";
    const main = document.createElement("div");
    main.className = "cart-line-main";
    const copy = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = `${line.quantity} × ${line.productName}`;
    const meta = document.createElement("p");
    meta.className = "cart-line-meta";
    const detailParts = [];
    if (line.flavorName) detailParts.push(`Sabor: ${line.flavorName}`);
    if (line.addons.length) detailParts.push(`Adicionales: ${line.addons.map(item => item.name).join(", ")}`);
    if (line.note) detailParts.push(`Nota: ${line.note}`);
    meta.textContent = detailParts.join("\n") || "Sin modificaciones";
    copy.append(title, meta);
    const price = document.createElement("strong");
    price.className = "cart-line-price";
    price.textContent = formatPrice(lineTotal(line));
    main.append(copy, price);

    const actions = document.createElement("div");
    actions.className = "cart-line-actions";
    const quantity = document.createElement("div");
    quantity.className = "quantity-control";
    const minus = document.createElement("button");
    minus.type = "button";
    minus.textContent = "−";
    minus.setAttribute("aria-label", `Disminuir ${line.productName}`);
    minus.addEventListener("click", () => changeLineQuantity(line.lineId, -1));
    const count = document.createElement("output");
    count.textContent = String(line.quantity);
    const plus = document.createElement("button");
    plus.type = "button";
    plus.textContent = "+";
    plus.setAttribute("aria-label", `Aumentar ${line.productName}`);
    plus.addEventListener("click", () => changeLineQuantity(line.lineId, 1));
    quantity.append(minus, count, plus);
    const actionButtons = document.createElement("div");
    actionButtons.style.display = "flex";
    actionButtons.style.gap = "14px";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "remove-button";
    edit.style.color = "var(--brand)";
    edit.textContent = "Editar";
    edit.addEventListener("click", () => {
      const product = state.products.find(item => item.id === line.productId);
      if (product) hooks.openProductDialog(product, line);
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-button";
    remove.textContent = "Eliminar";
    remove.addEventListener("click", () => removeLine(line.lineId));
    actionButtons.append(edit, remove);
    actions.append(quantity, actionButtons);
    article.append(main, actions);
    elements.cartLines.append(article);
  });

  const hasItems = state.cart.length > 0;
  elements.cartEmpty.hidden = hasItems;
  elements.orderOptions.hidden = !hasItems;
  elements.orderSummary.hidden = !hasItems;
  const totalItems = state.cart.reduce((sum, line) => sum + line.quantity, 0);
  if (elements.cartCount) {
    elements.cartCount.textContent = String(totalItems);
    elements.cartCount.hidden = totalItems === 0;
  }
  updateSummaryTotals();
}

/**
 * Ajusta la cantidad de una línea del carrito.
 * @param {string} lineId Id de la línea.
 * @param {number} delta Incremento (+1 / -1).
 * @returns {void}
 */
function changeLineQuantity(lineId, delta) {
  const line = state.cart.find(item => item.lineId === lineId);
  if (!line) return;
  const next = line.quantity + delta;
  if (next < 1) return;
  if (next > CONFIG.maxQuantityPerLine) {
    showToast(`El máximo por línea es ${CONFIG.maxQuantityPerLine}.`, "error");
    return;
  }
  line.quantity = next;
  renderCart();
}

/**
 * Elimina una línea del carrito.
 * @param {string} lineId Id de la línea.
 * @returns {void}
 */
function removeLine(lineId) {
  state.cart = state.cart.filter(item => item.lineId !== lineId);
  renderCart();
}

/**
 * Valida la comanda antes de enviarla (stock, sabores, adicionales y pagos).
 * @returns {string|null} Mensaje de error o `null` si es válida.
 */
export function validateOrder() {
  if (!state.cart.length) return "Agrega al menos un producto.";
  if (state.cart.some(line => line.quantity < 1 || line.quantity > CONFIG.maxQuantityPerLine)) {
    return "Hay una cantidad inválida en la comanda.";
  }
  if (elements.deliveryToggle.checked) {
    if (!elements.deliveryAddress.value.trim()) return "Escribe la dirección de entrega.";
    const fee = Number(elements.deliveryFee.value);
    if (!Number.isFinite(fee) || fee < 0 || fee > CONFIG.maxDeliveryFee) {
      return `El valor del domicilio debe estar entre $0 y ${formatPrice(CONFIG.maxDeliveryFee)}.`;
    }
  }
  for (const line of state.cart) {
    const product = state.products.find(item => item.id === line.productId);
    if (!product || !product.available) return `El producto ${line.productName} ya no está disponible. Actualiza el menú.`;
    // COMPUESTO: debe llevar entre 1 y MAX_FLAVORS sabores vigentes/disponibles.
    const requiereSabor = esProductoCompuesto(product) || product.requiresFlavor;
    if (requiereSabor) {
      const flavorIds = Array.isArray(line.flavorIds) ? line.flavorIds : [];
      if (flavorIds.length < 1 || flavorIds.length > MAX_FLAVORS) {
        return `Elige entre 1 y ${MAX_FLAVORS} sabores para ${line.productName}.`;
      }
      if (flavorIds.some(id => !state.flavors.some(item => item.id === id && item.available))) {
        return `Selecciona un sabor vigente para ${line.productName}.`;
      }
    }
    if (line.addonIds.some(id => !state.addons.some(item => item.id === id && item.available))) {
      return `Un adicional de ${line.productName} ya no está disponible.`;
    }
  }
  // DIRECTO: el acumulado por producto no puede superar el stock disponible.
  const consumoDirecto = new Map();
  for (const line of state.cart) {
    const product = state.products.find(item => item.id === line.productId);
    if (esProductoDirecto(product)) {
      consumoDirecto.set(product.id, (consumoDirecto.get(product.id) || 0) + line.quantity);
    }
  }
  for (const [productId, total] of consumoDirecto) {
    const product = state.products.find(item => item.id === productId);
    const stock = Number.isFinite(product?.stockDisponible) ? product.stockDisponible : 0;
    if (total > stock) {
      return `Stock insuficiente de ${product.name}: hay ${stock} disp. y la comanda pide ${total}.`;
    }
  }
  // Pago: método simple o mixto válido y sin métodos repetidos.
  if (state.paymentMethod === MIXED_METHOD && elements.mixedMethodA.value === elements.mixedMethodB.value) {
    return "El pago mixto no puede usar el mismo método dos veces.";
  }
  const pagos = pagosActuales();
  if (!pagos.length) return "Selecciona un método de pago.";
  const totalPagado = pagos.reduce((sum, pago) => sum + pago.monto, 0);
  if (totalPagado !== cartTotal()) {
    return "Los montos del pago mixto deben sumar el total de la comanda.";
  }
  return null;
}

/**
 * Adapta la comanda al contrato `CrearPedidoRequest` de la Fase 2. El servidor
 * recalcula precios, valida el pago y deriva usuario_id/sede_id/canal.
 * @returns {Object} Payload del pedido.
 */
export function buildOrderPayload() {
  const esDomicilio = elements.deliveryToggle.checked;
  return {
    detalles: state.cart.map(line => {
      const flavorIds = Array.isArray(line.flavorIds) ? line.flavorIds : [];
      return {
        producto_id: Number(line.productId),
        cantidad: line.quantity,
        // Compat: primer sabor (contrato single) + arreglo completo para combinaciones.
        carga_tanque_dia_id: flavorIds.length ? Number(flavorIds[0]) : null,
        cargas_tanque_dia_ids: flavorIds.length ? flavorIds.map(Number) : null,
        notas: line.note || null,
        personalizaciones: line.addonIds.map(id => ({ personalizacion_id: Number(id) }))
      };
    }),
    // Método(s) de pago confirmados por el total final (incluye domicilio).
    pagos: pagosActuales(),
    es_domicilio: esDomicilio,
    direccion_entrega: esDomicilio ? elements.deliveryAddress.value.trim() : null,
    valor_domicilio: esDomicilio ? deliveryFee() : 0,
    observaciones: elements.orderNote.value.trim() || null
  };
}

/**
 * Limpia el carrito y el formulario tras una comanda exitosa (vuelve a Efectivo).
 * @returns {void}
 */
function limpiarFormularioComanda() {
  state.cart = [];
  elements.deliveryToggle.checked = false;
  elements.deliveryAddress.value = "";
  elements.deliveryFee.value = String(CONFIG.defaultDeliveryFee);
  elements.orderNote.value = "";
  elements.deliveryFields.hidden = true;
  state.paymentMethod = "EFECTIVO";
}

/**
 * Envía la comanda a la API con clave de idempotencia y sincroniza el catálogo.
 * @returns {Promise<void>}
 */
export async function submitOrder() {
  if (state.submitting) return;
  if (!state.cajaAbierta) {
    showToast("🔒 La caja está cerrada. Pide al administrador que ejecute /abrir_caja.", "error");
    return;
  }
  const validationError = validateOrder();
  if (validationError) {
    showToast(validationError, "error");
    return;
  }

  state.submitting = true;
  elements.submitOrder.disabled = true;
  elements.submitOrder.querySelector("span").textContent = "Enviando…";

  let sincronizarCatalogo = false;
  try {
    const payload = buildOrderPayload();
    const result = await api.createOrder(payload, createId());
    const orderNumber = result?.numero_pedido ?? result?.id ?? result?.pedido_id;
    limpiarFormularioComanda();
    renderPaymentMethods();
    renderCart();
    // Cambio de vista delegado en el orquestador vía hook.
    hooks.switchView("menu");
    showToast(orderNumber ? `Comanda #${orderNumber} registrada correctamente.` : "Comanda registrada correctamente.");
    sincronizarCatalogo = true;
  } catch (error) {
    const cajaCerrada =
      error instanceof ApiError && error.status === 409 && error.details?.code === "CAJA_CERRADA";
    if (cajaCerrada) {
      state.cajaAbierta = false;
      showToast("🔒 La caja está cerrada. Pide al administrador que ejecute /abrir_caja.", "error");
    } else {
      showToast(error.message || "No fue posible registrar la comanda.", "error");
    }
    // 409 (p. ej. DIRECTO sin stock o caja cerrada): refresca el menú y el estado.
    if (error instanceof ApiError && error.status === 409) sincronizarCatalogo = true;
  } finally {
    state.submitting = false;
    elements.submitOrder.disabled = false;
    elements.submitOrder.querySelector("span").textContent = "Enviar comanda";
  }

  // Sincronización automática: tras un 201 (o un 409 de concurrencia) se relanza el
  // bootstrap para actualizar stock DIRECTO y unidades por sabor y re-renderizar la
  // vista, sin cerrar la Mini App ni bloquear al usuario.
  if (sincronizarCatalogo) await hooks.refreshCatalog({ forzar: true });
}
