/**
 * @module admin/api-client
 * Cliente HTTP del Admin (API-First). Centraliza `fetch`, el manejo de errores
 * y el registro del callback de sesión expirada (sin depender de `login.js`).
 */
import { API_BASE, state } from "./config.js";
import { getToken } from "./session.js";

/**
 * Error tipado lanzado por el cliente HTTP ante respuestas no exitosas.
 */
export class ApiError extends Error {
  /**
   * @param {string} message Mensaje de error.
   * @param {number} status Código HTTP.
   * @param {string} [code] Código de error opcional del backend.
   */
  constructor(message, status, code) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

let unauthorizedHandler = null;

/**
 * Registra el callback que se invoca cuando la sesión expira (401/403).
 * @param {(message: string) => void} fn Callback de sesión expirada.
 * @returns {void}
 */
export function setOnUnauthorized(fn) {
  unauthorizedHandler = fn;
}

/**
 * Notifica al handler registrado que la sesión expiró.
 * @param {string} message Mensaje a mostrar.
 * @returns {void}
 */
function onSessionExpired(message) {
  if (typeof unauthorizedHandler === "function") unauthorizedHandler(message);
}

/**
 * Convierte el `detail`/`message` de una respuesta de error en un texto legible.
 * Soporta el `detail` LISTA de Pydantic (422) en lugar de mostrar un genérico.
 * @param {*} detail `detail`/`message` del cuerpo de error.
 * @param {string} fallback Texto por defecto si no hay detalle útil.
 * @returns {string} Mensaje legible para el usuario.
 */
export function detalleLegible(detail, fallback) {
  if (detail == null || detail === "") return fallback;
  if (Array.isArray(detail)) {
    const partes = detail.map((e) => {
      if (typeof e === "string") return e;
      if (e && typeof e === "object") {
        const loc = Array.isArray(e.loc) ? e.loc.filter((p) => p !== "body").join(".") : "";
        const msg = e.msg || e.message || "valor inválido";
        return loc ? loc + ": " + msg : msg;
      }
      return String(e);
    });
    return partes.filter(Boolean).join(" · ") || fallback;
  }
  if (typeof detail === "object") return detail.msg || detail.message || fallback;
  return String(detail);
}

/**
 * Realiza una petición JSON a la API y devuelve el cuerpo parseado.
 * @param {string} path Ruta relativa (p. ej. "/api/v1/admin/insumos").
 * @param {Object} [options] Opciones de la petición.
 * @param {string} [options.method="GET"] Método HTTP.
 * @param {Object} [options.body] Cuerpo serializable a JSON.
 * @param {Object} [options.headers] Cabeceras extra.
 * @param {boolean} [options.auth=true] Si debe adjuntar el Bearer token.
 * @returns {Promise<*>} Cuerpo de la respuesta.
 * @throws {ApiError} Si la respuesta no es `ok`.
 */
export async function apiRequest(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  const token = getToken();
  if (token && options.auth !== false) headers.Authorization = "Bearer " + token;

  const res = await fetch(API_BASE + path, {
    method: options.method || "GET",
    headers,
    body: options.body != null ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { detail: text };
    }
  }

  if (!res.ok) {
    // Pydantic 422 llega como `detail` LISTA: lo aplanamos a un texto legible.
    const msg = detalleLegible(data && (data.detail || data.message), "Error " + res.status);
    if ((res.status === 401 || res.status === 403) && options.auth !== false) {
      onSessionExpired("Tu sesión expiró. Vuelve a iniciar sesión.");
    }
    throw new ApiError(msg, res.status, data && data.code);
  }
  return data;
}

/**
 * Carga los insumos de la sede en el estado.
 * @returns {Promise<Object[]>} Lista de insumos.
 */
export async function cargarInsumos() {
  const d = await apiRequest("/api/v1/admin/insumos");
  state.insumos = d || [];
  return d;
}

/**
 * Carga las mezclas de la sede en el estado.
 * @returns {Promise<Object[]>} Lista de mezclas.
 */
export async function cargarMezclas() {
  const d = await apiRequest("/api/v1/admin/mezclas");
  state.mezclas = d || [];
  return d;
}

/**
 * Carga los productos de la sede en el estado.
 * @returns {Promise<Object[]>} Lista de productos.
 */
export async function cargarProductos() {
  const d = await apiRequest("/api/v1/admin/productos");
  state.productos = d || [];
  return d;
}

/**
 * Carga en paralelo insumos, mezclas y productos.
 * @returns {Promise<Array<Object[]>>} Resultados combinados.
 */
export function cargarTodo() {
  return Promise.all([cargarInsumos(), cargarMezclas(), cargarProductos()]);
}
