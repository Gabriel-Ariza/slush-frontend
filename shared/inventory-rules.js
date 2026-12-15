/**
 * @module shared/inventory-rules
 * Reglas de negocio del inventario compartidas (subcategorías operativas,
 * semáforo de stock y etiquetas de dominio). Fuente única de verdad para la
 * TMA y el Panel Admin, alineada con `estado_stock` del backend.
 */
import { num } from "./formatters.js";

/**
 * Subcategorías operativas por `tipo_insumo` (mismo set de la vista Merma).
 * @type {Object<string, string[]>}
 */
export const SUBCATEGORIAS = {
  EMPAQUE: ["VASOS", "PITILLOS", "ENVASES_SHOTS", "DOMOS", "CAVAS"],
  MATERIA_PRIMA: ["DULCES_GRANIZADO", "LICORES_ADICIONALES", "ESCARCHADOS_SALSAS"],
  VENTA_DIRECTA: [],
};

/** Etiqueta legible de cada estado del semáforo. */
export const ESTADO_LABEL = { OK: "OK", ALERTA: "Alerta", CRITICO: "Crítico", AGOTADO: "Agotado" };

/** Clase CSS de píldora asociada a cada estado del semáforo. */
export const ESTADO_CLASS = {
  OK: "pill--ok",
  ALERTA: "pill--alerta",
  CRITICO: "pill--critico",
  AGOTADO: "pill--agotado",
};

/** Etiqueta legible del tipo de insumo. */
export const TIPO_LABEL = {
  MATERIA_PRIMA: "Materia prima",
  EMPAQUE: "Empaque",
  VENTA_DIRECTA: "Venta directa",
};

/** Etiqueta legible de la unidad de medida. */
export const UNIDAD_LABEL = { ML: "ml", GR: "g", UNIDAD: "und" };

/** Etiqueta legible de la categoría de producto. */
export const CAT_LABEL = { COMPUESTO: "Compuesto", DIRECTO: "Venta directa", ADICIONAL: "Adicional" };

/** Etiqueta legible del rol de usuario. */
export const ROL_LABEL = {
  SUPER_ADMIN: "Super admin",
  OWNER: "Propietario",
  ADMIN: "Admin",
  EMPLEADO: "Empleado",
};

/**
 * Convierte una subcategoría técnica (MAYUS_CON_GUIONES) en etiqueta legible.
 * @param {string} s Subcategoría cruda.
 * @returns {string} Etiqueta tipo "Dulces granizado".
 */
export function subcatLabel(s) {
  if (!s) return "";
  return String(s)
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Semáforo unificado de stock (idéntico a `estado_stock` del backend).
 * OK >125 % del mínimo · ALERTA 75 %–125 % · CRITICO <75 % (con stock > 0)
 * · AGOTADO en 0.
 * @param {number|string} stock Stock actual.
 * @param {number|string} minimo Stock mínimo.
 * @returns {"OK"|"ALERTA"|"CRITICO"|"AGOTADO"} Estado del semáforo.
 */
export function estadoStock(stock, minimo) {
  const s = num(stock);
  const m = num(minimo);
  if (s <= 0) return "AGOTADO";
  if (m <= 0) return "OK";
  if (s < m * 0.75) return "CRITICO";
  if (s <= m * 1.25) return "ALERTA";
  return "OK";
}
