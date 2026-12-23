/**
 * @module tma/views/menu
 * Vista de Menú: normaliza el bootstrap del catálogo, pinta categorías/productos
 * y gestiona el configurador de producto (sabores, adicionales, cantidad).
 */
import {
  state, CONFIG, DEFAULT_FLAVOR_COLOR, categoriaPeso, flavorDisplayName, flavorLicorLabel,
  normalizeColor, toOptionalInt, normalizeDisponibilidadPorSabor, formatPrice, createId, hooks
} from "../config.js";
import { $, $$, elements } from "../dom.js";
import { ApiError } from "../api-client.js";
import { showToast } from "../ui/toast.js";

/**
 * Máximo de sabores combinables por producto COMPUESTO (reparto equitativo 50/50 o 33/33/33).
 */
export const MAX_FLAVORS = 3;

/**
 * Normaliza el bootstrap del backend al modelo interno del front.
 * @param {Object} data Respuesta de `GET /api/v1/catalog/bootstrap`.
 * @returns {{products: Object[], flavors: Object[], addons: Object[]}} Catálogo normalizado.
 * @throws {ApiError} Si el payload no es un objeto válido.
 */
export function normalizeBootstrap(data) {
  if (!data || typeof data !== "object") throw new ApiError("El servidor devolvió un menú inválido.");
  const products = Array.isArray(data.productos) ? data.productos : [];
  const flavors = Array.isArray(data.sabores_del_dia) ? data.sabores_del_dia : [];
  const addons = Array.isArray(data.adicionales) ? data.adicionales : [];

  return {
    products: products.map((item) => ({
      id: String(item.id),
      name: String(item.nombre ?? item.name ?? "Producto"),
      description: String(item.descripcion ?? item.description ?? ""),
      price: Number(item.precio ?? item.price),
      category: String(item.categoria ?? item.category ?? "General"),
      available: item.disponible !== false && item.available !== false,
      requiresFlavor: item.requiere_sabor !== false && item.requires_flavor !== false,
      stockDisponible: toOptionalInt(item.stock_disponible),
      disponibilidadAproximada: toOptionalInt(item.disponibilidad_aproximada),
      disponibilidadPorSabor: normalizeDisponibilidadPorSabor(item.disponibilidad_por_sabor)
    })).filter(item => item.id && Number.isFinite(item.price) && item.price >= 0),
    flavors: flavors.map((item) => ({
      id: String(item.carga_tanque_dia_id ?? item.id),
      // Título limpio (Title Case, sin paréntesis) + detalle del licor por separado.
      name: flavorDisplayName(item),
      licor: flavorLicorLabel(item),
      description: String(item.descripcion ?? item.description ?? ""),
      available: item.disponible !== false && item.available !== false,
      colorHex: normalizeColor(item.color_hex)
    })).filter(item => item.id),
    addons: addons.map((item) => ({
      id: String(item.id),
      name: String(item.nombre ?? item.name ?? "Adicional"),
      price: Number(item.precio ?? item.price),
      available: item.disponible !== false && item.available !== false
    })).filter(item => item.id && Number.isFinite(item.price) && item.price >= 0)
  };
}

/**
 * Pinta los chips de categoría (orden COMPUESTO -> DIRECTO -> ADICIONAL).
 * @returns {void}
 */
export function renderCategories() {
  const categorias = [...new Set(state.products.map(item => item.category))]
    .sort((a, b) => categoriaPeso(a) - categoriaPeso(b));
  const categories = ["Todos", ...categorias];
  elements.categoryList.replaceChildren();
  categories.forEach(category => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `category-chip${state.category === category ? " is-active" : ""}`;
    button.textContent = category;
    button.addEventListener("click", () => {
      state.category = category;
      renderCategories();
      renderProducts();
    });
    elements.categoryList.append(button);
  });
}

/**
 * Pinta la grilla de productos visibles (filtro por categoría/búsqueda). La única
 * señal de disponibilidad es la píldora "Agotado" del DIRECTO sin stock.
 * @returns {void}
 */
export function renderProducts() {
  const query = state.query.trim().toLocaleLowerCase("es");
  const visible = state.products
    .filter(product => {
      const matchesCategory = state.category === "Todos" || product.category === state.category;
      const matchesQuery = `${product.name} ${product.description}`.toLocaleLowerCase("es").includes(query);
      return matchesCategory && matchesQuery;
    })
    // Agrupación por categoría (COMPUESTO -> DIRECTO -> ADICIONAL) con sort ESTABLE:
    // dentro de cada categoría se conserva el orden que envía el backend
    // (orden_menu manual + más vendidos 30d).
    .sort((a, b) => categoriaPeso(a.category) - categoriaPeso(b.category));

  elements.productGrid.replaceChildren();
  visible.forEach(product => {
    const categoria = String(product.category ?? "").toUpperCase();
    const esDirecto = categoria === "DIRECTO";
    const esAdicional = categoria === "ADICIONAL";
    // Tope de stock DIRECTO: sin unidades la tarjeta queda deshabilitada (no se puede sumar).
    const stockDirecto = Number.isFinite(product.stockDisponible) ? product.stockDisponible : 0;
    const agotado = esDirecto && stockDirecto <= 0;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "product-card";
    button.disabled = !product.available || agotado;

    // Fila superior: etiqueta de categoría (izq.) + píldora de stock (der.).
    // Píldora EXCLUSIVA de DIRECTO y ADICIONAL: COMPUESTO queda limpio.
    const top = document.createElement("div");
    top.className = "product-card-top";
    const category = document.createElement("span");
    category.className = "product-category";
    category.textContent = product.category;
    top.append(category);
    if (esDirecto) {
      const flag = document.createElement("span");
      flag.className = "product-flag";
      if (agotado) {
        flag.classList.add("is-empty");
        flag.textContent = "Agotado";
      } else {
        // Verde suave con stock holgado (> 2); ámbar cuando queda poco (1–2).
        flag.classList.add(stockDirecto > 2 ? "is-ok" : "is-low");
        flag.textContent = `${stockDirecto} disp.`;
      }
      top.append(flag);
    } else if (esAdicional && Number.isFinite(product.disponibilidadAproximada)) {
      // ADICIONAL: píldora informativa (best-effort). En `0 disp.` la tarjeta NO se
      // deshabilita ni se bloquea el `+`: los adicionales siempre son vendibles.
      const flag = document.createElement("span");
      flag.className = "product-flag";
      flag.classList.add(product.disponibilidadAproximada > 2 ? "is-ok" : "is-low");
      flag.textContent = `${product.disponibilidadAproximada} disp.`;
      top.append(flag);
    }

    const name = document.createElement("h3");
    name.className = "product-name";
    name.textContent = product.name;
    const bottom = document.createElement("div");
    bottom.className = "product-bottom";
    const price = document.createElement("span");
    price.className = "product-price";
    price.textContent = (product.available && !agotado) ? formatPrice(product.price) : "No disponible";
    const add = document.createElement("span");
    add.className = "product-add";
    add.setAttribute("aria-hidden", "true");
    add.textContent = "+";
    bottom.append(price, add);
    button.append(top, name, bottom);
    button.addEventListener("click", () => openProductDialog(product));
    elements.productGrid.append(button);
  });

  elements.menuEmpty.hidden = visible.length > 0;
  if (elements.menuCount) elements.menuCount.textContent = String(state.products.filter(item => item.available).length);
}

/**
 * Pinta las opciones de "Sabor del día" (checkbox + nombre + licor + disponibilidad).
 * Permite combinar entre 1 y `MAX_FLAVORS` sabores sobre el mismo producto COMPUESTO.
 * @param {string[]} [selectedIds=[]] Sabores preseleccionados (restaura la multi-selección).
 * @param {Object|null} [product=null] Producto activo (aporta `disponibilidadPorSabor`).
 * @returns {void}
 */
export function renderFlavors(selectedIds = [], product = null) {
  const selected = Array.isArray(selectedIds) ? selectedIds.map(String) : [];
  elements.flavorOptions.replaceChildren();
  const available = state.flavors.filter(item => item.available);
  if (!available.length) {
    const message = document.createElement("p");
    message.className = "field-hint";
    message.textContent = "No hay sabores disponibles registrados para hoy.";
    elements.flavorOptions.append(message);
    updateFlavorStatus();
    return;
  }
  available.forEach(flavor => {
    const label = document.createElement("label");
    label.className = "flavor-option";

    const input = document.createElement("input");
    input.type = "checkbox";
    input.name = "selected-flavor";
    input.value = flavor.id;
    input.checked = selected.includes(flavor.id);
    input.className = "flavor-input";
    input.addEventListener("change", () => handleFlavorToggle(input));

    // Columna izquierda: check cuadrado redondeado (borde y fondo verde bosque al marcar).
    const check = document.createElement("span");
    check.className = "flavor-check";
    check.setAttribute("aria-hidden", "true");

    // Columna central: título (Title Case) + detalle del licor.
    const copy = document.createElement("span");
    copy.className = "flavor-copy";
    const name = document.createElement("strong");
    name.className = "flavor-name";
    name.textContent = flavor.name;
    const licor = document.createElement("small");
    licor.className = "flavor-licor";
    licor.textContent = flavor.licor || "Sin licor";
    copy.append(name, licor);

    // Columna derecha: píldora "N disp." tintada con el color del sabor.
    const cantidadRaw = product?.disponibilidadPorSabor?.[flavor.id];
    const cantidad = Number.isFinite(cantidadRaw) ? Math.max(0, Math.floor(cantidadRaw)) : null;

    label.append(input, check, copy);
    if (cantidad !== null) {
      const avail = document.createElement("span");
      avail.className = "flavor-avail";
      avail.style.setProperty("--flavor-color", flavor.colorHex || DEFAULT_FLAVOR_COLOR);
      if (cantidad === 0) avail.classList.add("is-empty");
      const dot = document.createElement("i");
      dot.className = "flavor-avail-dot";
      dot.setAttribute("aria-hidden", "true");
      avail.append(dot, document.createTextNode(`${cantidad} disp.`));
      label.append(avail);
    }

    elements.flavorOptions.append(label);
  });
  updateFlavorStatus();
}

/**
 * Alterna un sabor respetando el tope `MAX_FLAVORS` (impide marcar un 4º y avisa).
 * @param {HTMLInputElement} input Checkbox que disparó el cambio.
 * @returns {void}
 */
function handleFlavorToggle(input) {
  const marcados = getSelectedFlavorIds();
  if (marcados.length > MAX_FLAVORS) {
    input.checked = false;
    showToast("Puedes combinar máximo 3 sabores.", "error");
  }
  updateFlavorStatus();
  updateModalPrice();
}

/**
 * Actualiza el encabezado de `#flavor-section` (píldora de estado + hint) según la selección.
 * @returns {void}
 */
function updateFlavorStatus() {
  const count = getSelectedFlavorIds().length;
  const status = $(".flavor-status", elements.dialog);
  const hint = $("#flavor-hint", elements.dialog);
  if (status) {
    const etiqueta = count === 0
      ? "Obligatorio"
      : count === 1
        ? "1 sabor"
        : count === 2
          ? "Combinado · 2 sabores (50/50)"
          : "Combinado · 3 sabores (33/33/33)";
    status.textContent = etiqueta;
    status.classList.toggle("is-required", count === 0);
    status.classList.toggle("is-ready", count > 0);
  }
  if (hint) {
    const textos = {
      0: "Elige 1 sabor o combina hasta 3.",
      1: "Puedes combinar hasta 3 sabores.",
      2: "Combinación 50/50 de 2 sabores.",
      3: "Combinación 33/33/33 de 3 sabores."
    };
    hint.textContent = textos[count] ?? textos[0];
  }
}

/**
 * Pinta las opciones de adicionales (excluye el producto activo para que un
 * ADICIONAL no se ofrezca a sí mismo).
 * @param {string[]} [selectedIds=[]] Ids de adicionales preseleccionados.
 * @returns {void}
 */
export function renderAddons(selectedIds = []) {
  elements.addonOptions.replaceChildren();
  state.addons
    .filter(item => item.available && item.id !== state.activeProduct?.id)
    .forEach(addon => {
    const label = document.createElement("label");
    label.className = "addon-option";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.name = "selected-addon";
    input.value = addon.id;
    input.checked = selectedIds.includes(addon.id);
    input.addEventListener("change", updateModalPrice);
    const copy = document.createElement("span");
    copy.className = "addon-copy";
    const name = document.createElement("strong");
    name.textContent = addon.name;
    copy.append(name);
    const price = document.createElement("span");
    price.className = "addon-price";
    price.textContent = `+ ${formatPrice(addon.price)}`;
    label.append(input, copy, price);
    elements.addonOptions.append(label);
  });
}

/**
 * Abre el configurador del producto (llena sabores/adicionales y cantidad).
 * @param {Object} product Producto seleccionado.
 * @param {Object|null} [line=null] Línea de carrito en edición.
 * @returns {void}
 */
export function openProductDialog(product, line = null) {
  state.activeProduct = product;
  state.editingLineId = line?.lineId ?? null;
  state.modalQuantity = line?.quantity ?? 1;
  // El stock del DIRECTO limita la cantidad inicial (cupo = stock - ya en carrito).
  if (esProductoDirecto(product)) {
    const maxLinea = Math.min(CONFIG.maxQuantityPerLine, maxDisponibleProducto(product));
    state.modalQuantity = Math.max(1, Math.min(state.modalQuantity, maxLinea));
  }

  elements.dialogName.textContent = product.name;
  elements.dialogDescription.textContent = product.description;
  elements.itemNote.value = line?.note ?? "";
  elements.quantityValue.textContent = String(state.modalQuantity);
  elements.flavorSection.hidden = !product.requiresFlavor;
  // La sección "Adicionales" del modal es EXCLUSIVA de COMPUESTO: nunca se muestra
  // en DIRECTO ni en ADICIONAL. Se oculta además si no quedan otras opciones.
  const otrosAdicionales = state.addons.filter(
    item => item.available && item.id !== product.id
  );
  elements.addonsSection.hidden = !esProductoCompuesto(product) || otrosAdicionales.length === 0;
  renderFlavors(line?.flavorIds ?? (line?.flavorId ? [line.flavorId] : []), product);
  renderAddons(line?.addonIds ?? []);
  // Etiqueta del botón del pie (el precio se concatena en updateModalPrice).
  elements.saveProduct.dataset.label = line ? "Guardar cambios" : "Agregar a comanda";
  updateModalPrice();
  if (typeof elements.dialog.showModal === "function") elements.dialog.showModal();
  else showToast("Tu navegador no permite abrir el configurador.", "error");
}

/**
 * Ids de los sabores marcados en el modal (0 a `MAX_FLAVORS`).
 * @returns {string[]} Ids de sabores seleccionados.
 */
function getSelectedFlavorIds() {
  return $$('input[name="selected-flavor"]:checked', elements.flavorOptions).map(input => input.value);
}

/**
 * Ids de adicionales marcados en el modal.
 * @returns {string[]} Ids de adicionales seleccionados.
 */
function getSelectedAddonIds() {
  return $$('input[name="selected-addon"]:checked', elements.addonOptions).map(input => input.value);
}

/**
 * Precio total del modal (producto + adicionales × cantidad).
 * @returns {number} Total estimado.
 */
function calculateModalPrice() {
  const product = state.activeProduct;
  if (!product) return 0;
  const addonsPrice = getSelectedAddonIds().reduce((sum, id) => {
    const addon = state.addons.find(item => item.id === id);
    return sum + (addon?.price || 0);
  }, 0);
  return (product.price + addonsPrice) * state.modalQuantity;
}

/**
 * ¿La categoría del producto es DIRECTO?
 * @param {Object} product Producto.
 * @returns {boolean} `true` si es DIRECTO.
 */
export function esProductoDirecto(product) {
  return String(product?.category ?? "").toUpperCase() === "DIRECTO";
}

/**
 * ¿La categoría del producto es COMPUESTO?
 * @param {Object} product Producto.
 * @returns {boolean} `true` si es COMPUESTO.
 */
export function esProductoCompuesto(product) {
  return String(product?.category ?? "").toUpperCase() === "COMPUESTO";
}

/**
 * Cupo máximo de una línea para el producto activo. En DIRECTO nunca puede superar
 * el stock disponible menos las unidades de ese mismo producto ya en el carrito
 * (excluyendo la línea que se está editando, si aplica).
 * @param {Object} product Producto.
 * @returns {number} Unidades máximas permitidas en el modal.
 */
export function maxDisponibleProducto(product) {
  if (!esProductoDirecto(product)) return CONFIG.maxQuantityPerLine;
  const stock = Number.isFinite(product?.stockDisponible) ? product.stockDisponible : 0;
  const enCarrito = state.cart
    .filter(line => line.productId === product.id && line.lineId !== state.editingLineId)
    .reduce((sum, line) => sum + line.quantity, 0);
  return Math.max(0, stock - enCarrito);
}

/**
 * Refleja en el modal cuánto queda del producto DIRECTO (o el texto genérico).
 * @returns {void}
 */
function updateModalAvailability() {
  if (!elements.quantityAvail) return;
  const product = state.activeProduct;
  elements.quantityAvail.textContent = esProductoDirecto(product)
    ? `${maxDisponibleProducto(product)} disp.`
    : "Unidades de este producto";
}

/**
 * Actualiza el botón del pie ("Etiqueta · $precio") y la disponibilidad del modal.
 * @returns {void}
 */
export function updateModalPrice() {
  // Botón del pie: "Etiqueta · $precio" (se actualiza al marcar adicionales o cantidad).
  const label = elements.saveProduct.dataset.label || "Agregar a comanda";
  elements.saveProduct.textContent = `${label} · ${formatPrice(calculateModalPrice())}`;
  updateModalAvailability();
}

/**
 * Guarda (crea o actualiza) la línea del producto activo en el carrito.
 * @returns {void}
 */
export function saveProductToCart() {
  const product = state.activeProduct;
  if (!product) return;
  const flavorIds = product.requiresFlavor ? getSelectedFlavorIds() : [];
  if (product.requiresFlavor && flavorIds.length === 0) {
    showToast("Selecciona al menos un sabor disponible para continuar.", "error");
    return;
  }
  if (flavorIds.length > MAX_FLAVORS) {
    showToast("Puedes combinar máximo 3 sabores.", "error");
    return;
  }
  const sabores = flavorIds
    .map(id => state.flavors.find(item => item.id === id))
    .filter(Boolean);
  if (product.requiresFlavor && (sabores.length !== flavorIds.length || sabores.some(item => !item.available))) {
    showToast("Algún sabor seleccionado ya no está disponible. Actualiza el menú.", "error");
    return;
  }

  const addonIds = getSelectedAddonIds();
  const line = {
    lineId: state.editingLineId || createId(),
    productId: product.id,
    productName: product.name,
    unitPrice: product.price,
    quantity: state.modalQuantity,
    flavorIds,
    // Nombre combinado (\"Sabor A + Sabor B\") para la vista de Comanda.
    flavorName: sabores.length ? sabores.map(item => item.name).join(" + ") : null,
    addonIds,
    addons: addonIds.map(id => state.addons.find(item => item.id === id)).filter(Boolean),
    note: elements.itemNote.value.trim()
  };

  const existingIndex = state.cart.findIndex(item => item.lineId === line.lineId);
  if (existingIndex >= 0) state.cart[existingIndex] = line;
  else state.cart.push(line);

  elements.dialog.close();
  // Render del carrito delegado en el orquestador vía hook (evita dependencia circular).
  hooks.renderCart();
  showToast(existingIndex >= 0 ? "Producto actualizado." : "Producto agregado a la comanda.");
}
