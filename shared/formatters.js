/**
 * @module shared/formatters
 * Utilidades puras de formato y saneamiento compartidas por toda la webApp
 * (TMA y Admin). Sin dependencias externas: pueden importarse desde cualquier
 * módulo y no tocan el DOM.
 */

/**
 * Escapa una cadena para inyectarla de forma segura dentro de HTML.
 * @param {*} v Valor a escapar (cualquier tipo; se convierte a string).
 * @returns {string} Cadena escapada lista para `innerHTML`.
 */
export function esc(v) {
  return String(v == null ? "" : v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Convierte un valor a número finito, devolviendo 0 si no es válido.
 * @param {*} v Valor a convertir.
 * @returns {number} Número finito (0 por defecto).
 */
export function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Redondea a 3 decimales y devuelve una cadena sin ceros sobrantes.
 * @param {*} v Valor numérico.
 * @returns {string} Cadena numérica compacta (p. ej. "1.5").
 */
export function trimNum(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return "0";
  return String(parseFloat(n.toFixed(3)));
}

/**
 * Formatea un importe como pesos con separador de miles (p. ej. "$1.250").
 * @param {*} v Importe.
 * @returns {string} Cadena monetaria con prefijo `$` o `-$`.
 */
export function fmtMoney(v) {
  const n = Math.round(num(v));
  const s = Math.abs(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return (n < 0 ? "-$" : "$") + s;
}

/**
 * Formatea un volumen en ml, promoviendo a litros cuando es múltiplo exacto.
 * @param {*} ml Volumen en mililitros.
 * @returns {string} Cadena de volumen (p. ej. "500 ml" o "6L").
 */
export function fmtVolumen(ml) {
  const n = num(ml);
  if (n >= 1000 && Math.abs(n % 100) < 1e-9) return trimNum(n / 1000) + "L";
  return trimNum(n) + " ml";
}

/**
 * Devuelve las iniciales (máx. 2) de un nombre para avatares.
 * @param {string} nombre Nombre completo.
 * @returns {string} Iniciales en mayúsculas (p. ej. "AB").
 */
export function iniciales(nombre) {
  const partes = String(nombre || "?").trim().split(/\s+/);
  const a = (partes[0] || "?").charAt(0);
  const b = partes.length > 1 ? partes[partes.length - 1].charAt(0) : "";
  return (a + b).toUpperCase();
}

/**
 * Limpia el nombre de una mezcla quitando el prefijo "Mezcla " y el sufijo
 * "(Bolsa …)" para mostrar un nombre comercial corto.
 * @param {string} nombre Nombre original.
 * @returns {string} Nombre limpio.
 */
export function nombreMezclaLimpio(nombre) {
  return String(nombre || "")
    .replace(/^\s*Mezcla\s+/i, "")
    .replace(/\s*\(Bolsa\s+[^)]*\)\s*$/i, "")
    .trim();
}

/**
 * Crea una versión con retardo (debounce) de una función.
 * @param {Function} fn Función a retardar.
 * @param {number} [ms=160] Milisegundos de espera.
 * @returns {Function} Función envuelta que pospone su ejecución.
 */
export function debounce(fn, ms = 160) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}
