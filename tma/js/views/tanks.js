/**
 * @module tma/views/tanks
 * Fase 3.3 — Vista Tanques en vivo (exclusiva de ADMIN/SUPER_ADMIN): semáforo de
 * nivel y bottom-sheet de acciones (Recargar, Cambiar sabor y Cerrar).
 */
import {
  state, flavorDisplayName, flavorLicorLabel, normalizeColor, fmtVolumen, formatCapacityL, hooks
} from "../config.js";
import { elements } from "../dom.js";
import { api } from "../api-client.js";
import { showToast } from "../ui/toast.js";

/**
 * Semáforo de un tanque: "empty", "low" u "ok" según estado y porcentaje.
 * @param {Object} tank Tanque del backend.
 * @returns {"empty"|"low"|"ok"} Tono del semáforo.
 */
function tankSemaphore(tank) {
  const estado = String(tank?.estado ?? "").toUpperCase();
  const ml = Number(tank?.ml_esperados);
  const pct = Number(tank?.porcentaje);
  if (estado !== "ACTIVO" || !Number.isFinite(ml) || ml <= 0) return "empty";
  return Number.isFinite(pct) && pct > 30 ? "ok" : "low";
}

/**
 * Carga tanques + mezclas y repinta la vista Tanques.
 * @returns {Promise<void>}
 */
export async function refreshTanks() {
  if (elements.tanksUpdated) elements.tanksUpdated.textContent = "Actualizando…";
  try {
    const [tanks, mezclas] = await Promise.all([api.loadTanks(), api.loadMezclas()]);
    state.tanks = Array.isArray(tanks) ? tanks : [];
    state.mezclas = Array.isArray(mezclas) ? mezclas : [];
    renderTanks();
    if (elements.tanksUpdated) elements.tanksUpdated.textContent = "En vivo";
  } catch (error) {
    showToast(error.message || "No se pudieron cargar los tanques.", "error");
  }
}

/**
 * Pinta la lista de tanques (píldora de % tintada con el color del sabor + barra).
 * @returns {void}
 */
export function renderTanks() {
  if (!elements.tankList) return;
  elements.tankList.replaceChildren();
  state.tanks.forEach((tank) => {
    const tone = tankSemaphore(tank);
    const pct = Number.isFinite(Number(tank.porcentaje))
      ? Math.round(Number(tank.porcentaje))
      : 0;
    const card = document.createElement("button");
    card.type = "button";
    card.className = "tank-card";
    // Color REAL del sabor (hex de la mezcla) para la píldora y la barra.
    card.style.setProperty("--flavor-color", normalizeColor(tank.color_hex));

    // Fila superior: nombre limpio (flavorDisplayName) + píldora con el color real.
    const top = document.createElement("div");
    top.className = "tank-card-top";
    const name = document.createElement("strong");
    name.className = "tank-name";
    name.textContent = `${flavorDisplayName(tank)} · T${tank.numero_tanque}`;
    const pill = document.createElement("span");
    pill.className = "tank-pill";
    const pillDot = document.createElement("i");
    pillDot.className = "tank-pill-dot";
    pillDot.setAttribute("aria-hidden", "true");
    pill.append(pillDot, document.createTextNode(`${pct}%`));
    top.append(name, pill);

    // Subtítulo limpio: licor(es) + máquina, con alerta discreta si aplica.
    const metaRow = document.createElement("div");
    metaRow.className = "tank-meta-row";
    const sub = document.createElement("small");
    sub.className = "tank-sub";
    sub.textContent = `${flavorLicorLabel(tank)} · Máquina ${tank.maquina_id} · ${fmtVolumen(tank.ml_esperados)}`;
    metaRow.append(sub);
    if (tone === "empty" || tone === "low") {
      const alert = document.createElement("span");
      alert.className = `tank-alert is-${tone}`;
      alert.textContent = tone === "empty" ? "Agotado" : "Nivel bajo";
      metaRow.append(alert);
    }

    // Barra de nivel delgada tintada con el color del sabor.
    const bar = document.createElement("span");
    bar.className = "tank-level";
    const fill = document.createElement("span");
    fill.className = "tank-level-fill";
    fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    bar.append(fill);

    card.append(top, metaRow, bar);
    card.addEventListener("click", () => openTankSheet(tank));
    elements.tankList.append(card);
  });
  elements.tanksEmpty.hidden = state.tanks.length > 0;
  elements.tankList.hidden = state.tanks.length === 0;
}

/** Acción activa del bottom-sheet de tanque ("recarga" | "sabor" | "cierre"). */
let tankAction = "recarga";

/**
 * Abre el bottom-sheet de gestión de un tanque (título/subtítulo + acción por defecto).
 * @param {Object} tank Tanque seleccionado.
 * @returns {void}
 */
export function openTankSheet(tank) {
  state.activeTank = tank;
  tankAction = "recarga";
  if (elements.tankDialogTitle) {
    elements.tankDialogTitle.replaceChildren();
    const dot = document.createElement("span");
    dot.className = "tank-title-dot";
    dot.style.setProperty("--flavor-color", normalizeColor(tank.color_hex));
    dot.setAttribute("aria-hidden", "true");
    elements.tankDialogTitle.append(
      dot,
      document.createTextNode(`${flavorDisplayName(tank)} · T${tank.numero_tanque}`)
    );
  }
  if (elements.tankDialogSubtitle) {
    elements.tankDialogSubtitle.textContent = `${flavorLicorLabel(tank)} · Máquina ${tank.maquina_id} · ${fmtVolumen(tank.ml_esperados)}`;
  }
  renderTankDialog();
  if (typeof elements.tankDialog.showModal === "function") elements.tankDialog.showModal();
}

/**
 * Pinta el cuerpo del bottom-sheet: pestañas de acción + paso activo.
 * @returns {void}
 */
function renderTankDialog() {
  const body = elements.tankDialogBody;
  if (!body) return;
  body.replaceChildren();

  const tabs = document.createElement("div");
  tabs.className = "tank-action-tabs";
  [["recarga", "Recargar"], ["sabor", "Cambiar sabor"], ["cierre", "Cerrar"]].forEach(([key, label]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `tank-action-tab${tankAction === key ? " is-active" : ""}`;
    button.textContent = label;
    button.addEventListener("click", () => {
      tankAction = key;
      renderTankDialog();
    });
    tabs.append(button);
  });
  body.append(tabs);

  const panel = document.createElement("div");
  panel.className = "tank-action-body";
  if (tankAction === "recarga") renderRecargaStep(panel);
  else if (tankAction === "sabor") renderCambioSaborStep(panel);
  else renderCierreStep(panel);
  body.append(panel);
}

/**
 * Paso "Recargar": chips rápidos (500/1000/2000/3000 ml) + valor manual.
 * @param {HTMLElement} panel Contenedor del paso.
 * @returns {void}
 */
function renderRecargaStep(panel) {
  const hint = document.createElement("p");
  hint.className = "field-hint";
  hint.textContent = "Recarga mínima 10 ml. Se descuenta de la bolsa en bodega.";
  panel.append(hint);

  const chips = document.createElement("div");
  chips.className = "recarga-chips";
  [500, 1000, 2000, 3000].forEach((ml) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "fee-chip";
    chip.textContent = `${ml} ml`;
    chip.addEventListener("click", () => submitRecarga(ml));
    chips.append(chip);
  });
  panel.append(chips);

  const field = document.createElement("div");
  field.className = "money-field";
  const input = document.createElement("input");
  input.type = "number";
  input.min = "10";
  input.step = "1";
  input.placeholder = "Otro valor (ml)";
  const unit = document.createElement("span");
  unit.className = "money-prefix";
  unit.textContent = "ml";
  field.append(input, unit);
  panel.append(field);

  const confirm = document.createElement("button");
  confirm.type = "button";
  confirm.className = "button button-primary button-block";
  confirm.textContent = "Recargar";
  confirm.addEventListener("click", () => {
    const value = Math.round(Number(input.value));
    if (!Number.isFinite(value) || value < 10) {
      showToast("La recarga mínima es de 10 ml.", "error");
      return;
    }
    submitRecarga(value);
  });
  panel.append(confirm);
}

/**
 * Paso "Cambiar sabor": buscador + tarjetas de mezcla, ml agregados y modo boleo,
 * con vista previa y confirmación. No vacía la máquina (rellenar/combinar encima).
 * @param {HTMLElement} panel Contenedor del paso.
 * @returns {void}
 */
function renderCambioSaborStep(panel) {
  const actual = state.activeTank;
  let confirmando = false;
  let payload = null;

  const draw = () => {
    panel.replaceChildren();
    if (!confirmando) {
      const hint = document.createElement("p");
      hint.className = "field-hint";
      hint.textContent = "Rellenas o combinas por encima sin vaciar la máquina. Ingresa los ml agregados con taza medidora.";
      panel.append(hint);

      const opciones = state.mezclas.filter(
        (m) => !m.archivada && String(m.id) !== String(actual.mezcla_id)
      );
      if (!opciones.length) {
        const empty = document.createElement("p");
        empty.className = "field-hint";
        empty.textContent = "No hay otras bolsas de mezcla disponibles.";
        panel.append(empty);
        return;
      }

      // Búsqueda rápida de sabor (input compacto arriba de la lista).
      const search = document.createElement("input");
      search.type = "search";
      search.className = "flavor-search";
      search.placeholder = "Buscar sabor…";
      search.autocomplete = "off";
      panel.append(search);

      // Lista scrolleable de tarjetas táctiles (estilo .flavor-option de Fase 3.1).
      const list = document.createElement("div");
      list.className = "flavor-picker";
      panel.append(list);

      // Mililitros AGREGADOS con taza medidora (se autocompletan al elegir la bolsa).
      const label = document.createElement("label");
      label.className = "field-label-inline";
      label.textContent = "Mililitros agregados (taza medidora)";
      panel.append(label);
      const mlField = document.createElement("div");
      mlField.className = "money-field";
      const mlInput = document.createElement("input");
      mlInput.type = "number";
      mlInput.min = "1";
      mlInput.step = "1";
      mlInput.placeholder = "ml";
      const mlUnit = document.createElement("span");
      mlUnit.className = "money-prefix";
      mlUnit.textContent = "ml";
      mlField.append(mlInput, mlUnit);
      panel.append(mlField);

      // Modo boleo (por defecto): rellenar/combinar encima conservando el remanente.
      const modoLabel = document.createElement("label");
      modoLabel.className = "choice-option";
      const modoInput = document.createElement("input");
      modoInput.type = "checkbox";
      modoInput.checked = true;
      const modoCopy = document.createElement("span");
      modoCopy.className = "choice-copy";
      const modoStrong = document.createElement("strong");
      modoStrong.textContent = "Rellenar y combinar encima";
      const modoSmall = document.createElement("small");
      modoSmall.textContent = "Conserva el remanente del sabor anterior en el tanque.";
      modoCopy.append(modoStrong, modoSmall);
      modoLabel.append(modoInput, modoCopy);
      panel.append(modoLabel);

      // Vista previa del total resultante (remanente + agregados) antes de confirmar.
      const remanente = Math.max(0, Math.round(Number(actual.ml_esperados) || 0));
      const preview = document.createElement("p");
      preview.className = "confirm-summary";
      const actualizarPreview = () => {
        const agregado = Math.max(0, Math.round(Number(mlInput.value) || 0));
        const total = modoInput.checked ? remanente + agregado : agregado;
        preview.textContent = modoInput.checked
          ? `Remanente ${fmtVolumen(remanente)} + ${fmtVolumen(agregado)} = ${fmtVolumen(total)} en el tanque.`
          : `El tanque arranca desde cero con ${fmtVolumen(agregado)}.`;
      };
      mlInput.addEventListener("input", actualizarPreview);
      modoInput.addEventListener("change", actualizarPreview);
      actualizarPreview();
      panel.append(preview);

      let seleccionId = null;

      const renderLista = () => {
        const q = search.value.trim().toLocaleLowerCase("es");
        // Orden inteligente: primero con stock (alfabético), al final las de 0 ml.
        const ordenadas = [...opciones].sort((a, b) => {
          const aSin = Number(a.stock_ml) > 0 ? 0 : 1;
          const bSin = Number(b.stock_ml) > 0 ? 0 : 1;
          if (aSin !== bSin) return aSin - bSin;
          return flavorDisplayName(a).localeCompare(flavorDisplayName(b), "es");
        });
        list.replaceChildren();
        ordenadas
          .filter((m) => {
            if (!q) return true;
            return `${flavorDisplayName(m)} ${flavorLicorLabel(m)}`
              .toLocaleLowerCase("es")
              .includes(q);
          })
          .forEach((m) => {
            const stock = Number(m.stock_ml) || 0;
            const card = document.createElement("button");
            card.type = "button";
            card.className = "flavor-option flavor-picker-card";
            card.disabled = stock <= 0; // 0 ml: atenuada y no seleccionable.
            if (String(seleccionId) === String(m.id)) card.classList.add("is-selected");

            // Izquierda: radio visual limpio.
            const radio = document.createElement("span");
            radio.className = "flavor-radio";
            radio.setAttribute("aria-hidden", "true");

            // Centro: nombre limpio + licor y capacidad de bolsa.
            const copy = document.createElement("span");
            copy.className = "flavor-copy";
            const name = document.createElement("strong");
            name.className = "flavor-name";
            name.textContent = flavorDisplayName(m);
            const sub = document.createElement("small");
            sub.className = "flavor-licor";
            sub.textContent = `${flavorLicorLabel(m)} · ${formatCapacityL(m.capacidad_bolsa_ml)}`;
            copy.append(name, sub);

            // Derecha: píldora con el color del sabor + stock en bodega.
            const avail = document.createElement("span");
            avail.className = "flavor-avail";
            if (stock <= 0) {
              avail.classList.add("is-nostock");
              avail.textContent = "Sin stock";
            } else {
              avail.style.setProperty("--flavor-color", normalizeColor(m.color_hex));
              const dot = document.createElement("i");
              dot.className = "flavor-avail-dot";
              dot.setAttribute("aria-hidden", "true");
              avail.append(dot, document.createTextNode(fmtVolumen(stock)));
            }

            card.append(radio, copy, avail);
            card.addEventListener("click", () => {
              if (stock <= 0) return;
              seleccionId = m.id;
              // Autocompleta con la capacidad estándar (o el stock si es parcial).
              const cap = Number(m.capacidad_bolsa_ml) || stock;
              mlInput.value = String(Math.max(1, Math.round(Math.min(cap, stock))));
              // La vista previa se actualiza YA (no se queda en "+ 0 ml").
              actualizarPreview();
              renderLista();
            });
            list.append(card);
          });
      };
      search.addEventListener("input", renderLista);
      renderLista();

      const review = document.createElement("button");
      review.type = "button";
      review.className = "button button-primary button-block";
      review.textContent = "Revisar cambio";
      review.addEventListener("click", () => {
        if (seleccionId == null) {
          showToast("Selecciona el nuevo sabor.", "error");
          return;
        }
        const ml = Math.round(Number(mlInput.value));
        if (!Number.isFinite(ml) || ml <= 0) {
          showToast("Indica mililitros agregados válidos.", "error");
          return;
        }
        const elegida = state.mezclas.find((m) => String(m.id) === String(seleccionId));
        payload = {
          mezcla_id: Number(seleccionId),
          ml_iniciales: ml,
          conservar_remanente: modoInput.checked,
          nombre: flavorDisplayName(elegida ?? { nombre: "nuevo sabor" })
        };
        confirmando = true;
        draw();
      });
      panel.append(review);
      return;
    }

    const resumen = document.createElement("p");
    resumen.className = "confirm-summary";
    const remanenteConfirm = Math.max(0, Math.round(Number(actual.ml_esperados) || 0));
    const totalFinal = payload.conservar_remanente
      ? remanenteConfirm + payload.ml_iniciales
      : payload.ml_iniciales;
    resumen.textContent = payload.conservar_remanente
      ? `Cambiar T${actual.numero_tanque} a "${payload.nombre}": agregas ${fmtVolumen(payload.ml_iniciales)} sobre el remanente · total ${fmtVolumen(totalFinal)}.`
      : `Cambiar T${actual.numero_tanque} a "${payload.nombre}": el tanque arranca desde cero con ${fmtVolumen(payload.ml_iniciales)}.`;
    panel.append(resumen);

    const ok = document.createElement("button");
    ok.type = "button";
    ok.className = "button button-primary button-block";
    ok.textContent = "✅ Confirmar";
    ok.addEventListener("click", () => submitCambioSabor(payload));
    panel.append(ok);

    const no = document.createElement("button");
    no.type = "button";
    no.className = "button button-secondary button-block";
    no.textContent = "Cancelar";
    no.addEventListener("click", () => {
      confirmando = false;
      draw();
    });
    panel.append(no);
  };
  draw();
}

/**
 * Paso "Cerrar": lectura del balde medidor + confirmación (audita merma si aplica).
 * @param {HTMLElement} panel Contenedor del paso.
 * @returns {void}
 */
function renderCierreStep(panel) {
  const actual = state.activeTank;
  let confirmando = false;
  let mlCierre = Math.round(Number(actual.ml_esperados));

  const draw = () => {
    panel.replaceChildren();
    if (!confirmando) {
      const hint = document.createElement("p");
      hint.className = "field-hint";
      hint.textContent = "Lectura del balde medidor para auditar el cierre.";
      panel.append(hint);
      const field = document.createElement("div");
      field.className = "money-field";
      const input = document.createElement("input");
      input.type = "number";
      input.min = "0";
      input.value = String(mlCierre);
      const unit = document.createElement("span");
      unit.className = "money-prefix";
      unit.textContent = "ml";
      field.append(input, unit);
      panel.append(field);

      const review = document.createElement("button");
      review.type = "button";
      review.className = "button button-primary button-block";
      review.textContent = "Revisar cierre";
      review.addEventListener("click", () => {
        const value = Math.round(Number(input.value));
        if (!Number.isFinite(value) || value < 0) {
          showToast("Indica mililitros del balde válidos.", "error");
          return;
        }
        mlCierre = value;
        confirmando = true;
        draw();
      });
      panel.append(review);
      return;
    }

    const resumen = document.createElement("p");
    resumen.className = "confirm-summary";
    resumen.textContent = `Cerrar T${actual.numero_tanque} con ${mlCierre} ml en el balde. El resultado se audita (merma si aplica).`;
    panel.append(resumen);

    const ok = document.createElement("button");
    ok.type = "button";
    ok.className = "button button-primary button-block";
    ok.textContent = "✅ Confirmar";
    ok.addEventListener("click", () => submitCierre(mlCierre));
    panel.append(ok);

    const no = document.createElement("button");
    no.type = "button";
    no.className = "button button-secondary button-block";
    no.textContent = "Cancelar";
    no.addEventListener("click", () => {
      confirmando = false;
      draw();
    });
    panel.append(no);
  };
  draw();
}

/**
 * Refresca la vista Tanques y el catálogo: la pestaña Comandas queda sincronizada.
 * @returns {Promise<void>}
 */
async function afterTankAction() {
  await Promise.all([refreshTanks(), hooks.refreshCatalog({ forzar: true })]);
}

/**
 * Envía la recarga de un tanque y refresca las vistas.
 * @param {number} ml Mililitros a recargar.
 * @returns {Promise<void>}
 */
async function submitRecarga(ml) {
  const tank = state.activeTank;
  if (!tank) return;
  try {
    await api.recargarTanque(tank.id, { ml_agregados: String(ml) });
    elements.tankDialog.close();
    showToast(`Recarga de ${ml} ml registrada.`);
    await afterTankAction();
  } catch (error) {
    showToast(error.message || "No se pudo recargar el tanque.", "error");
  }
}

/**
 * Envía el cambio de sabor de un tanque y refresca las vistas.
 * @param {Object} payload `{ mezcla_id, ml_iniciales, conservar_remanente }`.
 * @returns {Promise<void>}
 */
async function submitCambioSabor(payload) {
  const tank = state.activeTank;
  if (!tank) return;
  try {
    await api.cambiarSaborTanque(tank.id, {
      mezcla_id: payload.mezcla_id,
      ml_iniciales: String(payload.ml_iniciales),
      conservar_remanente: payload.conservar_remanente !== false
    });
    elements.tankDialog.close();
    showToast("Sabor cambiado en vivo.");
    await afterTankAction();
  } catch (error) {
    showToast(error.message || "No se pudo cambiar el sabor.", "error");
  }
}

/**
 * Cierra un tanque (audita el balde) y refresca las vistas.
 * @param {number} ml Mililitros medidos en el balde.
 * @returns {Promise<void>}
 */
async function submitCierre(ml) {
  const tank = state.activeTank;
  if (!tank) return;
  try {
    await api.cerrarTanque(tank.id, { ml_cierre_balde: String(ml) });
    elements.tankDialog.close();
    showToast("Tanque cerrado y auditado.");
    await afterTankAction();
  } catch (error) {
    showToast(error.message || "No se pudo cerrar el tanque.", "error");
  }
}
