/**
 * @module admin/auth/login
 * Pantalla de login dual (Telegram ID + PIN y usuario + contraseña), sesión y
 * logout. No importa `main.js`: notifica el arranque vía `setOnLoginSuccess`.
 */
import { state } from "../config.js";
import { saveSession, clearSession } from "../session.js";
import { apiRequest, setOnUnauthorized } from "../api-client.js";
import { closeDrawer } from "../ui/drawer.js";
import { toast } from "../ui/toast.js";
import { btnLoading } from "../ui/primitives.js";
import { iniciales } from "../../../shared/formatters.js";
import { ROL_LABEL } from "../../../shared/inventory-rules.js";
import { $ } from "../dom.js";

/** Mensaje pendiente para la pantalla de login. */
let loginMessage = "";
/** Modo de acceso del panel: 'web' (usuario + contraseña) | 'telegram' (PIN). */
const loginState = { mode: "web", tgId: null, userName: "" };
/** Hook de arranque inyectado por `main.js` tras un login correcto. */
let onLoginSuccess = () => {};

/**
 * Registra el callback que arranca la app tras un login correcto.
 * @param {Function} fn Callback de arranque.
 * @returns {void}
 */
export function setOnLoginSuccess(fn) {
  onLoginSuccess = fn;
}

/**
 * Muestra u oculta el mensaje de error del login.
 * @param {string} msg Mensaje; vacío para limpiar.
 * @returns {void}
 */
function setLoginError(msg) {
  const box = $("#login-error");
  if (!box) return;
  if (msg) {
    box.textContent = msg;
    box.hidden = false;
  } else {
    box.textContent = "";
    box.hidden = true;
  }
}

/**
 * Lee los parámetros de login de la URL (`?tg_id=…`, `?user=…`) y fija el modo.
 * @returns {{tgId: number|null, userName: string}} Datos leídos.
 */
export function leerParametrosLogin() {
  const params = new URLSearchParams(window.location.search || "");
  const tg = (params.get("tg_id") || "").trim();
  const user = (params.get("user") || "").trim();
  if (/^\d+$/.test(tg)) loginState.tgId = Number(tg);
  loginState.userName = user;
  loginState.mode = loginState.tgId ? "telegram" : "web";
  return { tgId: loginState.tgId, userName: loginState.userName };
}

/**
 * Pinta la identidad del bloque de acceso por Telegram.
 * @returns {void}
 */
function pintarIdentidadTg() {
  const idField = $("#login-tg-id-field");
  const nameEl = $("#login-tg-user");
  const idEl = $("#login-tg-id");
  const avEl = $("#login-tg-avatar");
  if (loginState.tgId) {
    if (idField) idField.hidden = true;
    if (nameEl) nameEl.textContent = loginState.userName || "Administrador";
    if (idEl) idEl.textContent = "Telegram ID: " + loginState.tgId;
    if (avEl) avEl.textContent = iniciales(loginState.userName || "Admin");
  } else {
    if (idField) idField.hidden = false;
    if (nameEl) nameEl.textContent = "Acceso con Telegram";
    if (idEl) idEl.textContent = "Ingresa tu Telegram ID y tu PIN.";
    if (avEl) avEl.textContent = "TG";
  }
}

/**
 * Cambia el modo de acceso visible ('web' | 'telegram').
 * @param {"web"|"telegram"} modo Modo destino.
 * @returns {void}
 */
export function aplicarModoLogin(modo) {
  loginState.mode = modo;
  const tgBox = $("#login-tg");
  const webBox = $("#login-web");
  const switchTg = $("#login-switch-tg");
  if (modo === "telegram") {
    if (webBox) webBox.hidden = true;
    if (tgBox) tgBox.hidden = false;
    pintarIdentidadTg();
    const pin = $("#login-pin");
    if (pin) setTimeout(() => pin.focus(), 30);
  } else {
    if (tgBox) tgBox.hidden = true;
    if (webBox) webBox.hidden = false;
    // Enlace discreto al acceso por Telegram (por si se requiere).
    if (switchTg) switchTg.hidden = false;
    const input = $("#login-identificador");
    if (input) setTimeout(() => input.focus(), 30);
  }
}

/**
 * Muestra la pantalla de login y oculta la app.
 * @param {string} [message] Mensaje de error/información a mostrar.
 * @returns {void}
 */
export function showLogin(message) {
  loginMessage = message || "";
  const loginScreen = $("#login-screen");
  const app = $("#app");
  if (loginScreen) loginScreen.hidden = false;
  if (app) app.hidden = true;
  aplicarModoLogin(loginState.mode);
  setLoginError(loginMessage);
  window.scrollTo(0, 0);
}

/**
 * Muestra la app y oculta la pantalla de login.
 * @returns {void}
 */
export function showApp() {
  const loginScreen = $("#login-screen");
  const app = $("#app");
  if (loginScreen) loginScreen.hidden = true;
  if (app) app.hidden = false;
  window.scrollTo(0, 0);
}

/**
 * Pinta el bloque de usuario del sidebar.
 * @param {Object} [usuario] Usuario autenticado.
 * @returns {void}
 */
export function pintarUsuario(usuario) {
  const u = usuario || {};
  const nameEl = $("#user-name");
  const roleEl = $("#user-role");
  const avEl = $("#user-avatar");
  if (nameEl) nameEl.textContent = u.nombre || "—";
  if (roleEl) roleEl.textContent = ROL_LABEL[u.rol] || u.rol || "";
  if (avEl) avEl.textContent = iniciales(u.nombre);
}

/**
 * Cierra la sesión, limpia el estado y vuelve al login.
 * @returns {void}
 */
export function doLogout() {
  clearSession();
  closeDrawer(true);
  state.insumos = [];
  state.mezclas = [];
  state.productos = [];
  const content = $("#content");
  if (content) content.innerHTML = "";
  showLogin("");
  toast("Sesión cerrada", "Vuelve a iniciar sesión para continuar.", "ok");
}

/**
 * Envía credenciales a la API, guarda la sesión y arranca la app.
 * @param {Object} payload Cuerpo del login (usuario/contraseña o telegram_id/pin).
 * @param {HTMLButtonElement|null} btn Botón que disparó el login.
 * @returns {Promise<void>}
 */
async function autenticar(payload, btn) {
  setLoginError("");
  btnLoading(btn, true);
  try {
    const res = await apiRequest("/api/v1/auth/admin-login", {
      method: "POST",
      body: payload,
      auth: false,
    });
    saveSession(res.access_token, res.usuario);
    const pin = $("#login-pin");
    if (pin) pin.value = "";
    const pass = $("#login-password");
    if (pass) pass.value = "";
    setLoginError("");
    onLoginSuccess();
  } catch (err) {
    const msg =
      err.status === 403
        ? "Credenciales incorrectas, o la cuenta no es de administrador."
        : err.message || "No se pudo iniciar sesión.";
    setLoginError(msg);
  } finally {
    btnLoading(btn, false);
  }
}

/**
 * Valida y envía el formulario de acceso por usuario + contraseña.
 * @returns {void}
 */
function entrarConWeb() {
  const idEl = $("#login-identificador");
  const passEl = $("#login-password");
  const id = idEl ? idEl.value.trim() : "";
  const pass = passEl ? passEl.value : "";
  if (!id || !pass) {
    setLoginError("Completa el usuario y la contraseña.");
    return;
  }
  autenticar({ username: id, password: pass }, $("#login-submit"));
}

/**
 * Valida y envía el formulario de acceso por Telegram ID + PIN.
 * @returns {void}
 */
function entrarConPin() {
  let tgId = loginState.tgId;
  if (!tgId) {
    let raw = ($("#login-tg-id-input") || {}).value || "";
    raw = raw.trim();
    if (!/^\d+$/.test(raw)) {
      setLoginError("Ingresa un Telegram ID válido.");
      return;
    }
    tgId = Number(raw);
  }
  const pinEl = $("#login-pin");
  const pin = pinEl ? pinEl.value : "";
  if (!pin) {
    setLoginError("Ingresa tu PIN de administrador.");
    return;
  }
  autenticar({ telegram_id: tgId, password: pin }, $("#login-pin-submit"));
}

/**
 * Conecta el formulario de login, sus switches y el handler de sesión expirada.
 * @returns {void}
 */
export function wireLogin() {
  setOnUnauthorized((msg) => {
    clearSession();
    closeDrawer(true);
    showLogin(msg || "Tu sesión expiró. Vuelve a iniciar sesión.");
  });

  const form = $("#login-form");
  if (form) {
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      if (loginState.mode === "telegram") entrarConPin();
      else entrarConWeb();
    });
  }
  const submitPin = $("#login-pin-submit");
  if (submitPin) {
    submitPin.addEventListener("click", () => entrarConPin());
  }
  const switchWeb = $("#login-switch-web");
  if (switchWeb) {
    switchWeb.addEventListener("click", () => {
      setLoginError("");
      aplicarModoLogin("web");
    });
  }
  const switchTg = $("#login-switch-tg");
  if (switchTg) {
    switchTg.addEventListener("click", () => {
      setLoginError("");
      aplicarModoLogin("telegram");
    });
  }
}
