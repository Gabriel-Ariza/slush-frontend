/* ==========================================================================
   Slush del Barrio · Admin Panel (Fase 4 — Parte 2)
   Vanilla JS modular (sin frameworks ni librerías). Consume la API /api/v1.
   La sede y el rol SIEMPRE salen del token: aquí nunca se envía `sede_id`.
   ========================================================================== */
(function () {
  "use strict";

  /* ---------------------------------------------------------------------- *
   * 1. Configuración y utilidades
   * ---------------------------------------------------------------------- */
  var META = document.querySelector('meta[name="api-base-url"]');
  var API_BASE = ((META && META.content) || "https://3-224-148-13.sslip.io").replace(/\/+$/, "");

  var LS_TOKEN = "slush_admin_token";
  var LS_USER = "slush_admin_user";

  var ESTADO_LABEL = { OK: "OK", ALERTA: "Alerta", CRITICO: "Crítico", AGOTADO: "Agotado" };
  var ESTADO_CLASS = {
    OK: "pill--ok",
    ALERTA: "pill--alerta",
    CRITICO: "pill--critico",
    AGOTADO: "pill--agotado",
  };
  var TIPO_LABEL = {
    MATERIA_PRIMA: "Materia prima",
    EMPAQUE: "Empaque",
    VENTA_DIRECTA: "Venta directa",
  };
  var UNIDAD_LABEL = { ML: "ml", GR: "g", UNIDAD: "und" };
  var CAT_LABEL = { COMPUESTO: "Compuesto", DIRECTO: "Venta directa", ADICIONAL: "Adicional" };
  var ROL_LABEL = {
    SUPER_ADMIN: "Super admin",
    OWNER: "Propietario",
    ADMIN: "Admin",
    EMPLEADO: "Empleado",
  };

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }
  function $$(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }
  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function num(v) {
    var n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  function trimNum(v) {
    var n = Number(v);
    if (!Number.isFinite(n)) return "0";
    return String(parseFloat(n.toFixed(3)));
  }
  function fmtMoney(v) {
    var n = Math.round(num(v));
    var s = Math.abs(n)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return (n < 0 ? "-$" : "$") + s;
  }
  function fmtVolumen(ml) {
    var n = num(ml);
    if (n >= 1000 && Math.abs(n % 100) < 1e-9) return trimNum(n / 1000) + "L";
    return trimNum(n) + " ml";
  }
  function iniciales(nombre) {
    var partes = String(nombre || "?").trim().split(/\s+/);
    var a = (partes[0] || "?").charAt(0);
    var b = partes.length > 1 ? partes[partes.length - 1].charAt(0) : "";
    return (a + b).toUpperCase();
  }
  function nombreMezclaLimpio(nombre) {
    return String(nombre || "")
      .replace(/^\s*Mezcla\s+/i, "")
      .replace(/\s*\(Bolsa\s+[^)]*\)\s*$/i, "")
      .trim();
  }
  function debounce(fn, ms) {
    var t;
    return function () {
      var args = arguments;
      var ctx = this;
      clearTimeout(t);
      t = setTimeout(function () {
        fn.apply(ctx, args);
      }, ms || 160);
    };
  }

  //: Subcategorías operativas por `tipo_insumo` (mismo set de la vista Merma).
  var SUBCATEGORIAS = {
    EMPAQUE: ["VASOS", "PITILLOS", "ENVASES_SHOTS", "DOMOS", "CAVAS"],
    MATERIA_PRIMA: ["DULCES_GRANIZADO", "LICORES_ADICIONALES", "ESCARCHADOS_SALSAS"],
    VENTA_DIRECTA: [],
  };

  //: Semáforo unificado (idéntico a `estado_stock` del backend).
  //: OK >125 % del mínimo · ALERTA 75 %–125 % · CRITICO <75 % (con > 0) · AGOTADO en 0.
  function estadoStock(stock, minimo) {
    var s = num(stock);
    var m = num(minimo);
    if (s <= 0) return "AGOTADO";
    if (m <= 0) return "OK";
    if (s < m * 0.75) return "CRITICO";
    if (s <= m * 1.25) return "ALERTA";
    return "OK";
  }

  /* ---------------------------------------------------------------------- *
   * 2. Sesión (JWT en sessionStorage)
   * ---------------------------------------------------------------------- */
  function getToken() {
    try {
      return sessionStorage.getItem(LS_TOKEN) || "";
    } catch (e) {
      return "";
    }
  }
  function getUser() {
    try {
      return JSON.parse(sessionStorage.getItem(LS_USER) || "null");
    } catch (e) {
      return null;
    }
  }
  function saveSession(token, usuario) {
    try {
      sessionStorage.setItem(LS_TOKEN, token);
      sessionStorage.setItem(LS_USER, JSON.stringify(usuario || null));
    } catch (e) {
      /* storage bloqueado: la sesión solo vive en memoria de la pestaña */
    }
  }
  function clearSession() {
    try {
      sessionStorage.removeItem(LS_TOKEN);
      sessionStorage.removeItem(LS_USER);
    } catch (e) {
      /* noop */
    }
  }
  function decodeJwt(token) {
    try {
      var parts = String(token).split(".");
      if (parts.length !== 3) return null;
      var b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      var pad = b64 + "===".slice((b64.length + 3) % 4);
      var raw = atob(pad);
      var json = decodeURIComponent(
        raw
          .split("")
          .map(function (c) {
            return "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2);
          })
          .join("")
      );
      return JSON.parse(json);
    } catch (e) {
      return null;
    }
  }
  function tokenValido(token) {
    var claims = decodeJwt(token);
    if (!claims || !claims.exp) return false;
    return claims.exp * 1000 > Date.now() + 5000;
  }

  /* ---------------------------------------------------------------------- *
   * 3. Cliente HTTP
   * ---------------------------------------------------------------------- */
  function ApiError(message, status, code) {
    this.name = "ApiError";
    this.message = message;
    this.status = status;
    this.code = code;
  }
  ApiError.prototype = Object.create(Error.prototype);
  ApiError.prototype.constructor = ApiError;

  function onSessionExpired(message) {
    clearSession();
    closeDrawer(true);
    showLogin(message || "Tu sesión expiró. Vuelve a iniciar sesión.");
  }

  function api(path, options) {
    options = options || {};
    var headers = { "Content-Type": "application/json" };
    if (options.headers) {
      Object.keys(options.headers).forEach(function (k) {
        headers[k] = options.headers[k];
      });
    }
    var token = getToken();
    if (token && options.auth !== false) headers.Authorization = "Bearer " + token;

    return fetch(API_BASE + path, {
      method: options.method || "GET",
      headers: headers,
      body: options.body != null ? JSON.stringify(options.body) : undefined,
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        if (text) {
          try {
            data = JSON.parse(text);
          } catch (e) {
            data = { detail: text };
          }
        }
        if (!res.ok) {
          var msg = (data && (data.detail || data.message)) || "Error " + res.status;
          if ((res.status === 401 || res.status === 403) && options.auth !== false) {
            onSessionExpired("Tu sesión expiró. Vuelve a iniciar sesión.");
          }
          throw new ApiError(msg, res.status, data && data.code);
        }
        return data;
      });
    });
  }

  /* ---------------------------------------------------------------------- *
   * 4. Toasts
   * ---------------------------------------------------------------------- */
  function toast(titulo, detalle, tipo) {
    var region = $("#toast-region");
    if (!region) return;
    var el = document.createElement("div");
    el.className = "toast toast--" + (tipo || "ok");
    el.setAttribute("role", "status");
    el.innerHTML =
      "<div>" +
      esc(titulo) +
      (detalle ? "<small>" + esc(detalle) + "</small>" : "") +
      "</div>";
    region.appendChild(el);
    var timer = setTimeout(cerrar, 3000);
    function cerrar() {
      clearTimeout(timer);
      if (el.parentNode) el.parentNode.removeChild(el);
    }
    el.addEventListener("click", cerrar);
  }

  /* ---------------------------------------------------------------------- *
   * 5. Estado y referencias del DOM
   * ---------------------------------------------------------------------- */
  var state = {
    section: "inventario",
    invTab: "insumos", // 'insumos' | 'mezclas'
    insumos: [],
    mezclas: [],
    productos: [],
    invFiltro: { q: "", pill: "todos", subcat: "" },
    mezFiltro: { q: "", pill: "todas" },
    prodFiltro: { q: "", estado: "todos" },
    prodTab: "COMPUESTO", // 'COMPUESTO' | 'DIRECTO' | 'ADICIONAL'
  };

  var DOM = {};

  var drawerTabHandler = null;

  function cacheDom() {
    DOM.loginScreen = $("#login-screen");
    DOM.app = $("#app");
    DOM.content = $("#content");
    DOM.drawer = $("#drawer");
    DOM.drawerBackdrop = $("#drawer-backdrop");
    DOM.drawerTitle = $("#drawer-title");
    DOM.drawerEyebrow = $("#drawer-eyebrow");
    DOM.drawerTabs = $("#drawer-tabs");
    DOM.drawerBody = $("#drawer-body");
    DOM.drawerFoot = $("#drawer-foot");

    if (DOM.drawerTabs) {
      DOM.drawerTabs.addEventListener("click", function (ev) {
        var b = ev.target.closest("[data-dtab]");
        if (!b) return;
        if (typeof drawerTabHandler === "function") {
          drawerTabHandler(b.getAttribute("data-dtab"));
        }
      });
    }
  }

  /* ---------------------------------------------------------------------- *
   * 6. Login / Logout
   * ---------------------------------------------------------------------- */
  var loginMessage = "";
  //: Modo de acceso del panel: 'web' (usuario + contraseña) | 'telegram' (PIN).
  var loginState = { mode: "web", tgId: null, userName: "" };

  function setLoginError(msg) {
    var box = $("#login-error");
    if (!box) return;
    if (msg) {
      box.textContent = msg;
      box.hidden = false;
    } else {
      box.textContent = "";
      box.hidden = true;
    }
  }

  function leerParametrosLogin() {
    var params = new URLSearchParams(window.location.search || "");
    var tg = (params.get("tg_id") || "").trim();
    var user = (params.get("user") || "").trim();
    if (/^\d+$/.test(tg)) loginState.tgId = Number(tg);
    loginState.userName = user;
  }

  function pintarIdentidadTg() {
    var idField = $("#login-tg-id-field");
    var nameEl = $("#login-tg-user");
    var idEl = $("#login-tg-id");
    var avEl = $("#login-tg-avatar");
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

  function aplicarModoLogin(modo) {
    loginState.mode = modo;
    var tgBox = $("#login-tg");
    var webBox = $("#login-web");
    var switchTg = $("#login-switch-tg");
    if (modo === "telegram") {
      if (webBox) webBox.hidden = true;
      if (tgBox) tgBox.hidden = false;
      pintarIdentidadTg();
      var pin = $("#login-pin");
      if (pin) setTimeout(function () { pin.focus(); }, 30);
    } else {
      if (tgBox) tgBox.hidden = true;
      if (webBox) webBox.hidden = false;
      // Enlace discreto al acceso por Telegram (por si se requiere).
      if (switchTg) switchTg.hidden = false;
      var input = $("#login-identificador");
      if (input) setTimeout(function () { input.focus(); }, 30);
    }
  }

  function showLogin(message) {
    loginMessage = message || "";
    if (DOM.loginScreen) DOM.loginScreen.hidden = false;
    if (DOM.app) DOM.app.hidden = true;
    aplicarModoLogin(loginState.mode);
    setLoginError(loginMessage);
    window.scrollTo(0, 0);
  }

  function showApp() {
    if (DOM.loginScreen) DOM.loginScreen.hidden = true;
    if (DOM.app) DOM.app.hidden = false;
    window.scrollTo(0, 0);
  }

  function pintarUsuario(usuario) {
    var u = usuario || {};
    var nameEl = $("#user-name");
    var roleEl = $("#user-role");
    var avEl = $("#user-avatar");
    if (nameEl) nameEl.textContent = u.nombre || "—";
    if (roleEl) roleEl.textContent = ROL_LABEL[u.rol] || u.rol || "";
    if (avEl) avEl.textContent = iniciales(u.nombre);
  }

  function doLogout() {
    clearSession();
    closeDrawer(true);
    state.insumos = [];
    state.mezclas = [];
    state.productos = [];
    if (DOM.content) DOM.content.innerHTML = "";
    showLogin("");
    toast("Sesión cerrada", "Vuelve a iniciar sesión para continuar.", "ok");
  }

  /* ---------------------------------------------------------------------- *
   * 7. Drawer (slide-over)
   * ---------------------------------------------------------------------- */
  var drawerAbierto = false;

  function presentDrawer(opts) {
    opts = opts || {};
    DOM.drawerTitle.textContent = opts.titulo || "";
    DOM.drawerEyebrow.textContent = opts.eyebrow || "Editar";

    if (opts.tabs && opts.tabs.length) {
      DOM.drawerTabs.hidden = false;
      DOM.drawerTabs.innerHTML = opts.tabs
        .map(function (t) {
          return (
            '<button type="button" data-dtab="' +
            esc(t.id) +
            '" class="' +
            (t.activo ? "is-active" : "") +
            '">' +
            esc(t.label) +
            "</button>"
          );
        })
        .join("");
    } else {
      DOM.drawerTabs.hidden = true;
      DOM.drawerTabs.innerHTML = "";
    }

    DOM.drawerBody.innerHTML = opts.bodyHtml || "";
    if (opts.footHtml) {
      DOM.drawerFoot.hidden = false;
      DOM.drawerFoot.innerHTML = opts.footHtml;
    } else {
      DOM.drawerFoot.hidden = true;
      DOM.drawerFoot.innerHTML = "";
    }
    if (opts.onMount) opts.onMount(DOM.drawerBody, DOM.drawerFoot);
  }

  function openDrawer(opts) {
    opts = opts || {};
    if (!DOM.drawer) return;
    presentDrawer(opts);

    DOM.drawer.hidden = false;
    DOM.drawerBackdrop.hidden = false;
    DOM.drawer.setAttribute("aria-hidden", "false");
    // Forzar reflow para que la transición de entrada se ejecute.
    void DOM.drawer.offsetWidth;
    DOM.drawer.classList.add("is-open");
    DOM.drawerBackdrop.classList.add("is-open");
    drawerAbierto = true;
  }

  function closeDrawer(instant) {
    if (!DOM.drawer) return;
    drawerAbierto = false;
    drawerYaAbierto = false;
    drawerTabHandler = null;
    DOM.drawer.classList.remove("is-open");
    if (DOM.drawerBackdrop) DOM.drawerBackdrop.classList.remove("is-open");
    DOM.drawer.setAttribute("aria-hidden", "true");
    if (instant) {
      DOM.drawer.hidden = true;
      if (DOM.drawerBackdrop) DOM.drawerBackdrop.hidden = true;
    } else {
      setTimeout(function () {
        if (!drawerAbierto) {
          DOM.drawer.hidden = true;
          if (DOM.drawerBackdrop) DOM.drawerBackdrop.hidden = true;
        }
      }, 260);
    }
  }

  /* ---------------------------------------------------------------------- *
   * 8. Carga de datos y render
   * ---------------------------------------------------------------------- */
  function cargarInsumos() {
    return api("/api/v1/admin/insumos").then(function (d) {
      state.insumos = d || [];
      return d;
    });
  }
  function cargarMezclas() {
    return api("/api/v1/admin/mezclas").then(function (d) {
      state.mezclas = d || [];
      return d;
    });
  }
  function cargarProductos() {
    return api("/api/v1/admin/productos").then(function (d) {
      state.productos = d || [];
      return d;
    });
  }
  function cargarTodo() {
    return Promise.all([cargarInsumos(), cargarMezclas(), cargarProductos()]);
  }

  function setNavActiva() {
    $$(".nav-item[data-section]").forEach(function (b) {
      b.classList.toggle("is-active", b.getAttribute("data-section") === state.section);
    });
  }

  function subcatLabel(s) {
    if (!s) return "";
    return String(s)
      .replace(/_/g, " ")
      .toLowerCase()
      .replace(/\b\w/g, function (c) {
        return c.toUpperCase();
      });
  }
  function emptyRow(msg) {
    return '<div class="empty"><strong>Nada por aquí</strong>' + esc(msg) + "</div>";
  }
  function nombreSede() {
    var u = getUser() || {};
    return u.sede_nombre || ("Sede #" + (u.sede_id != null ? u.sede_id : "—"));
  }
  function chipHTML(value, label, activo, grupo) {
    var attr = grupo === "mez" ? "data-mezpill" : "data-invpill";
    return (
      '<button type="button" class="chip ' +
      (activo === value ? "is-active" : "") +
      '" ' +
      attr +
      '="' +
      esc(value) +
      '">' +
      esc(label) +
      "</button>"
    );
  }
  function kpiHTML(label, value, foot, tone, filter) {
    var valCls =
      "kpi-value" +
      (tone === "warn" ? " kpi-value--warn" : tone === "danger" ? " kpi-value--danger" : "");
    var inner =
      '<div class="kpi-label">' +
      esc(label) +
      '</div><div class="' +
      valCls +
      '">' +
      esc(value) +
      '</div><div class="kpi-foot">' +
      esc(foot) +
      "</div>";
    if (filter) {
      var activo = kpiFiltroActual() === filter;
      return (
        '<button type="button" class="kpi kpi--button' +
        (activo ? " is-active" : "") +
        '" data-action="kpi-filter" data-filter="' +
        filter +
        '">' +
        inner +
        "</button>"
      );
    }
    return '<div class="kpi">' + inner + "</div>";
  }

  //: Etiqueta de cada filtro de KPI (para el chip removible).
  var KPI_FILTRO_LABEL = { alerta: "En alerta", criticos: "Críticos" };

  function kpiFiltroActual() {
    return state.invTab === "insumos" ? state.invFiltro.pill : state.mezFiltro.pill;
  }
  function kpiFiltroActivo() {
    var p = kpiFiltroActual();
    return p === "alerta" || p === "criticos";
  }

  function kpiClearHTML(label, value, foot) {
    // KPI de totales: botón que limpia el filtro de KPI/estado (muestra todo).
    var p = kpiFiltroActual();
    var activo = !p || p === "todos" || p === "todas";
    return (
      '<button type="button" class="kpi kpi--button' +
      (activo ? " is-active" : "") +
      '" data-action="kpi-clear">' +
      '<div class="kpi-label">' +
      esc(label) +
      '</div><div class="kpi-value">' +
      esc(value) +
      '</div><div class="kpi-foot">' +
      esc(foot) +
      "</div></button>"
    );
  }

  function kpiSplitHTML(label, rojo, negro, foot, filter) {
    // Valor dividido: críticos (rojo) · separador neutro · agotados (negro).
    var activo = kpiFiltroActual() === filter;
    return (
      '<button type="button" class="kpi kpi--button' +
      (activo ? " is-active" : "") +
      '" data-action="kpi-filter" data-filter="' +
      esc(filter) +
      '">' +
      '<div class="kpi-label">' +
      esc(label) +
      '</div><div class="kpi-value"><span class="kpi-split-rojo">' +
      esc(rojo) +
      '</span><span class="kpi-split-sep">-</span><span class="kpi-split-negro">' +
      esc(negro) +
      '</span></div><div class="kpi-foot">' +
      esc(foot) +
      "</div></button>"
    );
  }

  function kpiInfoHTML(label, value, lines, title) {
    // Tarjeta informativa (no clicable) con subtítulo multilínea y `title`.
    var foot = (lines || [])
      .map(function (l) {
        return esc(l);
      })
      .join("<br>");
    return (
      '<div class="kpi"' +
      (title ? ' title="' + esc(title) + '"' : "") +
      '><div class="kpi-label">' +
      esc(label) +
      '</div><div class="kpi-value">' +
      esc(value) +
      "</div>" +
      (foot ? '<div class="kpi-foot">' + foot + "</div>" : "") +
      "</div>"
    );
  }

  function mezclasActivas() {
    return state.mezclas.filter(function (m) {
      return m.activo;
    });
  }

  function kpisInsumosHTML() {
    var activos = state.insumos.filter(function (i) {
      return i.activo;
    });
    var conStock = activos.filter(function (i) {
      return num(i.stock_actual) > 0;
    });
    var agotados = activos.filter(function (i) {
      return num(i.stock_actual) <= 0;
    });
    var enAlerta = activos.filter(function (i) {
      return i.estado === "ALERTA";
    }).length;
    var criticos = activos.filter(function (i) {
      return num(i.stock_actual) > 0 && i.estado === "CRITICO";
    }).length;
    var valor = activos.reduce(function (a, i) {
      return a + num(i.stock_actual) * num(i.costo_promedio_unidad);
    }, 0);
    return (
      kpiClearHTML(
        "Total insumos",
        activos.length,
        conStock.length + " con stock · " + agotados.length + " agotados"
      ) +
      kpiHTML("En alerta", enAlerta, "Insumos ±25 % del mínimo", "warn", "alerta") +
      kpiSplitHTML("Críticos / Agotados", criticos, agotados.length, "Críticos - Agotados", "criticos") +
      kpiHTML("Valor inventario", fmtMoney(valor), activos.length + " insumos activos", null)
    );
  }

  function kpisMezclasHTML() {
    var activas = mezclasActivas();
    var totalMl = activas.reduce(function (a, m) {
      return a + num(m.stock_ml);
    }, 0);
    var valor = activas.reduce(function (a, m) {
      return a + num(m.stock_ml) * num(m.costo_por_ml);
    }, 0);
    var bolsas = Math.floor(totalMl / 6000);
    var enAlerta = activas.filter(function (m) {
      return estadoStock(m.stock_ml, m.stock_minimo_ml) === "ALERTA";
    }).length;
    var criticos = activas.filter(function (m) {
      return num(m.stock_ml) > 0 && estadoStock(m.stock_ml, m.stock_minimo_ml) === "CRITICO";
    }).length;
    var agotadas = activas.filter(function (m) {
      return num(m.stock_ml) <= 0;
    }).length;
    var litros = Math.floor(totalMl / 1000);
    var proy = proyeccion16oz(totalMl);
    var title =
      "Base " + trimNum(proy.ml16oz) + " ml/granizado 16oz · Precio " +
      fmtMoney(proy.precio) + " − insumos sin líquido " + fmtMoney(proy.costoSinLiquido) +
      " = " + fmtMoney(proy.netoPorVaso) + " neto × " + proy.cantidad + " unidades.";
    return (
      kpiClearHTML("Total bolsas", bolsas, fmtMoney(valor) + " en inventario") +
      kpiHTML("En alerta", enAlerta, "Mezclas ±25 % del mínimo", "warn", "alerta") +
      kpiSplitHTML("Críticos / Agotados", criticos, agotadas, "Críticos - Agotados", "criticos") +
      kpiInfoHTML("Volumen en mezclas", litros + "L", [
        "~" + proy.cantidad + " granizados 16oz",
        "Neto est. " + fmtMoney(proy.neto),
      ], title)
    );
  }

  function costoMezclaBase(mezclaSel) {
    if (mezclaSel && mezclaSel !== "__promedio__") {
      var m = porId(state.mezclas, Number(mezclaSel));
      return m ? num(m.costo_por_ml) : 0;
    }
    var activas = mezclasActivas();
    if (!activas.length) return 0;
    var suma = activas.reduce(function (a, m) {
      return a + num(m.costo_por_ml);
    }, 0);
    return suma / activas.length;
  }

  function producto16oz() {
    var found = null;
    state.productos.forEach(function (p) {
      if (p.categoria !== "COMPUESTO") return;
      var n = String(p.nombre || "").toLowerCase();
      if ((n.indexOf("16oz") !== -1 || n.indexOf("16 oz") !== -1) && !found) found = p;
    });
    return found;
  }

  function costoInsumosSinLiquido(p) {
    if (!p || !p.receta) return 0;
    return p.receta.reduce(function (a, r) {
      if (r.es_liquido_tanque) return a;
      var ins = porId(state.insumos, r.insumo_id);
      if (!ins) return a;
      return a + num(r.cantidad_requerida) * num(ins.costo_promedio_unidad);
    }, 0);
  }

  function proyeccion16oz(totalMl) {
    var p = producto16oz();
    var ml16 = 473;
    if (p) {
      var liq = 0;
      (p.receta || []).forEach(function (r) {
        if (r.es_liquido_tanque) liq += num(r.cantidad_requerida);
      });
      if (liq > 0) ml16 = liq;
    }
    var cantidad = Math.floor(num(totalMl) / ml16);
    var precio = p ? num(p.precio_venta) : 0;
    var costoSinLiquido = costoInsumosSinLiquido(p);
    var netoPorVaso = Math.max(0, precio - costoSinLiquido);
    return {
      cantidad: cantidad,
      ml16oz: ml16,
      precio: precio,
      costoSinLiquido: costoSinLiquido,
      netoPorVaso: netoPorVaso,
      neto: cantidad * netoPorVaso,
    };
  }
  function subcatOptions(sel) {
    var set = {};
    state.insumos.forEach(function (i) {
      if (i.subcategoria) set[i.subcategoria] = true;
    });
    var html = '<option value="">Todas las subcategorías</option>';
    Object.keys(set)
      .sort()
      .forEach(function (s) {
        html +=
          '<option value="' +
          esc(s) +
          '"' +
          (sel === s ? " selected" : "") +
          ">" +
          esc(subcatLabel(s)) +
          "</option>";
      });
    return html;
  }

  function render() {
    setNavActiva();
    if (state.section === "inventario") renderInventario();
    else renderProductos();
  }

  /* ---------------------------------------------------------------------- *
   * 9. Sección Inventario — filtros y filas
   * ---------------------------------------------------------------------- */
  function insumoPasaFiltro(i) {
    // Solo insumos ACTIVOS con stock: los agotados van al desplegable histórico
    // y los archivados al de inactivos.
    if (!i.activo) return false;
    if (num(i.stock_actual) <= 0) return false;
    var v = state.invFiltro;
    var q = v.q.trim().toLowerCase();
    if (q) {
      var blob = (i.nombre + " " + (i.subcategoria || "") + " " + (i.proveedor || "")).toLowerCase();
      if (blob.indexOf(q) === -1) return false;
    }
    if (v.subcat && (i.subcategoria || "") !== v.subcat) return false;
    var e = i.estado;
    switch (v.pill) {
      case "empaques":
        return i.tipo_insumo === "EMPAQUE";
      case "materias":
        return i.tipo_insumo === "MATERIA_PRIMA";
      case "venta_directa":
        return i.tipo_insumo === "VENTA_DIRECTA";
      case "solo_alertas":
        return e === "ALERTA" || e === "CRITICO" || e === "AGOTADO";
      case "alerta":
        return e === "ALERTA";
      case "criticos":
        return e === "CRITICO" || e === "AGOTADO";
      default:
        return true;
    }
  }
  function insumoPasaBusqueda(i) {
    var q = state.invFiltro.q.trim().toLowerCase();
    if (!q) return true;
    var blob = (i.nombre + " " + (i.subcategoria || "") + " " + (i.proveedor || "")).toLowerCase();
    return blob.indexOf(q) !== -1;
  }

  // --- Mezclas: orden A–Z por nombre limpio + filtro por píldora ---
  function mezclaNombreOrden(m) {
    return nombreMezclaLimpio(m.nombre).toLowerCase();
  }
  function ordenarMezclas(a, b) {
    return mezclaNombreOrden(a).localeCompare(mezclaNombreOrden(b), "es");
  }
  function mezclaPasaBusqueda(m, q) {
    if (!q) return true;
    return mezclaNombreOrden(m).indexOf(q) !== -1;
  }
  function mezclaPasaFiltroPill(m) {
    var p = state.mezFiltro.pill;
    if (p === "en_tanque") return !!m.en_tanque_activo;
    if (p === "bajo_stock")
      return num(m.stock_ml) <= num(m.stock_minimo_ml) && num(m.stock_ml) > 0;
    var est = estadoStock(m.stock_ml, m.stock_minimo_ml);
    if (p === "alerta") return est === "ALERTA";
    if (p === "criticos") return est === "CRITICO" || est === "AGOTADO";
    return true;
  }

  function insumoRowHTML(i) {
    var badges = "";
    if (i.subcategoria) badges += '<span class="badge">' + esc(subcatLabel(i.subcategoria)) + "</span>";
    if (!i.visible_en_merma) badges += '<span class="badge badge--off">Oculto en Merma</span>';
    if (!i.activo) badges += '<span class="badge badge--off">Inactivo</span>';
    var unit = UNIDAD_LABEL[i.unidad_medida] || i.unidad_medida;
    var sub =
      esc(i.proveedor || "Sin proveedor") +
      (i.prioridad_merma != null ? " · prioridad " + esc(i.prioridad_merma) : "");
    return (
      '<div class="row grid-insumo' +
      (i.activo ? "" : " is-dim") +
      '" data-action="open-insumo" data-id="' +
      i.id +
      '">' +
      '<div class="cell-main"><div class="cell-title"><span class="name">' +
      esc(i.nombre) +
      "</span>" +
      badges +
      '</div><div class="cell-sub">' +
      sub +
      "</div></div>" +
      '<div class="cell-num col-hide-md">' +
      esc(TIPO_LABEL[i.tipo_insumo] || i.tipo_insumo) +
      "</div>" +
      '<div><span class="pill ' +
      (ESTADO_CLASS[i.estado] || "") +
      '">' +
      trimNum(i.stock_actual) +
      " " +
      esc(unit) +
      " · " +
      esc(ESTADO_LABEL[i.estado] || i.estado) +
      "</span></div>" +
      '<div class="cell-num col-hide-sm">' +
      trimNum(i.stock_minimo) +
      "</div>" +
      '<div class="cell-num col-hide-md">' +
      fmtMoney(i.costo_promedio_unidad) +
      "</div>" +
      '<div class="chev">›</div>' +
      "</div>"
    );
  }

  function mezclaRowHTML(m) {
    var color = m.color_hex || "#10B981";
    var badges = "";
    if (m.en_tanque_activo) badges += '<span class="badge badge--warn">En tanque</span>';
    if (m.es_combinada) badges += '<span class="badge">Combinada</span>';
    if (m.archivada) badges += '<span class="badge badge--off">Archivada</span>';
    if (!m.activo) badges += '<span class="badge badge--off">Inactiva</span>';
    // Semáforo UNIFICADO con insumos (`estado_stock` del backend).
    var estado = estadoStock(m.stock_ml, m.stock_minimo_ml);
    return (
      '<div class="row grid-mezcla" data-action="open-mezcla" data-id="' +
      m.id +
      '">' +
      '<div class="cell-main"><div class="cell-title"><span class="dot dot--lg" style="background:' +
      esc(color) +
      '"></span><span class="name">' +
      esc(nombreMezclaLimpio(m.nombre)) +
      "</span>" +
      badges +
      '</div><div class="cell-sub">' +
      esc((m.licores || []).join(" · ") || "Sin licores") +
      "</div></div>" +
      '<div class="cell-num col-hide-md">' +
      esc(fmtVolumen(m.capacidad_bolsa_ml)) +
      "</div>" +
      '<div><span class="pill ' +
      (ESTADO_CLASS[estado] || "") +
      '">' +
      fmtVolumen(m.stock_ml) +
      " · " +
      esc(ESTADO_LABEL[estado] || estado) +
      "</span></div>" +
      '<div class="cell-num col-hide-sm">' +
      fmtMoney(m.costo_por_ml) +
      "/ml</div>" +
      '<div class="chev">›</div>' +
      "</div>"
    );
  }

  var LIST_HEAD_INSUMO =
    '<div class="list-head grid-insumo"><div>Insumo</div><div class="col-hide-md">Tipo</div><div>Stock</div><div class="col-hide-sm">Mínimo</div><div class="col-hide-md">Costo unit.</div><div></div></div>';
  var LIST_HEAD_MEZCLA =
    '<div class="list-head grid-mezcla"><div>Mezcla</div><div class="col-hide-md">Presentación</div><div>Stock</div><div class="col-hide-sm">Costo/ml</div><div></div></div>';

  function renderInvList() {
    var region = $("#list-region");
    if (!region) return;
    var html = "";
    if (state.invTab === "insumos") {
      var items = state.insumos.filter(insumoPasaFiltro);
      // Chip removible del filtro de KPI activo (En alerta / Críticos).
      if (kpiFiltroActivo()) {
        html +=
          '<div style="margin-bottom:10px"><button type="button" class="chip chip--filter" data-action="clear-kpi">Filtro activo: ' +
          esc(KPI_FILTRO_LABEL[kpiFiltroActual()] || "estado") +
          " ×</button></div>";
      }
      html += '<div class="list">';
      html += LIST_HEAD_INSUMO;
      html += items.length
        ? items.map(insumoRowHTML).join("")
        : emptyRow("Ajusta el filtro o crea uno nuevo.");
      html += "</div>";

      // Desplegable histórico de insumos AGOTADOS (activos con 0 de stock).
      var agotados = state.insumos
        .filter(function (i) {
          return i.activo && num(i.stock_actual) <= 0 && insumoPasaBusqueda(i);
        })
        .sort(function (a, b) {
          return String(a.nombre).localeCompare(String(b.nombre), "es");
        });
      if (agotados.length) {
        html +=
          '<details class="hist"><summary>Histórico · Insumos agotados (' +
          agotados.length +
          ')</summary><div class="list">' +
          LIST_HEAD_INSUMO +
          agotados.map(insumoRowHTML).join("") +
          "</div></details>";
      }

      // Desplegable discreto con los insumos archivados (`activo = false`).
      var inactivos = state.insumos
        .filter(function (i) {
          return !i.activo && insumoPasaBusqueda(i);
        })
        .sort(function (a, b) {
          return String(a.nombre).localeCompare(String(b.nombre), "es");
        });
      if (inactivos.length) {
        html +=
          '<details class="hist"><summary>Inactivos · Archivados (' +
          inactivos.length +
          ')</summary><div class="list">' +
          LIST_HEAD_INSUMO +
          inactivos.map(insumoRowHTML).join("") +
          "</div></details>";
      }
    } else {
      html += renderMezclasHTML();
    }
    region.innerHTML = html;
    syncInvActive();
  }

  function renderMezclasHTML() {
    var q = state.mezFiltro.q.trim().toLowerCase();
    var todas = state.mezclas.slice();
    // Tabla principal: SOLO mezclas disponibles (`stock_ml > 0`), orden A–Z.
    var disponibles = todas
      .filter(function (m) {
        return (
          m.activo &&
          num(m.stock_ml) > 0 &&
          mezclaPasaBusqueda(m, q) &&
          mezclaPasaFiltroPill(m)
        );
      })
      .sort(ordenarMezclas);
    // Histórico: mezclas ACTIVAS agotadas (`stock_ml <= 0`), orden A–Z.
    var agotadas = todas
      .filter(function (m) {
        return m.activo && num(m.stock_ml) <= 0 && mezclaPasaBusqueda(m, q);
      })
      .sort(ordenarMezclas);

    var html = "";
    if (kpiFiltroActivo()) {
      html +=
        '<div style="margin-bottom:10px"><button type="button" class="chip chip--filter" data-action="clear-kpi">Filtro activo: ' +
        esc(KPI_FILTRO_LABEL[kpiFiltroActual()] || "estado") +
        " ×</button></div>";
    }
    html += '<div class="list">';
    html += LIST_HEAD_MEZCLA;
    html += disponibles.length
      ? disponibles.map(mezclaRowHTML).join("")
      : emptyRow("No hay mezclas disponibles con ese criterio.");
    html += "</div>";

    if (agotadas.length) {
      html +=
        '<details class="hist"><summary>Histórico · Mezclas agotadas (' +
        agotadas.length +
        ')</summary><div class="list">' +
        agotadas.map(mezclaRowHTML).join("") +
        "</div></details>";
    }
    return html;
  }

  function syncInvActive() {
    $$(".chip[data-invpill]").forEach(function (c) {
      c.classList.toggle("is-active", c.getAttribute("data-invpill") === state.invFiltro.pill);
    });
    $$(".chip[data-mezpill]").forEach(function (c) {
      c.classList.toggle("is-active", c.getAttribute("data-mezpill") === state.mezFiltro.pill);
    });
    $$(".kpi[data-filter]").forEach(function (k) {
      k.classList.toggle("is-active", k.getAttribute("data-filter") === kpiFiltroActual());
    });
    $$('.kpi[data-action="kpi-clear"]').forEach(function (k) {
      var p = kpiFiltroActual();
      k.classList.toggle("is-active", !p || p === "todos" || p === "todas");
    });
  }

  function renderInventario() {
    var esInsumos = state.invTab === "insumos";

    var html = "";
    html +=
      '<div class="section-head"><div><h1>Inventario</h1><div class="section-sub">' +
      '<span class="pill pill--accent">' +
      esc(nombreSede()) +
      "</span><span>" +
      state.insumos.length +
      " insumos · " +
      state.mezclas.length +
      " mezclas</span></div></div>" +
      '<div class="section-actions">' +
      '<button class="btn btn-ghost" type="button" data-action="refresh">↻ Actualizar</button>' +
      '<button class="btn btn-primary" type="button" data-action="new-inv">' +
      (esInsumos ? "+ Nuevo insumo" : "+ Nueva mezcla") +
      "</button></div></div>";

    html +=
      '<div class="kpis">' +
      (esInsumos ? kpisInsumosHTML() : kpisMezclasHTML()) +
      "</div>";

    html +=
      '<div class="toolbar"><div class="segmented">' +
      '<button type="button" data-action="inv-tab" data-tab="insumos" class="' +
      (esInsumos ? "is-active" : "") +
      '">Insumos</button>' +
      '<button type="button" data-action="inv-tab" data-tab="mezclas" class="' +
      (!esInsumos ? "is-active" : "") +
      '">Mezclas de granizado</button>' +
      "</div></div>";

    if (esInsumos) {
      html +=
        '<div class="filterbar">' +
        '<div class="search"><input id="inv-search" type="search" placeholder="Buscar insumo…" value="' +
        esc(state.invFiltro.q) +
        '"></div>' +
        '<div class="chips">' +
        chipHTML("todos", "Todos", state.invFiltro.pill) +
        chipHTML("empaques", "Empaques", state.invFiltro.pill) +
        chipHTML("materias", "Materias Primas", state.invFiltro.pill) +
        chipHTML("venta_directa", "Venta Directa", state.invFiltro.pill) +
        chipHTML("solo_alertas", "Solo alertas", state.invFiltro.pill) +
        "</div>" +
        '<div class="filter-right"><select id="inv-subcat">' +
        subcatOptions(state.invFiltro.subcat) +
        "</select></div></div>";
    } else {
      html +=
        '<div class="filterbar">' +
        '<div class="search"><input id="mez-search" type="search" placeholder="Buscar mezcla…" value="' +
        esc(state.mezFiltro.q) +
        '"></div>' +
        '<div class="chips">' +
        chipHTML("todas", "Todas", state.mezFiltro.pill, "mez") +
        chipHTML("en_tanque", "En tanque activo", state.mezFiltro.pill, "mez") +
        chipHTML("bajo_stock", "Bajo stock", state.mezFiltro.pill, "mez") +
        "</div></div>";
    }

    html += '<div id="list-region"></div>';
    DOM.content.innerHTML = html;

    var search = $("#inv-search") || $("#mez-search");
    if (search) {
      var campo = search.id === "inv-search" ? state.invFiltro : state.mezFiltro;
      search.addEventListener(
        "input",
        debounce(function () {
          campo.q = search.value;
          renderInvList();
        }, 120)
      );
    }
    var subcatSel = $("#inv-subcat");
    if (subcatSel) {
      subcatSel.addEventListener("change", function () {
        state.invFiltro.subcat = subcatSel.value;
        renderInvList();
      });
    }

    renderInvList();
  }

  /* ---------------------------------------------------------------------- *
   * 10. Drawer de Inventario (insumos y mezclas)
   * ---------------------------------------------------------------------- */
  var drawerObjetivo = "insumo";
  var drawerYaAbierto = false;

  function optionsHTML(values, labels, sel) {
    return values
      .map(function (v) {
        return (
          '<option value="' +
          esc(v) +
          '"' +
          (v === sel ? " selected" : "") +
          ">" +
          esc(labels[v] || v) +
          "</option>"
        );
      })
      .join("");
  }
  function switchRow(id, label, checked) {
    return (
      '<label class="switch" style="margin:8px 0;grid-column:1/-1">' +
      '<input type="checkbox" id="' +
      id +
      '"' +
      (checked ? " checked" : "") +
      '><span class="switch-track"></span><span class="switch-label">' +
      esc(label) +
      "</span></label>"
    );
  }
  function subcatEsConocida(tipo, valor) {
    var lista = SUBCATEGORIAS[tipo] || [];
    return lista.indexOf(valor) !== -1;
  }
  function subcatSelectOptions(tipo, valor) {
    var lista = SUBCATEGORIAS[tipo] || [];
    var conocida = !!valor && subcatEsConocida(tipo, valor);
    var html = '<option value="">Sin subcategoría</option>';
    lista.forEach(function (s) {
      html +=
        '<option value="' +
        esc(s) +
        '"' +
        (conocida && s === valor ? " selected" : "") +
        ">" +
        esc(subcatLabel(s)) +
        "</option>";
    });
    var esOtra = !!valor && !conocida;
    html +=
      '<option value="__otra__"' +
      (esOtra ? " selected" : "") +
      ">+ Otra personalizada…</option>";
    return html;
  }
  function replaceInsumo(updated) {
    state.insumos = state.insumos.map(function (i) {
      return i.id === updated.id ? updated : i;
    });
  }
  function replaceMezcla(updated) {
    state.mezclas = state.mezclas.map(function (m) {
      return m.id === updated.id ? updated : m;
    });
  }
  function btnLoading(btn, on) {
    if (!btn) return;
    if (on) {
      btn.dataset.txt = btn.textContent;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span>';
    } else {
      btn.disabled = false;
      if (btn.dataset.txt) btn.textContent = btn.dataset.txt;
    }
  }
  function presentOrOpen(opts) {
    if (drawerYaAbierto) presentDrawer(opts);
    else {
      openDrawer(opts);
      drawerYaAbierto = true;
    }
  }

  function footInsumoDatosHtml(esNuevo) {
    var html = "";
    if (!esNuevo) {
      html +=
        '<button class="btn btn-danger" type="button" data-role="eliminar">Eliminar insumo</button>';
    }
    html += '<span class="spacer"></span>';
    html +=
      '<button class="btn btn-primary" type="button" data-role="guardar">' +
      (esNuevo ? "Crear insumo" : "Guardar cambios") +
      "</button>";
    return html;
  }

  function eliminarInsumo(insumo, footEl, repintar) {
    footEl.innerHTML = '<div class="confirm-note">Consultando el impacto…</div>';
    api("/api/v1/admin/insumos/" + insumo.id + "/impacto")
      .then(function (imp) {
        var recetas = imp.recetas_afectadas || [];
        var directos = imp.productos_directos_afectados || [];
        var partes = [];
        if (recetas.length) {
          partes.push("<strong>Recetas:</strong> " + recetas.map(esc).join(", "));
        }
        if (directos.length) {
          partes.push(
            "<strong>Venta directa:</strong> " +
              directos.map(esc).join(", ") +
              " (se desactivarán)"
          );
        }
        var aviso = partes.length
          ? "<div>" + partes.join("<br>") + "</div>"
          : "<div>No está asociado a ninguna receta ni producto.</div>";
        var destino = imp.tiene_historial_contable
          ? "Tiene historial contable: se <strong>archivará</strong> (no se borra el kardex)."
          : "Se <strong>eliminará</strong> definitivamente del catálogo.";
        footEl.innerHTML =
          '<div class="confirm-box"><div>¿Eliminar «' +
          esc(insumo.nombre) +
          "»?</div>" +
          aviso +
          '<div style="margin-top:8px">' +
          destino +
          "</div>" +
          '<div class="confirm-actions">' +
          '<button class="btn btn-danger-solid btn-sm" type="button" data-role="confirmar">Sí, eliminar</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-role="cancelar">Cancelar</button>' +
          "</div></div>";
        footEl
          .querySelector("[data-role='cancelar']")
          .addEventListener("click", function () {
            repintar();
          });
        var confirmar = footEl.querySelector("[data-role='confirmar']");
        confirmar.addEventListener("click", function () {
          btnLoading(confirmar, true);
          api("/api/v1/admin/insumos/" + insumo.id, { method: "DELETE" })
            .then(function (res) {
              var archivado = res.accion === "ARCHIVADO";
              toast(
                archivado ? "Insumo archivado" : "Insumo eliminado",
                res.mensaje,
                archivado ? "warn" : "ok"
              );
              return cargarInsumos();
            })
            .then(function () {
              closeDrawer();
              render();
            })
            .catch(function (err) {
              btnLoading(confirmar, false);
              toast("No se pudo eliminar", err.message, "error");
            });
        });
      })
      .catch(function (err) {
        repintar();
        toast("No se pudo consultar el impacto", err.message, "error");
      });
  }

  function abrirDrawerInsumo(insumo) {
    var esNuevo = !insumo;
    var tab = esNuevo ? "datos" : "ajustar";
    function pintar() {
      var tabs = esNuevo
        ? []
        : [
            { id: "ajustar", label: "Ajustar cantidad", activo: tab === "ajustar" },
            { id: "datos", label: "Datos y configuración", activo: tab === "datos" },
          ];
      presentOrOpen({
        titulo: esNuevo ? "Nuevo insumo" : insumo.nombre,
        eyebrow: esNuevo
          ? "Crear insumo"
          : "Insumo · " + (TIPO_LABEL[insumo.tipo_insumo] || insumo.tipo_insumo),
        tabs: tabs,
        bodyHtml:
          tab === "ajustar" ? ajustarHtml(insumo, "insumo") : datosInsumoHtml(insumo, esNuevo),
        footHtml:
          tab === "ajustar"
            ? '<button class="btn btn-primary" type="button" data-role="aplicar">Aplicar ajuste</button>'
            : footInsumoDatosHtml(esNuevo),
        onMount: function (bodyEl, footEl) {
          if (tab === "ajustar") wireAjustar(bodyEl, footEl, "insumo", insumo);
          else wireDatosInsumo(bodyEl, footEl, insumo, esNuevo, pintar);
        },
      });
    }
    drawerTabHandler = function (t) {
      tab = t;
      pintar();
    };
    drawerObjetivo = "insumo";
    pintar();
  }

  function footMezclaDatosHtml(esNuevo, mezcla) {
    var html = "";
    if (!esNuevo) {
      if (num(mezcla.stock_ml) <= 0 && !mezcla.en_tanque_activo) {
        html +=
          '<button class="btn btn-danger" type="button" data-role="eliminar">Eliminar mezcla</button>';
      } else {
        html +=
          '<span class="muted" style="font-size:11.5px">Solo se elimina con 0 ml y sin tanque activo.</span>';
      }
    }
    html += '<span class="spacer"></span>';
    html +=
      '<button class="btn btn-primary" type="button" data-role="guardar">' +
      (esNuevo ? "Crear mezcla" : "Guardar cambios") +
      "</button>";
    return html;
  }

  function eliminarMezcla(mezcla, footEl, repintar) {
    footEl.innerHTML =
      '<div class="confirm-box">¿Eliminar «' +
      esc(nombreMezclaLimpio(mezcla.nombre)) +
      "»?<small>Si tiene historial operativo se archivará para conservar los reportes.</small>" +
      '<div class="confirm-actions"><button class="btn btn-danger-solid btn-sm" type="button" data-role="confirmar">Sí, eliminar</button>' +
      '<button class="btn btn-ghost btn-sm" type="button" data-role="cancelar">Cancelar</button></div></div>';
    footEl.querySelector("[data-role='cancelar']").addEventListener("click", function () {
      repintar();
    });
    var confirmar = footEl.querySelector("[data-role='confirmar']");
    confirmar.addEventListener("click", function () {
      btnLoading(confirmar, true);
      api("/api/v1/admin/mezclas/" + mezcla.id, { method: "DELETE" })
        .then(function (res) {
          var archivado = res.accion === "ARCHIVADO";
          toast(
            archivado ? "Mezcla archivada" : "Mezcla eliminada",
            res.mensaje,
            archivado ? "warn" : "ok"
          );
          return cargarMezclas();
        })
        .then(function () {
          closeDrawer();
          render();
        })
        .catch(function (err) {
          btnLoading(confirmar, false);
          toast("No se pudo eliminar", err.message, "error");
        });
    });
  }

  function abrirDrawerMezcla(mezcla) {
    var esNuevo = !mezcla;
    var tab = esNuevo ? "datos" : "ajustar";
    function pintar() {
      var tabs = esNuevo
        ? []
        : [
            { id: "ajustar", label: "Ajustar cantidad", activo: tab === "ajustar" },
            { id: "datos", label: "Datos y configuración", activo: tab === "datos" },
          ];
      presentOrOpen({
        titulo: esNuevo ? "Nueva mezcla" : nombreMezclaLimpio(mezcla.nombre),
        eyebrow: esNuevo ? "Crear mezcla" : "Mezcla de granizado",
        tabs: tabs,
        bodyHtml:
          tab === "ajustar" ? ajustarHtml(mezcla, "mezcla") : datosMezclaHtml(mezcla, esNuevo),
        footHtml:
          tab === "ajustar"
            ? '<button class="btn btn-primary" type="button" data-role="aplicar">Aplicar ajuste</button>'
            : footMezclaDatosHtml(esNuevo, mezcla),
        onMount: function (bodyEl, footEl) {
          if (tab === "ajustar") wireAjustar(bodyEl, footEl, "mezcla", mezcla);
          else wireDatosMezcla(bodyEl, footEl, mezcla, esNuevo, pintar);
        },
      });
    }
    drawerTabHandler = function (t) {
      tab = t;
      pintar();
    };
    drawerObjetivo = "mezcla";
    pintar();
  }

  function ajustarHtml(entidad, tipo) {
    var esMezcla = tipo === "mezcla";
    var actual = esMezcla ? num(entidad.stock_ml) : num(entidad.stock_actual);
    var unit = esMezcla ? "ml" : UNIDAD_LABEL[entidad.unidad_medida] || entidad.unidad_medida;
    var stockTxt = esMezcla ? fmtVolumen(actual) : trimNum(actual) + " " + unit;
    return (
      '<div class="stock-hero"><div class="stock-label">Stock actual</div><div class="stock-value">' +
      esc(stockTxt) +
      "</div></div>" +
      '<div class="mode-toggle">' +
      '<button type="button" class="mode-opt is-active" data-mod="nuevo"><strong>Fijar conteo real</strong><span>Reemplaza el saldo</span></button>' +
      '<button type="button" class="mode-opt" data-mod="delta"><strong>Sumar / Restar</strong><span>Ajusta por diferencia</span></button>' +
      "</div>" +
      '<label class="field"><span class="field-label" id="aj-label">Nuevo conteo real (' +
      esc(unit) +
      ')</span><input id="aj-valor" type="number" step="any" min="0" placeholder="0" value=""></label>' +
      '<div class="preview-line" id="aj-preview"><span class="label">Saldo resultante</span><span class="value">' +
      esc(esMezcla ? fmtVolumen(actual) : trimNum(actual)) +
      "</span></div>" +
      '<label class="field"><span class="field-label">Motivo (obligatorio)</span>' +
      '<input id="aj-motivo" type="text" maxlength="120" placeholder="Ej. Conteo físico de cierre"></label>' +
      '<div class="quick-chips">' +
      ["Conteo físico", "Compra / Ingreso", "Corrección", "Merma"]
        .map(function (m) {
          return (
            '<button type="button" class="chip" data-motivo="' + esc(m) + '">' + esc(m) + "</button>"
          );
        })
        .join("") +
      "</div>"
    );
  }

  function wireAjustar(bodyEl, footEl, tipo, entidad) {
    var esMezcla = tipo === "mezcla";
    var actual = esMezcla ? num(entidad.stock_ml) : num(entidad.stock_actual);
    var unit = esMezcla ? "ml" : UNIDAD_LABEL[entidad.unidad_medida] || entidad.unidad_medida;
    var modo = "nuevo";
    var valor = bodyEl.querySelector("#aj-valor");
    var preview = bodyEl.querySelector("#aj-preview");
    var label = bodyEl.querySelector("#aj-label");
    var motivo = bodyEl.querySelector("#aj-motivo");
    var previewVal = preview.querySelector(".value");

    function calc() {
      if (valor.value === "") return actual;
      return modo === "nuevo" ? num(valor.value) : actual + num(valor.value);
    }
    function renderPreview() {
      var nuevo = calc();
      preview.classList.toggle("is-neg", nuevo < 0);
      previewVal.textContent = esMezcla ? fmtVolumen(nuevo) : trimNum(nuevo) + " " + unit;
    }
    $$(".mode-opt", bodyEl).forEach(function (b) {
      b.addEventListener("click", function () {
        modo = b.getAttribute("data-mod");
        $$(".mode-opt", bodyEl).forEach(function (x) {
          x.classList.toggle("is-active", x === b);
        });
        label.textContent =
          (modo === "nuevo" ? "Nuevo conteo real" : "Diferencia (+/-)") + " (" + unit + ")";
        valor.min = modo === "nuevo" ? "0" : "";
        valor.value = "";
        renderPreview();
      });
    });
    valor.addEventListener("input", renderPreview);
    $$(".chip[data-motivo]", bodyEl).forEach(function (c) {
      c.addEventListener("click", function () {
        motivo.value = c.getAttribute("data-motivo");
        motivo.focus();
      });
    });

    var aplicar = footEl.querySelector("[data-role='aplicar']");
    aplicar.addEventListener("click", function () {
      var m = motivo.value.trim();
      if (!m) {
        toast("Falta el motivo", "Escribe por qué ajustas el stock.", "warn");
        motivo.focus();
        return;
      }
      if (valor.value === "") {
        toast("Falta el valor", "Indica el conteo o la diferencia.", "warn");
        valor.focus();
        return;
      }
      if (modo === "nuevo" && num(valor.value) < 0) {
        toast("Valor inválido", "El conteo no puede ser negativo.", "warn");
        return;
      }
      var body = { motivo: m };
      body[modo === "nuevo" ? "stock_nuevo" : "delta"] = String(num(valor.value));
      var path = esMezcla
        ? "/api/v1/admin/mezclas/" + entidad.id + "/ajustar-stock"
        : "/api/v1/admin/insumos/" + entidad.id + "/ajustar-stock";
      btnLoading(aplicar, true);
      api(path, { method: "POST", body: body })
        .then(function (updated) {
          toast("Ajuste aplicado", "El movimiento quedó registrado en el kardex.", "ok");
          if (esMezcla) replaceMezcla(updated);
          else replaceInsumo(updated);
          closeDrawer();
          render();
        })
        .catch(function (err) {
          btnLoading(aplicar, false);
          toast("No se pudo ajustar", err.message, "error");
        });
    });

    renderPreview();
  }

  function datosInsumoHtml(insumo, esNuevo) {
    var i = insumo || {};
    return (
      '<div class="form-grid">' +
      '<label class="field" style="grid-column:1/-1"><span class="field-label">Nombre</span>' +
      '<input id="f-nombre" type="text" maxlength="120" value="' +
      esc(i.nombre || "") +
      '"></label>' +
      '<label class="field"><span class="field-label">Tipo</span><select id="f-tipo">' +
      optionsHTML(["MATERIA_PRIMA", "EMPAQUE", "VENTA_DIRECTA"], TIPO_LABEL, i.tipo_insumo || "MATERIA_PRIMA") +
      "</select></label>" +
      '<label class="field"><span class="field-label">Unidad de medida</span><select id="f-unidad">' +
      optionsHTML(["UNIDAD", "ML", "GR"], UNIDAD_LABEL, i.unidad_medida || "UNIDAD") +
      "</select></label>" +
      '<label class="field"><span class="field-label">Subcategoría</span>' +
      '<select id="f-subcategoria">' +
      subcatSelectOptions(i.tipo_insumo || "MATERIA_PRIMA", i.subcategoria || "") +
      "</select></label>" +
      '<label class="field" id="f-subcategoria-otra-field"' +
      (i.subcategoria && !subcatEsConocida(i.tipo_insumo || "MATERIA_PRIMA", i.subcategoria) ? "" : " hidden") +
      '><span class="field-label">Subcategoría personalizada</span>' +
      '<input id="f-subcategoria-otra" type="text" maxlength="40" value="' +
      esc(i.subcategoria || "") +
      '"></label>' +
      '<label class="field"><span class="field-label">Proveedor</span>' +
      '<input id="f-proveedor" type="text" maxlength="100" value="' +
      esc(i.proveedor || "") +
      '"></label>' +
      (esNuevo
        ? '<label class="field"><span class="field-label">Stock inicial</span><input id="f-stock-inicial" type="number" step="any" min="0" value="0"></label>'
        : "") +
      '<label class="field"><span class="field-label">Stock mínimo</span><input id="f-min" type="number" step="any" min="0" value="' +
      esc(i.stock_minimo != null ? i.stock_minimo : 0) +
      '"></label>' +
      '<label class="field"><span class="field-label">Costo unitario</span><input id="f-costo" type="number" step="any" min="0" value="' +
      esc(i.costo_promedio_unidad != null ? i.costo_promedio_unidad : 0) +
      '"></label>' +
      '<label class="field"><span class="field-label">Prioridad en Merma</span><input id="f-prioridad" type="number" step="1" min="0" value="' +
      esc(i.prioridad_merma != null ? i.prioridad_merma : 100) +
      '"></label>' +
      "</div>" +
      '<div class="section-label">Visibilidad</div><div class="form-grid">' +
      switchRow("f-visible", "Visible en Merma (TMA)", i.visible_en_merma !== false) +
      switchRow("f-activo", "Activo", i.activo !== false) +
      "</div>"
    );
  }

  function wireDatosInsumo(bodyEl, footEl, insumo, esNuevo, repintar) {
    var btn = footEl.querySelector("[data-role='guardar']");
    var tipoEl = bodyEl.querySelector("#f-tipo");
    var subcatEl = bodyEl.querySelector("#f-subcategoria");
    var otraField = bodyEl.querySelector("#f-subcategoria-otra-field");
    var otraInput = bodyEl.querySelector("#f-subcategoria-otra");

    function syncOtra() {
      if (!subcatEl || !otraField) return;
      var mostrar = subcatEl.value === "__otra__";
      otraField.hidden = !mostrar;
      if (mostrar && otraInput) otraInput.focus();
    }
    function valorSubcategoria() {
      if (!subcatEl) return null;
      if (subcatEl.value === "__otra__") {
        var v = otraInput ? otraInput.value.trim() : "";
        return v || null;
      }
      return subcatEl.value || null;
    }
    if (tipoEl && subcatEl) {
      tipoEl.addEventListener("change", function () {
        subcatEl.innerHTML = subcatSelectOptions(tipoEl.value, "");
        syncOtra();
      });
    }
    if (subcatEl) subcatEl.addEventListener("change", syncOtra);
    syncOtra();

    btn.addEventListener("click", function () {
      var nombre = bodyEl.querySelector("#f-nombre").value.trim();
      if (!nombre) {
        toast("Falta el nombre", "El insumo necesita un nombre.", "warn");
        return;
      }
      var payload = {
        nombre: nombre,
        tipo_insumo: tipoEl.value,
        unidad_medida: bodyEl.querySelector("#f-unidad").value,
        subcategoria: valorSubcategoria(),
        proveedor: bodyEl.querySelector("#f-proveedor").value.trim() || null,
        stock_minimo: String(num(bodyEl.querySelector("#f-min").value)),
        costo_promedio_unidad: String(num(bodyEl.querySelector("#f-costo").value)),
        prioridad_merma: parseInt(bodyEl.querySelector("#f-prioridad").value, 10) || 0,
        visible_en_merma: bodyEl.querySelector("#f-visible").checked,
        activo: bodyEl.querySelector("#f-activo").checked,
      };
      if (esNuevo) {
        payload.stock_actual = String(num(bodyEl.querySelector("#f-stock-inicial").value));
      }
      btnLoading(btn, true);
      var p = esNuevo
        ? api("/api/v1/admin/insumos", { method: "POST", body: payload })
        : api("/api/v1/admin/insumos/" + insumo.id, { method: "PATCH", body: payload });
      p.then(function (u) {
        toast(esNuevo ? "Insumo creado" : "Insumo actualizado", u.nombre, "ok");
        if (esNuevo) state.insumos.push(u);
        else replaceInsumo(u);
        closeDrawer();
        render();
      }).catch(function (err) {
        btnLoading(btn, false);
        toast("No se pudo guardar", err.message, "error");
      });
    });

    var eliminar = footEl.querySelector("[data-role='eliminar']");
    if (eliminar) {
      eliminar.addEventListener("click", function () {
        eliminarInsumo(insumo, footEl, repintar);
      });
    }
  }

  function datosMezclaHtml(mezcla, esNuevo) {
    var m = mezcla || {};
    return (
      '<div class="form-grid">' +
      '<label class="field" style="grid-column:1/-1"><span class="field-label">Nombre</span>' +
      '<input id="f-nombre" type="text" maxlength="120" value="' +
      esc(m.nombre || "") +
      '"></label>' +
      '<label class="field"><span class="field-label">Proveedor</span>' +
      '<input id="f-proveedor" type="text" maxlength="100" value="' +
      esc(m.proveedor || "") +
      '"></label>' +
      '<label class="field"><span class="field-label">Color del sabor</span>' +
      '<input id="f-color" type="color" value="' +
      esc(m.color_hex || "#10B981") +
      '"></label>' +
      (esNuevo
        ? '<label class="field"><span class="field-label">Stock inicial (ml)</span><input id="f-stock" type="number" step="any" min="0" value="0"></label>'
        : "") +
      '<label class="field"><span class="field-label">Capacidad bolsa (ml)</span><input id="f-capacidad" type="number" step="any" min="1" value="' +
      esc(m.capacidad_bolsa_ml != null ? m.capacidad_bolsa_ml : 6000) +
      '"></label>' +
      '<label class="field"><span class="field-label">Stock mínimo (ml)</span><input id="f-min" type="number" step="any" min="0" value="' +
      esc(m.stock_minimo_ml != null ? m.stock_minimo_ml : 0) +
      '"></label>' +
      '<label class="field"><span class="field-label">Costo por ml</span><input id="f-costo" type="number" step="any" min="0" value="' +
      esc(m.costo_por_ml != null ? m.costo_por_ml : 0) +
      '"></label>' +
      '<label class="field"><span class="field-label">Graduación (%vol)</span><input id="f-graduacion" type="number" step="any" min="0" max="100" value="' +
      esc(m.graduacion_alcohol != null ? m.graduacion_alcohol : 0) +
      '"></label>' +
      '<label class="field" style="grid-column:1/-1"><span class="field-label">Licores (separados por coma)</span>' +
      '<input id="f-licores" type="text" placeholder="Vodka, Ron" value="' +
      esc((m.licores || []).join(", ")) +
      '"></label>' +
      "</div>" +
      '<div class="section-label">Estado</div><div class="form-grid">' +
      switchRow("f-activo", "Activa", m.activo !== false) +
      "</div>"
    );
  }

  function wireDatosMezcla(bodyEl, footEl, mezcla, esNuevo, repintar) {
    var btn = footEl.querySelector("[data-role='guardar']");
    btn.addEventListener("click", function () {
      var nombre = bodyEl.querySelector("#f-nombre").value.trim();
      if (!nombre) {
        toast("Falta el nombre", "La mezcla necesita un nombre.", "warn");
        return;
      }
      var licores = bodyEl
        .querySelector("#f-licores")
        .value.split(",")
        .map(function (s) {
          return s.trim();
        })
        .filter(Boolean);
      var payload = {
        nombre: nombre,
        proveedor: bodyEl.querySelector("#f-proveedor").value.trim() || null,
        licores: licores,
        graduacion_alcohol: String(num(bodyEl.querySelector("#f-graduacion").value)),
        color_hex: bodyEl.querySelector("#f-color").value || "#10B981",
        capacidad_bolsa_ml: String(num(bodyEl.querySelector("#f-capacidad").value)),
        stock_minimo_ml: String(num(bodyEl.querySelector("#f-min").value)),
        costo_por_ml: String(num(bodyEl.querySelector("#f-costo").value)),
      };
      if (esNuevo) {
        payload.stock_ml = String(num(bodyEl.querySelector("#f-stock").value));
      } else {
        payload.activo = bodyEl.querySelector("#f-activo").checked;
      }
      btnLoading(btn, true);
      var p = esNuevo
        ? api("/api/v1/admin/mezclas", { method: "POST", body: payload })
        : api("/api/v1/admin/mezclas/" + mezcla.id, { method: "PATCH", body: payload });
      p.then(function (u) {
        toast(esNuevo ? "Mezcla creada" : "Mezcla actualizada", nombreMezclaLimpio(u.nombre), "ok");
        if (esNuevo) state.mezclas.push(u);
        else replaceMezcla(u);
        closeDrawer();
        render();
      }).catch(function (err) {
        btnLoading(btn, false);
        toast("No se pudo guardar", err.message, "error");
      });
    });

    var eliminar = footEl.querySelector("[data-role='eliminar']");
    if (eliminar) {
      eliminar.addEventListener("click", function () {
        eliminarMezcla(mezcla, footEl, repintar);
      });
    }
  }

  /* ---------------------------------------------------------------------- *
   * 11. Sección Productos
   * ---------------------------------------------------------------------- */
  function nombreInsumo(insumoId) {
    var found = null;
    state.insumos.forEach(function (i) {
      if (i.id === insumoId) found = i;
    });
    return found ? found.nombre : null;
  }
  function resumenProducto(p) {
    if (p.categoria === "DIRECTO") {
      var ins = nombreInsumo(p.insumo_directo_id);
      return "Venta directa" + (ins ? " · " + ins : "");
    }
    var n = (p.receta || []).filter(function (r) {
      return r.insumo_id != null;
    }).length;
    var partes = [n + (n === 1 ? " insumo" : " insumos")];
    var ml = num(p.ml_granizado);
    if (ml > 0) partes.push(fmtVolumen(ml) + " granizado");
    return partes.join(" · ");
  }
  function productoEstadoHTML(p) {
    if (!p.activo) return '<span class="pill pill--off">Pausado</span>';
    if (p.disponible_en_tma) return '<span class="pill pill--ok">Visible en TMA</span>';
    return (
      '<span class="pill pill--agotado">Agotado: ' +
      esc(p.motivo_no_disponible || "sin stock") +
      "</span>"
    );
  }
  function productoPasaFiltro(p) {
    if (p.categoria !== state.prodTab) return false;
    var v = state.prodFiltro;
    var q = v.q.trim().toLowerCase();
    if (q && p.nombre.toLowerCase().indexOf(q) === -1) return false;
    if (v.estado === "activos") return !!p.activo;
    if (v.estado === "pausados") return !p.activo;
    return true;
  }
  function productoRowHTML(p) {
    return (
      '<div class="row grid-producto' +
      (p.activo ? "" : " is-dim") +
      '" data-action="open-producto" data-id="' +
      p.id +
      '">' +
      '<div class="cell-main"><div class="cell-title"><span class="name">' +
      esc(p.nombre) +
      '</span></div><div class="cell-sub">' +
      esc(CAT_LABEL[p.categoria] || p.categoria) +
      "</div></div>" +
      '<div class="cell-num">' +
      fmtMoney(p.precio_venta) +
      "</div>" +
      '<div class="cell-main col-hide-md"><div class="cell-sub" style="margin:0">' +
      esc(resumenProducto(p)) +
      "</div></div>" +
      '<div class="col-hide-sm">' +
      productoEstadoHTML(p) +
      "</div>" +
      '<div class="row-actions">' +
      '<label class="switch" title="Activo / Pausado" data-stop="1">' +
      '<input type="checkbox" data-action="toggle-producto" data-id="' +
      p.id +
      '"' +
      (p.activo ? " checked" : "") +
      '><span class="switch-track"></span></label>' +
      "</div>" +
      '<div class="chev">›</div>' +
      "</div>"
    );
  }
  function renderProdList() {
    var region = $("#list-region");
    if (!region) return;
    var items = state.productos.filter(productoPasaFiltro);
    var html = '<div class="list">';
    html +=
      '<div class="list-head grid-producto"><div>Producto</div><div>Precio</div><div class="col-hide-md">Composición</div><div class="col-hide-sm">Estado en TMA</div><div>Activo</div><div></div></div>';
    html += items.length
      ? items.map(productoRowHTML).join("")
      : emptyRow("No hay productos en esta categoría con ese filtro.");
    html += "</div>";
    region.innerHTML = html;
    syncProdActive();
  }
  function syncProdActive() {
    $$(".tabs button[data-prodtab]").forEach(function (b) {
      b.classList.toggle("is-active", b.getAttribute("data-prodtab") === state.prodTab);
    });
  }
  function option2(value, label, sel) {
    return (
      '<option value="' +
      esc(value) +
      '"' +
      (value === sel ? " selected" : "") +
      ">" +
      esc(label) +
      "</option>"
    );
  }

  function renderProductos() {
    var visibles = state.productos.filter(function (p) {
      return p.disponible_en_tma;
    }).length;
    var pausados = state.productos.filter(function (p) {
      return !p.activo;
    }).length;
    var agotados = state.productos.filter(function (p) {
      return p.activo && !p.disponible_en_tma;
    }).length;

    var html = "";
    html +=
      '<div class="section-head"><div><h1>Productos</h1><div class="section-sub">' +
      '<span class="pill pill--accent">' +
      esc(nombreSede()) +
      "</span><span>" +
      state.productos.length +
      " productos en el catálogo</span></div></div>" +
      '<div class="section-actions">' +
      '<button class="btn btn-ghost" type="button" data-action="refresh">↻ Actualizar</button>' +
      '<button class="btn btn-primary" type="button" data-action="new-producto">+ Nuevo producto</button>' +
      "</div></div>";

    html +=
      '<div class="kpis kpis--3">' +
      kpiHTML("Visibles en TMA", visibles, "Listos para vender", null) +
      kpiHTML("Pausados", pausados, "Ocultos en la TMA", "warn") +
      kpiHTML("Agotados por stock", agotados, "Activos sin disponibilidad", "danger") +
      "</div>";

    html +=
      '<div class="toolbar"><div class="tabs">' +
      '<button type="button" data-prodtab="COMPUESTO" data-action="prod-tab" class="' +
      (state.prodTab === "COMPUESTO" ? "is-active" : "") +
      '">Compuestos</button>' +
      '<button type="button" data-prodtab="DIRECTO" data-action="prod-tab" class="' +
      (state.prodTab === "DIRECTO" ? "is-active" : "") +
      '">Venta Directa</button>' +
      '<button type="button" data-prodtab="ADICIONAL" data-action="prod-tab" class="' +
      (state.prodTab === "ADICIONAL" ? "is-active" : "") +
      '">Adicionales</button>' +
      "</div></div>";

    html +=
      '<div class="filterbar">' +
      '<div class="search"><input id="prod-search" type="search" placeholder="Buscar producto…" value="' +
      esc(state.prodFiltro.q) +
      '"></div>' +
      '<div class="filter-right"><select id="prod-estado">' +
      option2("todos", "Todos", state.prodFiltro.estado) +
      option2("activos", "Activos", state.prodFiltro.estado) +
      option2("pausados", "Pausados", state.prodFiltro.estado) +
      "</select></div></div>";

    html += '<div id="list-region"></div>';
    DOM.content.innerHTML = html;

    var search = $("#prod-search");
    if (search) {
      search.addEventListener(
        "input",
        debounce(function () {
          state.prodFiltro.q = search.value;
          renderProdList();
        }, 120)
      );
    }
    var sel = $("#prod-estado");
    if (sel) {
      sel.addEventListener("change", function () {
        state.prodFiltro.estado = sel.value;
        renderProdList();
      });
    }

    renderProdList();
  }

  /* ---------------------------------------------------------------------- *
   * 12. Drawer de Producto (crear / editar)
   * ---------------------------------------------------------------------- */
  function draftFrom(p) {
    if (!p) {
      return {
        id: null,
        nombre: "",
        categoria: "COMPUESTO",
        precio_venta: 0,
        activo: true,
        descuenta_tanque: true,
        insumo_directo_id: null,
        receta: [
          {
            insumo_id: null,
            es_liquido_tanque: true,
            cantidad_requerida: 200,
            afecta_disponibilidad: true,
            es_removible: false,
          },
        ],
      };
    }
    return {
      id: p.id,
      nombre: p.nombre,
      categoria: p.categoria,
      precio_venta: num(p.precio_venta),
      activo: p.activo,
      descuenta_tanque: !!p.descuenta_tanque,
      insumo_directo_id: p.insumo_directo_id,
      receta: (p.receta || []).map(function (r) {
        return {
          insumo_id: r.insumo_id,
          es_liquido_tanque: !!r.es_liquido_tanque,
          cantidad_requerida: num(r.cantidad_requerida),
          afecta_disponibilidad: r.afecta_disponibilidad !== false,
          es_removible: !!r.es_removible,
        };
      }),
    };
  }
  function getLiquido(draft) {
    for (var i = 0; i < draft.receta.length; i++) {
      if (draft.receta[i].es_liquido_tanque) return draft.receta[i];
    }
    return null;
  }
  function setLiquido(draft, ml) {
    var cantidad = num(ml);
    var liq = getLiquido(draft);
    if (cantidad <= 0) {
      draft.receta = draft.receta.filter(function (r) {
        return !r.es_liquido_tanque;
      });
      return;
    }
    if (liq) {
      liq.cantidad_requerida = cantidad;
    } else {
      draft.receta.unshift({
        insumo_id: null,
        es_liquido_tanque: true,
        cantidad_requerida: cantidad,
        afecta_disponibilidad: true,
        es_removible: false,
      });
    }
  }
  function tmaCardHtml(draft) {
    var off = !draft.activo;
    var estado = off
      ? '<span class="pill pill--off">Pausado</span>'
      : '<span class="pill pill--ok">Visible en TMA</span>';
    return (
      '<div class="tma-card' +
      (off ? " is-off" : "") +
      '"><div class="tc-name">' +
      esc(draft.nombre || "Producto sin nombre") +
      '</div><div class="tc-price">' +
      fmtMoney(draft.precio_venta) +
      '</div><div class="tc-foot">' +
      estado +
      '<span class="muted" style="font-size:11px">' +
      esc(CAT_LABEL[draft.categoria] || draft.categoria) +
      "</span></div></div>"
    );
  }
  function abrirDrawerProducto(p) {
    var esNuevo = !p;
    var draft = draftFrom(p);
    var tab = "datos";
    function render() {
      var tabs = [
        { id: "datos", label: "Datos y receta", activo: tab === "datos" },
        { id: "viabilidad", label: "Analizar viabilidad", activo: tab === "viabilidad" },
      ];
      presentOrOpen({
        titulo: esNuevo ? "Nuevo producto" : draft.nombre || "Producto",
        eyebrow: esNuevo
          ? "Crear producto"
          : "Producto · " + (CAT_LABEL[draft.categoria] || draft.categoria),
        tabs: tabs,
        bodyHtml:
          tab === "viabilidad" ? viabilidadHtml(draft) : productoFormHtml(draft, esNuevo),
        footHtml: tab === "viabilidad" ? "" : footProductoHtml(esNuevo),
        onMount: function (bodyEl, footEl) {
          if (tab === "viabilidad") wireViabilidad(bodyEl, draft);
          else wireProducto(bodyEl, footEl, draft, esNuevo, render);
        },
      });
    }
    drawerTabHandler = function (t) {
      tab = t;
      render();
    };
    drawerObjetivo = "producto";
    render();
  }
  function footProductoHtml(esNuevo) {
    var html = "";
    if (!esNuevo) {
      html +=
        '<button class="btn btn-danger" type="button" data-role="eliminar">Eliminar producto</button>';
    }
    html += '<span class="spacer"></span>';
    html +=
      '<button class="btn btn-primary" type="button" data-role="guardar">' +
      (esNuevo ? "Crear producto" : "Guardar producto") +
      "</button>";
    return html;
  }

  function viabMezclaOptions(sel) {
    var html =
      '<option value="__promedio__"' +
      (sel === "__promedio__" ? " selected" : "") +
      ">Promedio de mezclas activas</option>";
    mezclasActivas().forEach(function (m) {
      html +=
        '<option value="' +
        m.id +
        '"' +
        (String(sel) === String(m.id) ? " selected" : "") +
        ">" +
        esc(nombreMezclaLimpio(m.nombre)) +
        " · " +
        fmtMoney(m.costo_por_ml) +
        "/ml</option>";
    });
    return html;
  }

  function desgloseCostos(draft, costoBase) {
    var lineas = [];
    if (draft.categoria === "COMPUESTO") {
      (draft.receta || []).forEach(function (r) {
        var cant = num(r.cantidad_requerida);
        if (r.es_liquido_tanque) {
          lineas.push({
            nombre: "Base de granizado",
            cantidad: cant,
            unidad: "ml",
            costoUnit: num(costoBase),
            subtotal: cant * num(costoBase),
          });
          return;
        }
        var ins = porId(state.insumos, r.insumo_id);
        if (!ins) return;
        var cu = num(ins.costo_promedio_unidad);
        lineas.push({
          nombre: ins.nombre,
          cantidad: cant,
          unidad: UNIDAD_LABEL[ins.unidad_medida] || ins.unidad_medida,
          costoUnit: cu,
          subtotal: cant * cu,
        });
      });
    } else {
      (draft.receta || []).forEach(function (r) {
        if (r.es_liquido_tanque) return;
        var ins = porId(state.insumos, r.insumo_id);
        if (!ins) return;
        var cant = num(r.cantidad_requerida);
        var cu = num(ins.costo_promedio_unidad);
        lineas.push({
          nombre: ins.nombre,
          cantidad: cant,
          unidad: UNIDAD_LABEL[ins.unidad_medida] || ins.unidad_medida,
          costoUnit: cu,
          subtotal: cant * cu,
        });
      });
      var insumoId = draft.categoria === "DIRECTO" ? draft.insumo_directo_id : null;
      if (!lineas.length && insumoId) {
        var insD = porId(state.insumos, insumoId);
        if (insD) {
          var cu2 = num(insD.costo_promedio_unidad);
          lineas.push({
            nombre: insD.nombre,
            cantidad: 1,
            unidad: UNIDAD_LABEL[insD.unidad_medida] || insD.unidad_medida,
            costoUnit: cu2,
            subtotal: cu2,
          });
        }
      }
    }
    var total = lineas.reduce(function (a, l) {
      return a + l.subtotal;
    }, 0);
    return { lineas: lineas, total: total };
  }

  function viabMetric(label, value, foot, tone) {
    return (
      '<div class="viab-metric' +
      (tone ? " viab-metric--" + tone : "") +
      '"><div class="viab-metric-label">' +
      esc(label) +
      '</div><div class="viab-metric-value">' +
      esc(value) +
      "</div>" +
      (foot ? '<div class="viab-metric-foot">' + esc(foot) + "</div>" : "") +
      "</div>"
    );
  }

  function viabMetricFood(foodCost) {
    var salud, tone, pill;
    if (foodCost <= 30) {
      salud = "Óptimo";
      tone = "ok";
      pill = "ok";
    } else if (foodCost <= 40) {
      salud = "Aceptable";
      tone = "warn";
      pill = "alerta";
    } else {
      salud = "Revisar precio";
      tone = "danger";
      pill = "critico";
    }
    return (
      '<div class="viab-metric viab-metric--' +
      tone +
      '"><div class="viab-metric-label">Food Cost</div><div class="viab-metric-value">' +
      esc(trimNum(foodCost.toFixed(1))) +
      '%</div><div class="viab-metric-foot"><span class="pill pill--' +
      pill +
      '">' +
      esc(salud) +
      "</span></div></div>"
    );
  }

  function viabilidadInner(draft, opts) {
    opts = opts || {};
    var sim =
      opts.precioSim != null && opts.precioSim !== ""
        ? num(opts.precioSim)
        : num(draft.precio_venta);
    var mezclaSel = opts.mezclaId != null ? opts.mezclaId : "__promedio__";
    var desg = desgloseCostos(draft, costoMezclaBase(mezclaSel));
    var cogs = desg.total;
    var margen = sim - cogs;
    var margenPct = sim > 0 ? (margen / sim) * 100 : 0;
    var roi = cogs > 0 ? (margen / cogs) * 100 : 0;
    var foodCost = sim > 0 ? (cogs / sim) * 100 : 0;
    var mult = cogs > 0 ? sim / cogs : 0;
    var precioSugerido = cogs > 0 ? cogs / 0.3 : 0;
    var ganancia100 = margen * 100;

    var html = "";
    html += '<div class="section-label first">Desglose unitario de costos</div>';
    if (draft.categoria === "COMPUESTO" && draft.descuenta_tanque) {
      html +=
        '<label class="field"><span class="field-label">Mezcla de referencia (base de granizado)</span><select id="viab-mezcla">' +
        viabMezclaOptions(mezclaSel) +
        "</select></label>";
    }
    if (!desg.lineas.length) {
      html +=
        '<div class="receta-empty">Sin costos registrados. Agrega insumos a la receta o vincula un insumo directo.</div>';
    } else {
      html += '<div class="viab-table">';
      html +=
        '<div class="viab-row viab-row--head"><div>Insumo</div><div class="r">Cantidad</div><div class="r">Costo unit.</div><div class="r">Subtotal</div><div class="r">%</div></div>';
      desg.lineas.forEach(function (l) {
        var pct = cogs > 0 ? (l.subtotal / cogs) * 100 : 0;
        html +=
          '<div class="viab-row"><div class="viab-nm">' +
          esc(l.nombre) +
          '</div><div class="r">' +
          esc(trimNum(l.cantidad)) +
          " " +
          esc(l.unidad) +
          '</div><div class="r">' +
          fmtMoney(l.costoUnit) +
          '</div><div class="r">' +
          fmtMoney(l.subtotal) +
          '</div><div class="r">' +
          trimNum(pct.toFixed(1)) +
          "%</div></div>";
      });
      html +=
        '<div class="viab-row viab-row--total"><div>COGS unitario</div><div class="r"></div><div class="r"></div><div class="r">' +
        fmtMoney(cogs) +
        '</div><div class="r">100%</div></div>';
      html += "</div>";
    }

    html += '<div class="section-label">Métricas financieras</div>';
    html += '<div class="viab-metrics">';
    html += viabMetric("Costo (COGS)", fmtMoney(cogs), null, "muted");
    html += viabMetric("Precio de venta", fmtMoney(sim), null, null);
    html += viabMetric(
      "Margen bruto",
      fmtMoney(margen) + " · " + trimNum(margenPct.toFixed(1)) + "%",
      null,
      margen >= 0 ? "ok" : "danger"
    );
    html += viabMetric(
      "ROI / Markup",
      trimNum(roi.toFixed(1)) + "%",
      "Sobre el costo",
      roi >= 0 ? "ok" : "danger"
    );
    html += viabMetricFood(foodCost);
    html += viabMetric(
      "Multiplicador",
      mult > 0 ? trimNum(mult.toFixed(2)) + "×" : "—",
      "Precio / Costo",
      null
    );
    html += viabMetric("Precio sugerido", fmtMoney(precioSugerido), "Food cost 30%", "accent");
    html += viabMetric("Ganancia / 100 uds", fmtMoney(ganancia100), null, "ok");
    html += "</div>";
    return html;
  }

  function viabilidadHtml(draft) {
    return (
      '<div class="form-grid"><label class="field"><span class="field-label">Simular precio de venta</span>' +
      '<input id="viab-precio" type="number" step="any" min="0" value="' +
      esc(num(draft.precio_venta)) +
      '"></label></div>' +
      '<div id="viab-root">' +
      viabilidadInner(draft, {}) +
      "</div>"
    );
  }

  function wireViabilidad(bodyEl, draft) {
    var root = bodyEl.querySelector("#viab-root");
    var precioEl = bodyEl.querySelector("#viab-precio");
    var estado = { precioSim: null, mezclaId: null };
    function wireRoot() {
      if (!root) return;
      var sel = root.querySelector("#viab-mezcla");
      if (sel) {
        sel.addEventListener("change", function () {
          estado.mezclaId = sel.value;
          repintar();
        });
      }
    }
    function repintar() {
      if (!root) return;
      root.innerHTML = viabilidadInner(draft, estado);
      wireRoot();
    }
    if (precioEl) {
      precioEl.addEventListener("input", function () {
        estado.precioSim = precioEl.value;
        repintar();
      });
    }
    wireRoot();
  }

  function insumoOptions(draft) {
    var usados = {};
    draft.receta.forEach(function (r) {
      if (r.insumo_id) usados[r.insumo_id] = true;
    });
    return state.insumos
      .filter(function (i) {
        return i.activo && !usados[i.id];
      })
      .map(function (i) {
        return '<option value="' + i.id + '">' + esc(i.nombre) + "</option>";
      })
      .join("");
  }
  function insumoDirectoOptions(sel) {
    var html = '<option value="">Selecciona un insumo…</option>';
    state.insumos
      .filter(function (i) {
        return i.activo;
      })
      .forEach(function (i) {
        html +=
          '<option value="' + i.id + '"' + (i.id === sel ? " selected" : "") + ">" + esc(i.nombre) + "</option>";
      });
    return html;
  }
  function recetaEditorHtml(draft) {
    var insumoRows = [];
    draft.receta.forEach(function (r, i) {
      if (!r.es_liquido_tanque) insumoRows.push({ r: r, i: i });
    });
    var html = '<div class="section-label">Receta (ingredientes por unidad)</div>';
    html += '<div class="receta">';
    html +=
      '<div class="receta-row receta-row--head"><div>Ingrediente</div><div>Cantidad</div><div class="col-afecta">Afecta</div><div></div><div></div></div>';
    if (!insumoRows.length) {
      html += '<div class="receta-empty">Sin insumos. Agrega el primero abajo.</div>';
    } else {
      html += insumoRows
        .map(function (item) {
          var r = item.r;
          var ins = null;
          state.insumos.forEach(function (x) {
            if (x.id === r.insumo_id) ins = x;
          });
          var nombre = ins ? ins.nombre : "Insumo #" + r.insumo_id;
          var unidad = ins ? UNIDAD_LABEL[ins.unidad_medida] || ins.unidad_medida : "";
          var stockTxt = ins
            ? ins.unidad_medida === "ML"
              ? fmtVolumen(ins.stock_actual)
              : trimNum(ins.stock_actual) + " " + (UNIDAD_LABEL[ins.unidad_medida] || "")
            : "—";
          return (
            '<div class="receta-row" data-rindex="' +
            item.i +
            '">' +
            '<div class="receta-name"><div class="nm">' +
            esc(nombre) +
            ' <span class="unit-tag">' +
            esc(unidad) +
            '</span></div><div class="mt">Stock: ' +
            esc(stockTxt) +
            "</div></div>" +
            '<div><input type="number" step="any" min="0" data-role="receta-cantidad" value="' +
            esc(r.cantidad_requerida) +
            '"></div>' +
            '<div class="col-afecta mini-toggle"><input type="checkbox" data-role="receta-afecta"' +
            (r.afecta_disponibilidad ? " checked" : "") +
            ' title="Cuenta para la disponibilidad"></div>' +
            '<div class="receta-actions"><button type="button" class="icon-btn" data-role="receta-quitar" title="Quitar">×</button></div>' +
            "<div></div></div>"
          );
        })
        .join("");
    }
    html += "</div>";
    html +=
      '<div class="add-insumo"><select id="add-insumo"><option value="">+ Añadir insumo…</option>' +
      insumoOptions(draft) +
      '</select><input id="add-cantidad" type="number" step="any" min="0" placeholder="Cant.">' +
      '<button class="btn btn-ghost btn-sm" type="button" data-role="add-insumo">Agregar</button></div>';
    return html;
  }

  function productoFormHtml(draft, esNuevo) {
    var cat = draft.categoria;
    var html =
      '<div class="tma-preview"><div class="cap">Vista previa en la TMA</div><div id="tma-preview-card"></div></div>';
    html += '<div class="form-grid">';
    html +=
      '<label class="field" style="grid-column:1/-1"><span class="field-label">Nombre</span>' +
      '<input id="p-nombre" type="text" maxlength="100" value="' +
      esc(draft.nombre) +
      '"></label>';
    html +=
      '<label class="field"><span class="field-label">Categoría</span><select id="p-categoria">' +
      '<option value="COMPUESTO"' +
      (cat === "COMPUESTO" ? " selected" : "") +
      ">Compuesto</option>" +
      '<option value="DIRECTO"' +
      (cat === "DIRECTO" ? " selected" : "") +
      ">Venta directa</option>" +
      '<option value="ADICIONAL"' +
      (cat === "ADICIONAL" ? " selected" : "") +
      ">Adicional</option>" +
      "</select></label>";
    html +=
      '<label class="field"><span class="field-label">Precio de venta</span>' +
      '<input id="p-precio" type="number" step="any" min="0" value="' +
      esc(draft.precio_venta) +
      '"></label>';
    html += "</div>";

    html += '<div class="form-grid">' + switchRow("p-activo", "Activo (visible en la TMA)", draft.activo) + "</div>";

    if (cat === "DIRECTO") {
      html +=
        '<div class="form-grid"><label class="field" style="grid-column:1/-1"><span class="field-label">Insumo directo (stock exacto)</span><select id="p-insumo-directo">' +
        insumoDirectoOptions(draft.insumo_directo_id) +
        "</select></label></div>";
    } else {
      if (cat === "COMPUESTO") {
        html +=
          '<div class="form-grid">' +
          switchRow("p-descuenta", "Descuenta tanque (granizado)", draft.descuenta_tanque) +
          "</div>";
        if (draft.descuenta_tanque) {
          var liq = getLiquido(draft);
          html +=
            '<div class="form-grid"><label class="field" style="grid-column:1/-1"><span class="field-label">ml de granizado por unidad (líquido de tanque)</span>' +
            '<input id="p-ml" type="number" step="any" min="0" value="' +
            esc(liq ? liq.cantidad_requerida : 0) +
            '"></label></div>';
        }
      }
      html += recetaEditorHtml(draft);
    }
    return html;
  }

  function wireProducto(bodyEl, footEl, draft, esNuevo, repintar) {
    function pintarPreview() {
      var card = bodyEl.querySelector("#tma-preview-card");
      if (card) card.innerHTML = tmaCardHtml(draft);
    }
    var nombreEl = bodyEl.querySelector("#p-nombre");
    var precioEl = bodyEl.querySelector("#p-precio");
    var activoEl = bodyEl.querySelector("#p-activo");
    var catEl = bodyEl.querySelector("#p-categoria");
    if (nombreEl) {
      nombreEl.addEventListener("input", function () {
        draft.nombre = nombreEl.value;
        pintarPreview();
      });
    }
    if (precioEl) {
      precioEl.addEventListener("input", function () {
        draft.precio_venta = num(precioEl.value);
        pintarPreview();
      });
    }
    if (activoEl) {
      activoEl.addEventListener("change", function () {
        draft.activo = activoEl.checked;
        pintarPreview();
      });
    }
    if (catEl) {
      catEl.addEventListener("change", function () {
        draft.categoria = catEl.value;
        if (draft.categoria !== "COMPUESTO") {
          draft.receta = draft.receta.filter(function (r) {
            return !r.es_liquido_tanque;
          });
        } else if (draft.descuenta_tanque && !getLiquido(draft)) {
          setLiquido(draft, 200);
        }
        repintar();
      });
    }
    var descEl = bodyEl.querySelector("#p-descuenta");
    if (descEl) {
      descEl.addEventListener("change", function () {
        draft.descuenta_tanque = descEl.checked;
        if (draft.descuenta_tanque) {
          setLiquido(draft, 200);
        } else {
          draft.receta = draft.receta.filter(function (r) {
            return !r.es_liquido_tanque;
          });
        }
        repintar();
      });
    }
    var mlEl = bodyEl.querySelector("#p-ml");
    if (mlEl) {
      mlEl.addEventListener("input", function () {
        setLiquido(draft, mlEl.value);
      });
    }
    var insumoDirectoEl = bodyEl.querySelector("#p-insumo-directo");
    if (insumoDirectoEl) {
      insumoDirectoEl.addEventListener("change", function () {
        draft.insumo_directo_id = Number(insumoDirectoEl.value) || null;
      });
    }

    $$(".receta-row[data-rindex]", bodyEl).forEach(function (row) {
      var idx = Number(row.getAttribute("data-rindex"));
      var qty = row.querySelector('[data-role="receta-cantidad"]');
      var afecta = row.querySelector('[data-role="receta-afecta"]');
      var quitar = row.querySelector('[data-role="receta-quitar"]');
      if (qty) {
        qty.addEventListener("change", function () {
          draft.receta[idx].cantidad_requerida = num(qty.value);
        });
      }
      if (afecta) {
        afecta.addEventListener("change", function () {
          draft.receta[idx].afecta_disponibilidad = afecta.checked;
        });
      }
      if (quitar) {
        quitar.addEventListener("click", function () {
          draft.receta.splice(idx, 1);
          repintar();
        });
      }
    });
    var addSel = bodyEl.querySelector("#add-insumo");
    var addCant = bodyEl.querySelector("#add-cantidad");
    var addBtn = bodyEl.querySelector('[data-role="add-insumo"]');
    if (addBtn) {
      addBtn.addEventListener("click", function () {
        var id = Number(addSel.value);
        var cant = num(addCant.value);
        if (!id) {
          toast("Elige un insumo", "Selecciona el insumo a agregar.", "warn");
          return;
        }
        if (!(cant > 0)) {
          toast("Cantidad inválida", "La cantidad debe ser mayor a cero.", "warn");
          return;
        }
        draft.receta.push({
          insumo_id: id,
          es_liquido_tanque: false,
          cantidad_requerida: cant,
          afecta_disponibilidad: true,
          es_removible: false,
        });
        repintar();
      });
    }

    pintarPreview();

    var guardar = footEl.querySelector('[data-role="guardar"]');
    if (guardar) {
      guardar.addEventListener("click", function () {
        guardarProducto(draft, esNuevo, guardar, repintar, footEl);
      });
    }
    var eliminar = footEl.querySelector('[data-role="eliminar"]');
    if (eliminar) {
      eliminar.addEventListener("click", function () {
        eliminarProducto(draft, footEl, repintar);
      });
    }
  }

  function guardarProducto(draft, esNuevo, btn, repintar, footEl) {
    if (!draft.nombre.trim()) {
      toast("Falta el nombre", "El producto necesita un nombre.", "warn");
      return;
    }
    if (draft.categoria === "DIRECTO" && !draft.insumo_directo_id) {
      toast("Falta el insumo", "Selecciona el insumo de la venta directa.", "warn");
      return;
    }
    var meta = {
      nombre: draft.nombre.trim(),
      categoria: draft.categoria,
      precio_venta: String(num(draft.precio_venta)),
      activo: !!draft.activo,
      descuenta_tanque: draft.categoria === "COMPUESTO" ? !!draft.descuenta_tanque : false,
      insumo_directo_id: draft.categoria === "DIRECTO" ? draft.insumo_directo_id : null,
    };
    var receta = draft.receta.map(function (r) {
      return {
        insumo_id: r.es_liquido_tanque ? null : r.insumo_id,
        es_liquido_tanque: !!r.es_liquido_tanque,
        cantidad_requerida: String(num(r.cantidad_requerida)),
        afecta_disponibilidad: r.afecta_disponibilidad !== false,
        es_removible: !!r.es_removible,
      };
    });
    btnLoading(btn, true);
    var created = null;
    var p = esNuevo
      ? api("/api/v1/admin/productos", {
          method: "POST",
          body: Object.assign({}, meta, { receta: receta }),
        })
      : api("/api/v1/admin/productos/" + draft.id, { method: "PATCH", body: meta });
    p.then(function (prod) {
      created = prod;
      // En edición se sincroniza la receta (los DIRECTO no tienen receta).
      if (!esNuevo && draft.categoria !== "DIRECTO") {
        return api("/api/v1/admin/productos/" + draft.id + "/receta", {
          method: "PUT",
          body: { receta: receta },
        });
      }
      return prod;
    })
      .then(function (prod) {
        var final = prod || created;
        toast(esNuevo ? "Producto creado" : "Producto actualizado", final.nombre, "ok");
        return Promise.all([cargarProductos(), cargarInsumos(), cargarMezclas()]);
      })
      .then(function () {
        closeDrawer();
        render();
      })
      .catch(function (err) {
        btnLoading(btn, false);
        toast("No se pudo guardar", err.message, "error");
      });
  }

  function eliminarProducto(draft, footEl, repintar) {
    footEl.innerHTML =
      '<div class="confirm-box">¿Eliminar «' +
      esc(draft.nombre) +
      "»?<small>Si el producto tiene ventas históricas, se archivará (se conserva para los reportes).</small>" +
      '<div class="confirm-actions"><button class="btn btn-danger-solid btn-sm" type="button" data-role="confirmar">Sí, eliminar</button>' +
      '<button class="btn btn-ghost btn-sm" type="button" data-role="cancelar">Cancelar</button></div></div>';
    footEl.querySelector('[data-role="cancelar"]').addEventListener("click", function () {
      repintar();
    });
    var confirmar = footEl.querySelector('[data-role="confirmar"]');
    confirmar.addEventListener("click", function () {
      btnLoading(confirmar, true);
      api("/api/v1/admin/productos/" + draft.id, { method: "DELETE" })
        .then(function (res) {
          var archivado = res.accion === "ARCHIVADO";
          toast(
            archivado ? "Producto archivado" : "Producto eliminado",
            res.mensaje,
            archivado ? "warn" : "ok"
          );
          return cargarProductos();
        })
        .then(function () {
          closeDrawer();
          render();
        })
        .catch(function (err) {
          btnLoading(confirmar, false);
          toast("No se pudo eliminar", err.message, "error");
        });
    });
  }

  /* ---------------------------------------------------------------------- *
   * 13. Eventos y arranque
   * ---------------------------------------------------------------------- */
  function porId(lista, id) {
    var found = null;
    lista.forEach(function (x) {
      if (x.id === id) found = x;
    });
    return found;
  }
  function replaceProducto(updated) {
    state.productos = state.productos.map(function (p) {
      return p.id === updated.id ? updated : p;
    });
  }

  function renderCargando() {
    DOM.content.innerHTML =
      '<div class="empty"><strong>Cargando el panel…</strong>Consultando la base de datos de la sede.</div>';
  }

  function bootApp() {
    pintarUsuario(getUser());
    showApp();
    state.section = "inventario";
    renderCargando();
    cargarTodo()
      .then(function () {
        render();
      })
      .catch(function (err) {
        if (err && (err.status === 403 || err.status === 401)) return; // ya gestionado
        DOM.content.innerHTML =
          '<div class="empty"><strong>No se pudo cargar el panel</strong>' +
          esc((err && err.message) || "Revisa la conexión con la API.") +
          "</div>";
        toast("Error de carga", (err && err.message) || "Sin conexión", "error");
      });
  }

  function refrescar() {
    return cargarTodo()
      .then(function () {
        render();
        toast("Datos actualizados", null, "ok");
      })
      .catch(function (err) {
        toast("No se pudo actualizar", err.message, "error");
      });
  }

  function autenticar(payload, btn) {
    setLoginError("");
    btnLoading(btn, true);
    api("/api/v1/auth/admin-login", { method: "POST", body: payload, auth: false })
      .then(function (res) {
        saveSession(res.access_token, res.usuario);
        var pin = $("#login-pin");
        if (pin) pin.value = "";
        var pass = $("#login-password");
        if (pass) pass.value = "";
        setLoginError("");
        bootApp();
      })
      .catch(function (err) {
        var msg =
          err.status === 403
            ? "Credenciales incorrectas, o la cuenta no es de administrador."
            : err.message || "No se pudo iniciar sesión.";
        setLoginError(msg);
      })
      .finally(function () {
        btnLoading(btn, false);
      });
  }

  function entrarConWeb() {
    var idEl = $("#login-identificador");
    var passEl = $("#login-password");
    var id = idEl ? idEl.value.trim() : "";
    var pass = passEl ? passEl.value : "";
    if (!id || !pass) {
      setLoginError("Completa el usuario y la contraseña.");
      return;
    }
    autenticar({ username: id, password: pass }, $("#login-submit"));
  }

  function entrarConPin() {
    var tgId = loginState.tgId;
    if (!tgId) {
      var raw = ($("#login-tg-id-input") || {}).value || "";
      raw = raw.trim();
      if (!/^\d+$/.test(raw)) {
        setLoginError("Ingresa un Telegram ID válido.");
        return;
      }
      tgId = Number(raw);
    }
    var pinEl = $("#login-pin");
    var pin = pinEl ? pinEl.value : "";
    if (!pin) {
      setLoginError("Ingresa tu PIN de administrador.");
      return;
    }
    autenticar({ telegram_id: tgId, password: pin }, $("#login-pin-submit"));
  }

  function wireLogin() {
    var form = $("#login-form");
    if (form) {
      form.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (loginState.mode === "telegram") entrarConPin();
        else entrarConWeb();
      });
    }
    var submitPin = $("#login-pin-submit");
    if (submitPin) {
      submitPin.addEventListener("click", function () {
        entrarConPin();
      });
    }
    var switchWeb = $("#login-switch-web");
    if (switchWeb) {
      switchWeb.addEventListener("click", function () {
        setLoginError("");
        aplicarModoLogin("web");
      });
    }
    var switchTg = $("#login-switch-tg");
    if (switchTg) {
      switchTg.addEventListener("click", function () {
        setLoginError("");
        aplicarModoLogin("telegram");
      });
    }
  }

  function wireNav() {
    $$(".nav-item[data-section]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (state.section === b.getAttribute("data-section")) return;
        state.section = b.getAttribute("data-section");
        setNavActiva();
        render();
      });
    });
    var logout = $("#logout-btn");
    if (logout) logout.addEventListener("click", doLogout);
  }

  function onContentClick(ev) {
    if (ev.target.closest("[data-stop]")) return;

    var chipInv = ev.target.closest("[data-invpill]");
    if (chipInv) {
      state.invFiltro.pill = chipInv.getAttribute("data-invpill");
      renderInvList();
      return;
    }
    var chipMez = ev.target.closest("[data-mezpill]");
    if (chipMez) {
      state.mezFiltro.pill = chipMez.getAttribute("data-mezpill");
      renderInvList();
      return;
    }

    var target = ev.target.closest("[data-action]");
    if (!target) return;
    var action = target.getAttribute("data-action");

    if (action === "kpi-filter") {
      var filtro = target.getAttribute("data-filter");
      // Toggle por pestaña: volver a pulsar el mismo KPI lo desactiva.
      if (state.invTab === "insumos") {
        state.invFiltro.pill = state.invFiltro.pill === filtro ? "todos" : filtro;
      } else {
        state.mezFiltro.pill = state.mezFiltro.pill === filtro ? "todas" : filtro;
      }
      render();
    } else if (action === "kpi-clear") {
      if (state.invTab === "insumos") state.invFiltro.pill = "todos";
      else state.mezFiltro.pill = "todas";
      render();
    } else if (action === "clear-kpi") {
      state.invFiltro.pill = "todos";
      state.mezFiltro.pill = "todas";
      render();
    } else if (action === "inv-tab") {
      var tab = target.getAttribute("data-tab");
      state.invTab = tab;
      // La pestaña Insumos limpia el filtro de KPI/estado y muestra todo.
      if (tab === "insumos") state.invFiltro.pill = "todos";
      render();
    } else if (action === "prod-tab") {
      state.prodTab = target.getAttribute("data-prodtab");
      render();
    } else if (action === "refresh") {
      refrescar();
    } else if (action === "new-inv") {
      if (state.invTab === "insumos") abrirDrawerInsumo(null);
      else abrirDrawerMezcla(null);
    } else if (action === "new-producto") {
      abrirDrawerProducto(null);
    } else if (action === "open-insumo") {
      abrirDrawerInsumo(porId(state.insumos, Number(target.getAttribute("data-id"))));
    } else if (action === "open-mezcla") {
      abrirDrawerMezcla(porId(state.mezclas, Number(target.getAttribute("data-id"))));
    } else if (action === "open-producto") {
      abrirDrawerProducto(porId(state.productos, Number(target.getAttribute("data-id"))));
    }
  }

  function onContentChange(ev) {
    var el = ev.target.closest('[data-action="toggle-producto"]');
    if (!el) return;
    var id = Number(el.getAttribute("data-id"));
    var producto = porId(state.productos, id);
    if (!producto) return;
    var nuevo = el.checked;
    el.disabled = true;
    api("/api/v1/admin/productos/" + id, { method: "PATCH", body: { activo: nuevo } })
      .then(function (updated) {
        replaceProducto(updated);
        toast(nuevo ? "Producto activado" : "Producto pausado", updated.nombre, "ok");
        renderProdList();
      })
      .catch(function (err) {
        el.checked = !nuevo;
        toast("No se pudo actualizar", err.message, "error");
      })
      .finally(function () {
        el.disabled = false;
      });
  }

  function wireContent() {
    DOM.content.addEventListener("click", onContentClick);
    DOM.content.addEventListener("change", onContentChange);
  }

  function wireDrawer() {
    if (DOM.drawerBackdrop) {
      DOM.drawerBackdrop.addEventListener("click", function () {
        closeDrawer();
      });
    }
    var cerrar = $("#drawer-close");
    if (cerrar) {
      cerrar.addEventListener("click", function () {
        closeDrawer();
      });
    }
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && drawerAbierto) closeDrawer();
    });
  }

  function boot() {
    cacheDom();
    wireLogin();
    wireNav();
    wireContent();
    wireDrawer();
    leerParametrosLogin();
    // Modo acceso rápido Telegram cuando se llega desde /admin_panel (?tg_id=…).
    loginState.mode = loginState.tgId ? "telegram" : "web";
    var token = getToken();
    if (token && tokenValido(token)) {
      bootApp();
    } else {
      clearSession();
      showLogin("");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();

