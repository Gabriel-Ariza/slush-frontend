/**
 * @module admin/dom
 * Helpers técnicos de acceso al DOM compartidos por los módulos del Admin.
 */

/**
 * `querySelector` corto.
 * @param {string} sel Selector CSS.
 * @param {ParentNode} [root=document] Raíz de búsqueda.
 * @returns {Element|null} Primer elemento coincidente.
 */
export function $(sel, root = document) {
  return root.querySelector(sel);
}

/**
 * `querySelectorAll` corto que devuelve un array real.
 * @param {string} sel Selector CSS.
 * @param {ParentNode} [root=document] Raíz de búsqueda.
 * @returns {Element[]} Lista de elementos coincidentes.
 */
export function $$(sel, root = document) {
  return Array.from(root.querySelectorAll(sel));
}
