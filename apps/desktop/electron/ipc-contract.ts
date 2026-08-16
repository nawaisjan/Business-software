/**
 * The one place that defines what the renderer is allowed to ask the main process to
 * do. preload.ts exposes exactly this shape via contextBridge; the renderer never gets
 * direct ipcRenderer access, so it can't invoke an arbitrary channel string.
 */
export const IPC_CHANNELS = {
  onboardingGetStatus: "onboarding:get-status",
  onboardingComplete: "onboarding:complete",
  dashboardSummary: "dashboard:summary",
  partiesList: "parties:list",
  partiesCreate: "parties:create",
  partiesRecordPayment: "parties:record-payment",
  partiesEditPayment: "parties:edit-payment",
  partiesDeletePayment: "parties:delete-payment",
  itemsList: "items:list",
  itemsCreate: "items:create",
  itemsGetBySku: "items:get-by-sku",
  itemsAssignSku: "items:assign-sku",
  itemsBulkCreate: "items:bulk-create",
  itemsBulkUpdate: "items:bulk-update",
  itemsGetLedger: "items:get-ledger",
  itemsGetStockByWarehouse: "items:get-stock-by-warehouse",
  warehousesList: "warehouses:list",
  warehousesCreate: "warehouses:create",
  inventoryTransferStock: "inventory:transfer-stock",
  inventoryAdjustStock: "inventory:adjust-stock",
  salesCreate: "sales:create",
  salesGetDetail: "sales:get-detail",
  purchasesCreate: "purchases:create",
  purchasesGetDetail: "purchases:get-detail",
  accountsList: "accounts:list",
  accountsCreate: "accounts:create",
  accountsRecordTransaction: "accounts:record-transaction",
  settingsUpdateProfile: "settings:update-profile",
  settingsBackupNow: "settings:backup-now",
  settingsRestoreBackup: "settings:restore-backup",
  reportsSale: "reports:sale",
  reportsDayBook: "reports:day-book",
  reportsCashFlow: "reports:cash-flow",
  reportsPartyStatement: "reports:party-statement",
  reportsStockSummary: "reports:stock-summary",
  usersList: "users:list",
  usersCreate: "users:create",
  usersVerifyPin: "users:verify-pin",
  invoiceSavePdf: "invoice:save-pdf",
  shellOpenExternal: "shell:open-external",
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];
