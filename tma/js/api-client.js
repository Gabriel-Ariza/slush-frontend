/**
 * @module tma/api-client
 * Cliente HTTP único de la Mini App (`fetch` + Bearer + timeouts). El token sale
 * de `state.token`; ninguna vista llama a `fetch` directamente.
 */
import { CONFIG, state } from "./config.js";

/** Error de API con estado HTTP y cuerpo adjuntos. */
export class ApiError extends Error {
  /**
   * @param {string} message Mensaje legible.
   * @param {number} [status=0] Código HTTP.
   * @param {*} [details=null] Cuerpo de la respuesta.
   */
  constructor(message, status = 0, details = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

/** Cliente API-First reutilizable por la TMA (contrato de la Fase 2). */
export class ApiClient {
  /**
   * @param {string} baseUrl URL base del backend.
   * @param {Function} tokenProvider Devuelve el token Bearer actual.
   */
  constructor(baseUrl, tokenProvider) {
    this.baseUrl = baseUrl;
    this.tokenProvider = tokenProvider;
  }

  /**
   * Ejecuta una petición autenticada con timeout y parseo de errores.
   * @param {string} path Ruta relativa (`/api/v1/...`).
   * @param {RequestInit} [options={}] Opciones de fetch.
   * @returns {Promise<*>} Cuerpo de la respuesta (JSON o texto).
   */
  async request(path, options = {}) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), CONFIG.requestTimeoutMs);

    const headers = new Headers(options.headers || {});
    headers.set("Accept", "application/json");
    headers.set("ngrok-skip-browser-warning", "69420"); // <-- ESTA ES LA MAGIA
    if (options.body !== undefined) headers.set("Content-Type", "application/json");

    const token = this.tokenProvider();
    if (token) headers.set("Authorization", `Bearer ${token}`);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...options, headers, signal: controller.signal, credentials: "omit"
      });
      const contentType = response.headers.get("content-type") || "";
      const body = contentType.includes("application/json")
        ? await response.json()
        : await response.text();

      if (!response.ok) {
        const message = typeof body === "object" && body
          ? (body.detail || body.message || "No fue posible completar la solicitud.")
          : "No fue posible completar la solicitud.";
        throw new ApiError(String(message), response.status, body);
      }
      return body;
    } catch (error) {
      if (error.name === "AbortError") {
        throw new ApiError("La solicitud tardó demasiado. Comprueba tu conexión e inténtalo de nuevo.");
      }
      if (error instanceof TypeError) {
        throw new ApiError("No pudimos conectar con el servidor. Comprueba tu conexión.");
      }
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  /**
   * Autentica la sesión firmada de Telegram.
   * @param {string} initData Cadena `initData` de Telegram WebApp.
   * @returns {Promise<Object>} Respuesta con `access_token`/`usuario`.
   */
  authenticate(initData) {
    return this.request(CONFIG.endpoints.authenticate, {
      method: "POST",
      body: JSON.stringify({ init_data: initData })
    });
  }

  /** Carga el bootstrap del catálogo (productos, sabores, adicionales y caja). */
  loadBootstrap() {
    return this.request(CONFIG.endpoints.bootstrap, { method: "GET" });
  }

  /**
   * Registra una comanda con clave de idempotencia.
   * @param {Object} payload Contrato `CrearPedidoRequest`.
   * @param {string} idempotencyKey Clave única de idempotencia.
   * @returns {Promise<Object>} Pedido creado.
   */
  createOrder(payload, idempotencyKey) {
    return this.request(CONFIG.endpoints.orders, {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(payload)
    });
  }

  /** Fase 3.3 — Tanques activos (roles ADMIN/SUPER_ADMIN). */
  loadTanks() {
    return this.request(CONFIG.endpoints.tanks, { method: "GET" });
  }

  /** Fase 3.3 — Mezclas disponibles para cambiar sabor. */
  loadMezclas() {
    return this.request(CONFIG.endpoints.mezclas, { method: "GET" });
  }

  /**
   * Recarga ml a un tanque.
   * @param {number|string} tanqueId Id del tanque.
   * @param {Object} body `{ ml_agregados }`.
   * @returns {Promise<Object>} Resultado de la operación.
   */
  recargarTanque(tanqueId, body) {
    return this.request(`/api/v1/inventory/tanques/${tanqueId}/recargar`, {
      method: "POST",
      body: JSON.stringify(body)
    });
  }

  /**
   * Cambia (rellena/combina) el sabor de un tanque.
   * @param {number|string} tanqueId Id del tanque.
   * @param {Object} body `{ mezcla_id, ml_iniciales, conservar_remanente }`.
   * @returns {Promise<Object>} Resultado de la operación.
   */
  cambiarSaborTanque(tanqueId, body) {
    return this.request(`/api/v1/inventory/tanques/${tanqueId}/cambiar-sabor`, {
      method: "POST",
      body: JSON.stringify(body)
    });
  }

  /**
   * Cierra un tanque y audita el balde medidor.
   * @param {number|string} tanqueId Id del tanque.
   * @param {Object} body `{ ml_cierre_balde }`.
   * @returns {Promise<Object>} Resultado de la operación.
   */
  cerrarTanque(tanqueId, body) {
    return this.request(`/api/v1/inventory/tanques/${tanqueId}/cerrar`, {
      method: "POST",
      body: JSON.stringify(body)
    });
  }

  /** Fase 3.4 (cont.) — Insumos de barra mermables. */
  loadInsumosMerma() {
    return this.request(CONFIG.endpoints.insumosMerma, { method: "GET" });
  }

  /**
   * Registra merma de granizado sobre un tanque.
   * @param {Object} body `{ carga_tanque_dia_id, ml_merma, motivo }`.
   * @returns {Promise<Object>} Resultado de la operación.
   */
  mermaTanque(body) {
    return this.request("/api/v1/inventory/mermas/tanque", {
      method: "POST",
      body: JSON.stringify(body)
    });
  }

  /**
   * Registra merma de un insumo de barra.
   * @param {Object} body `{ insumo_id, cantidad, motivo }`.
   * @returns {Promise<Object>} Resultado de la operación.
   */
  mermaInsumo(body) {
    return this.request("/api/v1/inventory/mermas/insumo", {
      method: "POST",
      body: JSON.stringify(body)
    });
  }
}

/** Cliente instanciado sobre `state.token`. */
export const api = new ApiClient(CONFIG.apiBaseUrl, () => state.token);
