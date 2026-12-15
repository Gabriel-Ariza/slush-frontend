/**
 * @module tma/views/merma
 * Fase 3.4 (cont.) — Vista Merma (exclusiva de ADMIN/SUPER_ADMIN): pestañas de
 * granizado/empaque/toppings y bottom-sheet ligero para registrar mermas.
 */
import {
  state, MERMA_TABS, MERMA_MOTIVOS, SUBCATEGORIA_LABELS, MERMA_MOTIVO_OTRO, toTitleCase,
  flavorDisplayName, flavorLicorLabel, normalizeColor, fmtVolumen, fmtCantidadInsumo, hooks
} from "../config.js";
import { elements } from "../dom.js";
import { api } from "../api-client.js";
import { showToast } from "../ui/toast.js";

/**
 * Etiqueta de subcategoría (o respaldo por tipo si el insumo no la trae).
 * @param {Object} item Insumo de barra.
 * @returns {string} Etiqueta legible de la subcategoría.
 */
function subcategoriaLabel(item) {
  const clave = String(item?.subcategoria ?? "").trim().toUpperCase();
  if (clave && SUBCATEGORIA_LABELS[clave]) return SUBCATEGORIA_LABELS[clave];
  if (clave) return toTitleCase(clave.replace(/_/g, " ").toLowerCase());
  return String(item?.tipo_insumo ?? "").toUpperCase() === "EMPAQUE"
    ? "Empaque"
    : "Materia prima";
}

/**
 * Semáforo de la píldora de stock frente a `stock_minimo` (siempre `stock_actual > 0`):
 * verde holgado (> 1.25×), ámbar rozando el mínimo (±25 %) y rojo crítico (< 0.75×).
 * @param {number} stockActual Stock actual.
 * @param {number} stockMinimo Stock mínimo.
 * @returns {"ok"|"low"|"critical"} Tono de la píldora.
 */
function stockTone(stockActual, stockMinimo) {
  const stock = Number(stockActual) || 0;
  const minimo = Number(stockMinimo) || 0;
  if (minimo <= 0 || stock > minimo * 1.25) return "ok";
  if (stock >= minimo * 0.75) return "low";
  return "critical";
}

/**
 * `tipo_insumo` correspondiente a la pestaña actual (EMPAQUE / MATERIA_PRIMA / null).
 * @returns {string|null} Tipo de insumo o `null`.
 */
function mermaTipoInsumo() {
  if (state.mermaTab === "empaque") return "EMPAQUE";
  if (state.mermaTab === "materia") return "MATERIA_PRIMA";
  return null;
}

/**
 * Carga tanques + insumos mermables y repinta la vista Merma.
 * @returns {Promise<void>}
 */
export async function refreshMerma() {
  if (elements.mermaUpdated) elements.mermaUpdated.textContent = "Actualizando…";
  try {
    const [tanks, insumos] = await Promise.all([api.loadTanks(), api.loadInsumosMerma()]);
    state.tanks = Array.isArray(tanks) ? tanks : [];
    state.mermaInsumos = Array.isArray(insumos) ? insumos : [];
    renderMermaPills();
    renderMermaList();
    if (elements.mermaUpdated) elements.mermaUpdated.textContent = "En vivo";
  } catch (error) {
    showToast(error.message || "No se pudo cargar la vista de merma.", "error");
  }
}

/**
 * Pinta las píldoras de pestaña de merma (Granizado / Vasos y empaques / Dulces y toppings).
 * @returns {void}
 */
export function renderMermaPills() {
  if (!elements.mermaPills) return;
  elements.mermaPills.replaceChildren();
  MERMA_TABS.forEach(tab => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `category-chip${state.mermaTab === tab.key ? " is-active" : ""}`;
    button.textContent = tab.label;
    button.addEventListener("click", () => {
      state.mermaTab = tab.key;
      state.mermaQuery = "";
      renderMermaPills();
      renderMermaList();
    });
    elements.mermaPills.append(button);
  });
}

/**
 * Pinta la lista de la pestaña activa (tanques en "granizado"; insumos con buscador).
 * @returns {void}
 */
export function renderMermaList() {
  if (!elements.mermaList) return;
  elements.mermaList.replaceChildren();
  if (state.mermaTab === "granizado") {
    renderMermaTanques();
    return;
  }
  if (state.mermaTab === "materia") {
    const search = document.createElement("input");
    search.type = "search";
    search.className = "merma-search";
    search.placeholder = "Buscar topping…";
    search.value = state.mermaQuery;
    search.addEventListener("input", () => {
      state.mermaQuery = search.value;
      renderMermaCards();
    });
    elements.mermaList.append(search);
  }
  const cards = document.createElement("div");
  cards.className = "merma-list";
  cards.id = "merma-cards";
  elements.mermaList.append(cards);
  renderMermaCards();
}

/**
 * Pinta las tarjetas de merma de granizado (una por tanque).
 * @returns {void}
 */
function renderMermaTanques() {
  state.tanks.forEach(tank => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "merma-card";
    card.style.setProperty("--flavor-color", normalizeColor(tank.color_hex));
    const top = document.createElement("div");
    top.className = "merma-card-top";
    const name = document.createElement("strong");
    name.className = "merma-name";
    name.textContent = `${flavorDisplayName(tank)} · T${tank.numero_tanque}`;
    const qty = document.createElement("span");
    qty.className = `merma-qty${Number(tank.ml_esperados) > 0 ? "" : " is-nostock"}`;
    qty.textContent = fmtVolumen(tank.ml_esperados);
    top.append(name, qty);
    const sub = document.createElement("small");
    sub.className = "merma-sub";
    sub.textContent = `${flavorLicorLabel(tank)} · Máquina ${tank.maquina_id}`;
    card.append(top, sub);
    card.addEventListener("click", () => openMermaSheet("granizado", "tanque", tank));
    elements.mermaList.append(card);
  });
  const vacio = state.tanks.length === 0;
  if (elements.mermaEmpty) elements.mermaEmpty.hidden = !vacio;
  elements.mermaList.hidden = vacio;
}

/**
 * Pinta las tarjetas de insumos de la pestaña (empaque/materia) con semáforo de stock.
 * @returns {void}
 */
function renderMermaCards() {
  const cont = document.getElementById("merma-cards");
  if (!cont) return;
  cont.replaceChildren();
  const tipo = mermaTipoInsumo();
  const q = state.mermaQuery.trim().toLocaleLowerCase("es");
  const insumos = state.mermaInsumos.filter(item => {
    if (String(item.tipo_insumo).toUpperCase() !== tipo) return false;
    if (!q) return true;
    return String(item.nombre).toLocaleLowerCase("es").includes(q);
  });
  insumos.forEach(item => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "merma-card";
    const top = document.createElement("div");
    top.className = "merma-card-top";
    const name = document.createElement("strong");
    name.className = "merma-name";
    name.textContent = item.nombre;
    const qty = document.createElement("span");
    const sinStock = Number(item.stock_actual) <= 0;
    // Semáforo calibrado a `stock_minimo` (verde/ámbar/rojo). El backend ya filtra
    // `stock_actual > 0`, así que el rojo sigue siendo mermable hasta agotarse.
    const tone = stockTone(item.stock_actual, item.stock_minimo);
    qty.className = `merma-qty is-${sinStock ? "nostock" : tone}`;
    qty.textContent = fmtCantidadInsumo(item.unidad_medida, item.stock_actual);
    top.append(name, qty);
    const sub = document.createElement("small");
    sub.className = "merma-sub";
    sub.textContent = subcategoriaLabel(item);
    card.append(top, sub);
    card.addEventListener("click", () => openMermaSheet(state.mermaTab === "empaque" ? "empaque" : "materia", "insumo", item));
    cont.append(card);
  });
  const vacio = insumos.length === 0;
  if (elements.mermaEmpty) elements.mermaEmpty.hidden = !vacio;
  elements.mermaList.hidden = state.mermaTab === "empaque" && vacio;
  if (state.mermaTab === "materia") elements.mermaList.hidden = false;
}

/**
 * Cierra el bottom-sheet de merma.
 * @returns {void}
 */
export function closeMermaSheet() {
  if (elements.mermaSheet) elements.mermaSheet.hidden = true;
  state.activeMerma = null;
}

/**
 * Abre el bottom-sheet de merma para un tanque o un insumo.
 * @param {string} tabKey Pestaña de motivos ("granizado" | "empaque" | "materia").
 * @param {"tanque"|"insumo"} kind Tipo de objetivo.
 * @param {Object} item Tanque o insumo seleccionado.
 * @returns {void}
 */
export function openMermaSheet(tabKey, kind, item) {
  state.activeMerma = { tab: tabKey, kind, item };
  if (elements.mermaSheetTitle) {
    elements.mermaSheetTitle.textContent = kind === "tanque"
      ? `${flavorDisplayName(item)} · T${item.numero_tanque}`
      : item.nombre;
  }
  if (elements.mermaSheetEyebrow) {
    elements.mermaSheetEyebrow.textContent = kind === "tanque"
      ? "MERMA DE GRANIZADO"
      : (String(item.tipo_insumo).toUpperCase() === "EMPAQUE" ? "MERMA DE EMPAQUE" : "MERMA DE TOPPING");
  }
  if (elements.mermaSheetSubtitle) {
    elements.mermaSheetSubtitle.textContent = kind === "tanque"
      ? `${flavorLicorLabel(item)} · ${fmtVolumen(item.ml_esperados)} disponibles`
      : `Disponible: ${fmtCantidadInsumo(item.unidad_medida, item.stock_actual)}`;
  }
  renderMermaSheetBody();
  if (elements.mermaSheet) elements.mermaSheet.hidden = false;
}

/**
 * Pinta el cuerpo del bottom-sheet: cantidad a mermar (chips + manual), motivo y confirmar.
 * @returns {void}
 */
function renderMermaSheetBody() {
  const body = elements.mermaSheetBody;
  if (!body || !state.activeMerma) return;
  const { tab, kind, item } = state.activeMerma;
  body.replaceChildren();

  // 1) Cantidad a mermar: chips rápidos + campo manual (respeta la unidad).
  const esUnidad = kind === "insumo" && String(item.unidad_medida).toUpperCase() === "UNIDAD";
  // Stock disponible real (el backend ya excluye los insumos en `0`).
  const disponible = kind === "insumo"
    ? Math.floor(Number(item.stock_actual) || 0)
    : Math.floor(Number(item.ml_esperados) || 0);
  const disponibleTxt = kind === "tanque"
    ? fmtVolumen(item.ml_esperados)
    : fmtCantidadInsumo(item.unidad_medida, item.stock_actual);
  // No se ofrece ni se permite mermar más de lo disponible.
  let cantidadChips = kind === "tanque" ? [50, 100, 200, 355]
    : (esUnidad ? [1, 2, 5, 10] : [50, 100, 200, 500]);
  cantidadChips = cantidadChips.filter(valor => valor <= disponible);
  if (!cantidadChips.length) cantidadChips = [Math.max(1, disponible)];
  const unidadTxt = kind === "tanque" ? "ml"
    : (esUnidad ? "unid." : (String(item.unidad_medida).toUpperCase() === "GR" ? "g" : "ml"));

  let seleccion = cantidadChips[0];
  const chipLabel = document.createElement("p");
  chipLabel.className = "field-hint";
  chipLabel.textContent = `Cantidad a mermar (${unidadTxt}) · disponible ${disponibleTxt}:`;
  body.append(chipLabel);

  const chipsWrap = document.createElement("div");
  chipsWrap.className = "sheet-chips";
  const chipButtons = [];
  cantidadChips.forEach(valor => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `chip${valor === seleccion ? " is-active" : ""}`;
    chip.textContent = String(valor);
    chip.addEventListener("click", () => {
      seleccion = valor;
      manualInput.value = "";
      chipButtons.forEach(b => b.classList.toggle("is-active", b === chip));
    });
    chipButtons.push(chip);
    chipsWrap.append(chip);
  });
  body.append(chipsWrap);

  const manualField = document.createElement("div");
  manualField.className = "money-field";
  const manualInput = document.createElement("input");
  manualInput.type = "number";
  manualInput.min = "1";
  manualInput.max = String(Math.max(1, disponible));
  manualInput.step = "1";
  manualInput.placeholder = `Otro valor (${unidadTxt})`;
  const manualUnit = document.createElement("span");
  manualUnit.className = "money-prefix";
  manualUnit.textContent = unidadTxt;
  manualInput.addEventListener("input", () => {
    if (Number(manualInput.value) > 0) chipButtons.forEach(b => b.classList.remove("is-active"));
  });
  manualField.append(manualInput, manualUnit);
  body.append(manualField);

  // 2) Motivo: chips (uno seleccionado) + campo libre cuando el chip es "Otro".
  const motivos = MERMA_MOTIVOS[tab] || MERMA_MOTIVOS.granizado;
  let motivo = motivos[0];
  const motivoLabel = document.createElement("p");
  motivoLabel.className = "field-hint";
  motivoLabel.textContent = "Motivo:";
  body.append(motivoLabel);

  const otroField = document.createElement("div");
  otroField.className = "money-field";
  otroField.hidden = true;
  const otroInput = document.createElement("input");
  otroInput.type = "text";
  otroInput.maxLength = 120;
  otroInput.placeholder = "Ej: cortesía cliente, se regó al servir...";
  otroField.append(otroInput);

  const motivoWrap = document.createElement("div");
  motivoWrap.className = "sheet-chips";
  const motivoButtons = [];
  motivos.forEach(texto => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `chip${texto === motivo ? " is-active" : ""}`;
    chip.textContent = texto;
    chip.addEventListener("click", () => {
      motivo = texto;
      motivoButtons.forEach(b => b.classList.toggle("is-active", b === chip));
      // El campo libre solo vive con "Otro": al cambiar de chip se oculta y limpia.
      const esOtro = texto === MERMA_MOTIVO_OTRO;
      otroField.hidden = !esOtro;
      if (!esOtro) otroInput.value = "";
    });
    motivoButtons.push(chip);
    motivoWrap.append(chip);
  });
  body.append(motivoWrap, otroField);

  // 3) Confirmar.
  const confirm = document.createElement("button");
  confirm.type = "button";
  confirm.className = "button button-primary button-block";
  confirm.textContent = "Registrar merma";
  confirm.addEventListener("click", () => {
    const manual = Math.round(Number(manualInput.value) || 0);
    const cantidad = manual > 0 ? manual : Math.round(Number(seleccion) || 0);
    if (!Number.isFinite(cantidad) || cantidad <= 0) {
      showToast("Indica una cantidad válida.", "error");
      return;
    }
    // No se puede mermar un insumo por encima de su stock (ni sin stock).
    if (kind === "insumo") {
      if (disponible <= 0) {
        showToast("Sin stock disponible para mermar.", "error");
        return;
      }
      if (cantidad > disponible) {
        showToast(`Solo hay ${disponibleTxt} disponibles. No puedes mermar ${cantidad} ${unidadTxt}.`, "error");
        return;
      }
    }
    // Motivo: si "Otro" está activo y hay texto libre, se usa ese texto.
    let motivoFinal = motivo;
    if (motivo === MERMA_MOTIVO_OTRO) {
      const libre = otroInput.value.trim();
      motivoFinal = libre || MERMA_MOTIVO_OTRO;
    }
    submitMerma(kind, item, cantidad, motivoFinal);
  });
  body.append(confirm);
}

/**
 * Registra la merma (de tanque o de insumo) y refresca las vistas.
 * @param {"tanque"|"insumo"} kind Tipo de objetivo.
 * @param {Object} item Tanque o insumo.
 * @param {number} cantidad Cantidad a mermar.
 * @param {string} motivo Motivo registrado.
 * @returns {Promise<void>}
 */
async function submitMerma(kind, item, cantidad, motivo) {
  try {
    if (kind === "tanque") {
      await api.mermaTanque({
        carga_tanque_dia_id: Number(item.id),
        ml_merma: String(cantidad),
        motivo
      });
    } else {
      await api.mermaInsumo({
        insumo_id: Number(item.id),
        cantidad: String(cantidad),
        motivo
      });
    }
    closeMermaSheet();
    const etiqueta = kind === "tanque" ? `T${item.numero_tanque}` : item.nombre;
    const medida = kind === "tanque"
      ? `${cantidad} ml`
      : fmtCantidadInsumo(item.unidad_medida, cantidad);
    showToast(`Merma registrada: ${etiqueta} · ${medida} · ${motivo}.`);
    await afterMermaAction();
  } catch (error) {
    showToast(error.message || "No se pudo registrar la merma.", "error");
  }
}

/**
 * Refresca tanques, insumos de merma y catálogo de Comandas de una sola vez.
 * @returns {Promise<void>}
 */
async function afterMermaAction() {
  await Promise.all([refreshMerma(), hooks.refreshCatalog({ forzar: true })]);
}
