/**
 * @module tma/dom
 * Referencias al DOM de la Mini App: helpers `$`/`$$` y mapa centralizado
 * `elements`. Se cachea una sola vez al cargar el módulo (el HTML es estático,
 * así que los nodos existen desde el primer render).
 */

/**
 * `querySelector` con raíz opcional.
 * @param {string} selector Selector CSS.
 * @param {ParentNode} [root=document] Raíz de búsqueda.
 * @returns {Element|null} Primer nodo coincidente.
 */
export const $ = (selector, root = document) => root.querySelector(selector);

/**
 * `querySelectorAll` devolviendo un array.
 * @param {string} selector Selector CSS.
 * @param {ParentNode} [root=document] Raíz de búsqueda.
 * @returns {Element[]} Nodos coincidentes.
 */
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/** Mapa centralizado de nodos de la Mini App (evita consultas repetidas). */
export const elements = {
  authState: $("#auth-state"),
  appContent: $("#app-content"),
  staffChip: $("#staff-chip"),
  staffName: $("#staff-name"),
  branchLabel: $("#branch-label"),
  serviceStatus: $("#service-status"),
  connectionLabel: $("#connection-label"),
  refreshButton: $("#refresh-button"),
  cartCount: $("#cart-count"),
  productGrid: $("#product-grid"),
  categoryList: $("#category-list"),
  productSearch: $("#product-search"),
  menuEmpty: $("#menu-empty"),
  menuFlavorsEmpty: $("#menu-flavors-empty"),
  menuUpdated: $("#menu-updated"),
  menuView: $("#menu-view"),
  cartView: $("#cart-view"),
  cartLines: $("#cart-lines"),
  cartEmpty: $("#cart-empty"),
  orderOptions: $("#order-options"),
  orderSummary: $("#order-summary"),
  summarySubtotal: $("#summary-subtotal"),
  summaryDeliveryRow: $("#summary-delivery-row"),
  summaryDelivery: $("#summary-delivery"),
  summaryTotal: $("#summary-total"),
  deliveryToggle: $("#delivery-toggle"),
  deliveryFields: $("#delivery-fields"),
  deliveryAddress: $("#delivery-address"),
  deliveryFee: $("#delivery-fee"),
  deliveryFeeQuick: $("#delivery-fee-quick"),
  orderNote: $("#order-note"),
  submitOrder: $("#submit-order"),
  paymentOptions: $("#payment-options"),
  paymentMixed: $("#payment-mixed"),
  mixedMethodA: $("#mixed-method-a"),
  mixedAmountA: $("#mixed-amount-a"),
  mixedMethodB: $("#mixed-method-b"),
  mixedAmountB: $("#mixed-amount-b"),
  dialog: $("#product-dialog"),
  dialogName: $("#dialog-product-name"),
  dialogDescription: $("#dialog-product-description"),
  flavorSection: $("#flavor-section"),
  flavorOptions: $("#flavor-options"),
  addonsSection: $("#addons-section"),
  addonOptions: $("#addon-options"),
  itemNote: $("#item-note"),
  quantityValue: $("#quantity-value"),
  quantityAvail: $("#quantity-avail"),
  saveProduct: $("#save-product"),
  toastRegion: $("#toast-region"),
  // Fase 3.3 — vista Tanques.
  welcomeRow: $(".welcome-row"),
  bottomNav: $("#bottom-nav"),
  navTanksTab: $("#nav-tanks-tab"),
  tanksView: $("#tanks-view"),
  tankList: $("#tank-list"),
  tanksEmpty: $("#tanks-empty"),
  tanksUpdated: $("#tanks-updated"),
  tankDialog: $("#tank-dialog"),
  tankDialogTitle: $("#tank-dialog-title"),
  tankDialogSubtitle: $("#tank-dialog-subtitle"),
  tankDialogBody: $("#tank-dialog-body"),
  closeTankDialog: $("#close-tank-dialog"),
  // Fase 3.4 (cont.) — vista Merma.
  navMermaTab: $("#nav-merma-tab"),
  mermaView: $("#merma-view"),
  mermaPills: $("#merma-pills"),
  mermaList: $("#merma-list"),
  mermaEmpty: $("#merma-empty"),
  mermaUpdated: $("#merma-updated"),
  mermaSheet: $("#merma-sheet"),
  mermaSheetTitle: $("#merma-sheet-title"),
  mermaSheetEyebrow: $("#merma-sheet-eyebrow"),
  mermaSheetSubtitle: $("#merma-sheet-subtitle"),
  mermaSheetBody: $("#merma-sheet-body"),
  mermaSheetClose: $("#merma-sheet-close")
};
