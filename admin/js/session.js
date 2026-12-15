/**
 * @module admin/session
 * Gestión de la sesión del Admin (JWT + usuario) en `sessionStorage`.
 * No depende de ningún otro módulo del Admin para evitar ciclos de import.
 */

/** Clave de `sessionStorage` donde vive el JWT. */
export const LS_TOKEN = "slush_admin_token";
/** Clave de `sessionStorage` donde vive el usuario serializado. */
export const LS_USER = "slush_admin_user";

/**
 * Lee el token JWT de la sesión.
 * @returns {string} Token o cadena vacía si no existe / storage bloqueado.
 */
export function getToken() {
  try {
    return sessionStorage.getItem(LS_TOKEN) || "";
  } catch {
    return "";
  }
}

/**
 * Lee el usuario autenticado de la sesión.
 * @returns {Object|null} Usuario o `null`.
 */
export function getUser() {
  try {
    return JSON.parse(sessionStorage.getItem(LS_USER) || "null");
  } catch {
    return null;
  }
}

/**
 * Persiste token y usuario en la sesión de la pestaña.
 * @param {string} token JWT de acceso.
 * @param {Object} usuario Datos del usuario autenticado.
 * @returns {void}
 */
export function saveSession(token, usuario) {
  try {
    sessionStorage.setItem(LS_TOKEN, token);
    sessionStorage.setItem(LS_USER, JSON.stringify(usuario || null));
  } catch {
    /* storage bloqueado: la sesión solo vive en memoria de la pestaña */
  }
}

/**
 * Limpia por completo la sesión almacenada.
 * @returns {void}
 */
export function clearSession() {
  try {
    sessionStorage.removeItem(LS_TOKEN);
    sessionStorage.removeItem(LS_USER);
  } catch {
    /* noop */
  }
}

/**
 * Decodifica el payload de un JWT sin verificar la firma.
 * @param {string} token JWT.
 * @returns {Object|null} Claims del token o `null` si es inválido.
 */
export function decodeJwt(token) {
  try {
    const parts = String(token).split(".");
    if (parts.length !== 3) return null;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64 + "===".slice((b64.length + 3) % 4);
    const raw = atob(pad);
    const json = decodeURIComponent(
      raw
        .split("")
        .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
        .join("")
    );
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/**
 * Comprueba si un token sigue vigente (con 5 s de margen).
 * @param {string} token JWT.
 * @returns {boolean} `true` si no ha expirado.
 */
export function tokenValido(token) {
  const claims = decodeJwt(token);
  if (!claims || !claims.exp) return false;
  return claims.exp * 1000 > Date.now() + 5000;
}
