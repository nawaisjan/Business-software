import { contextBridge, ipcRenderer } from "electron";
import type {
  Party,
  Item,
  Sale,
  Purchase,
  Account,
  AccountLedgerEntry,
  Business,
  LedgerEvent,
  Warehouse,
  StockLedgerEntry,
} from "@business-suite/db";
import type {
  AppContext,
  DashboardSummary,
  PartyWithBalance,
  ItemWithStock,
  AccountWithBalance,
  CreatePartyInput,
  RecordPartyPaymentInput,
  EditPartyPaymentInput,
  CreateItemInput,
  UpdateItemInput,
  CreateSaleInput,
  SaleDetail,
  RecordSalePaymentInput,
  GetSaleReportInput,
  CreatePurchaseInput,
  PurchaseDetail,
  CreateAccountInput,
  RecordAccountTransactionInput,
  CompleteOnboardingInput,
  UpdateBusinessProfileInput,
  SaleReportResult,
  DayBookRow,
  CashFlowReportResult,
  PartyStatementResult,
  StockSummaryResult,
  SafeUser,
  CreateUserInput,
  VerifyUserPinInput,
  BulkCreateItemsResult,
  BulkItemUpdate,
  CreateWarehouseInput,
  TransferStockInput,
  AdjustItemStockInput,
  ItemLedgerRow,
  ItemStockByWarehouseRow,
  ItemProfitSummary,
  CreateCategoryInput,
  CreateUnitInput,
} from "@business-suite/core";
import type { Category, Unit } from "@business-suite/db";
import { IPC_CHANNELS } from "./ipc-contract";
import type { backupNow, restoreFromBackup } from "./settings";

/**
 * The only bridge between the renderer (untrusted-ish web content) and the main
 * process (full Node/filesystem access). The renderer never gets ipcRenderer
 * directly — only these named, single-purpose methods, each typed end-to-end so a
 * shape mismatch between a handler and a screen is a compile error, not a runtime one.
 */
const api = {
  getOnboardingStatus: (): Promise<AppContext | null> => ipcRenderer.invoke(IPC_CHANNELS.onboardingGetStatus),
  completeOnboarding: (input: CompleteOnboardingInput): Promise<AppContext> =>
    ipcRenderer.invoke(IPC_CHANNELS.onboardingComplete, input),
  getDashboardSummary: (): Promise<DashboardSummary> => ipcRenderer.invoke(IPC_CHANNELS.dashboardSummary),
  listParties: (search?: string): Promise<PartyWithBalance[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.partiesList, search),
  createParty: (input: CreatePartyInput): Promise<Party> => ipcRenderer.invoke(IPC_CHANNELS.partiesCreate, input),
  recordPartyPayment: (input: RecordPartyPaymentInput): Promise<LedgerEvent> =>
    ipcRenderer.invoke(IPC_CHANNELS.partiesRecordPayment, input),
  editPartyPayment: (input: EditPartyPaymentInput): Promise<LedgerEvent> =>
    ipcRenderer.invoke(IPC_CHANNELS.partiesEditPayment, input),
  deletePartyPayment: (entryId: string): Promise<{ reversed: true }> =>
    ipcRenderer.invoke(IPC_CHANNELS.partiesDeletePayment, entryId),
  listItems: (search?: string): Promise<ItemWithStock[]> => ipcRenderer.invoke(IPC_CHANNELS.itemsList, search),
  createItem: (input: CreateItemInput): Promise<Item> => ipcRenderer.invoke(IPC_CHANNELS.itemsCreate, input),
  updateItem: (itemId: string, input: UpdateItemInput): Promise<Item> =>
    ipcRenderer.invoke(IPC_CHANNELS.itemsUpdate, itemId, input),
  getItemBySku: (sku: string): Promise<Item | null> => ipcRenderer.invoke(IPC_CHANNELS.itemsGetBySku, sku),
  assignItemSku: (itemId: string): Promise<Item> => ipcRenderer.invoke(IPC_CHANNELS.itemsAssignSku, itemId),
  bulkCreateItems: (rows: unknown[]): Promise<BulkCreateItemsResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.itemsBulkCreate, rows),
  bulkUpdateItems: (updates: BulkItemUpdate[]): Promise<number> =>
    ipcRenderer.invoke(IPC_CHANNELS.itemsBulkUpdate, updates),
  getItemLedger: (itemId: string): Promise<ItemLedgerRow[]> => ipcRenderer.invoke(IPC_CHANNELS.itemsGetLedger, itemId),
  getItemStockByWarehouse: (itemId: string): Promise<ItemStockByWarehouseRow[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.itemsGetStockByWarehouse, itemId),
  getItemProfitSummary: (itemId: string, dateStart: number, dateEnd: number): Promise<ItemProfitSummary> =>
    ipcRenderer.invoke(IPC_CHANNELS.itemsGetProfitSummary, itemId, dateStart, dateEnd),
  listWarehouses: (): Promise<Warehouse[]> => ipcRenderer.invoke(IPC_CHANNELS.warehousesList),
  createWarehouse: (input: CreateWarehouseInput): Promise<Warehouse> =>
    ipcRenderer.invoke(IPC_CHANNELS.warehousesCreate, input),
  transferStock: (input: TransferStockInput): Promise<{ outEntry: StockLedgerEntry; inEntry: StockLedgerEntry }> =>
    ipcRenderer.invoke(IPC_CHANNELS.inventoryTransferStock, input),
  adjustItemStock: (input: AdjustItemStockInput): Promise<StockLedgerEntry> =>
    ipcRenderer.invoke(IPC_CHANNELS.inventoryAdjustStock, input),
  listCategories: (): Promise<Category[]> => ipcRenderer.invoke(IPC_CHANNELS.categoriesList),
  createCategory: (input: CreateCategoryInput): Promise<Category> =>
    ipcRenderer.invoke(IPC_CHANNELS.categoriesCreate, input),
  listUnits: (): Promise<Unit[]> => ipcRenderer.invoke(IPC_CHANNELS.unitsList),
  createUnit: (input: CreateUnitInput): Promise<Unit> => ipcRenderer.invoke(IPC_CHANNELS.unitsCreate, input),
  pickItemImage: (): Promise<{ dataUrl: string } | { cancelled: true }> =>
    ipcRenderer.invoke(IPC_CHANNELS.itemsPickImage),
  setItemImage: (itemId: string, imageBase64: string | null): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.itemsSetImage, itemId, imageBase64),
  getItemImage: (itemId: string): Promise<string | null> => ipcRenderer.invoke(IPC_CHANNELS.itemsGetImage, itemId),
  createSale: (input: CreateSaleInput & { amountReceived?: number }): Promise<Sale> =>
    ipcRenderer.invoke(IPC_CHANNELS.salesCreate, input),
  getSaleDetail: (saleId: string): Promise<SaleDetail | null> => ipcRenderer.invoke(IPC_CHANNELS.salesGetDetail, saleId),
  recordSalePayment: (input: RecordSalePaymentInput): Promise<Sale> =>
    ipcRenderer.invoke(IPC_CHANNELS.salesRecordPayment, input),
  voidSale: (saleId: string): Promise<Sale> => ipcRenderer.invoke(IPC_CHANNELS.salesVoid, saleId),
  createPurchase: (input: CreatePurchaseInput & { amountPaid?: number }): Promise<Purchase> =>
    ipcRenderer.invoke(IPC_CHANNELS.purchasesCreate, input),
  getPurchaseDetail: (purchaseId: string): Promise<PurchaseDetail | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.purchasesGetDetail, purchaseId),
  listAccounts: (): Promise<AccountWithBalance[]> => ipcRenderer.invoke(IPC_CHANNELS.accountsList),
  createAccount: (input: CreateAccountInput): Promise<Account> =>
    ipcRenderer.invoke(IPC_CHANNELS.accountsCreate, input),
  recordAccountTransaction: (input: RecordAccountTransactionInput): Promise<AccountLedgerEntry> =>
    ipcRenderer.invoke(IPC_CHANNELS.accountsRecordTransaction, input),
  updateBusinessProfile: (input: UpdateBusinessProfileInput): Promise<Business> =>
    ipcRenderer.invoke(IPC_CHANNELS.settingsUpdateProfile, input),
  backupNow: (): ReturnType<typeof backupNow> => ipcRenderer.invoke(IPC_CHANNELS.settingsBackupNow),
  restoreBackup: (): ReturnType<typeof restoreFromBackup> => ipcRenderer.invoke(IPC_CHANNELS.settingsRestoreBackup),
  getSaleReport: (
    dateStart: number,
    dateEnd: number,
    filters?: Omit<GetSaleReportInput, "businessId" | "dateStart" | "dateEnd">,
  ): Promise<SaleReportResult> => ipcRenderer.invoke(IPC_CHANNELS.reportsSale, dateStart, dateEnd, filters),
  getDayBook: (dateStart: number, dateEnd: number): Promise<DayBookRow[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.reportsDayBook, dateStart, dateEnd),
  getCashFlowReport: (accountId: string, dateStart: number, dateEnd: number): Promise<CashFlowReportResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.reportsCashFlow, accountId, dateStart, dateEnd),
  getPartyStatement: (partyId: string, dateStart: number, dateEnd: number): Promise<PartyStatementResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.reportsPartyStatement, partyId, dateStart, dateEnd),
  getStockSummary: (): Promise<StockSummaryResult> => ipcRenderer.invoke(IPC_CHANNELS.reportsStockSummary),
  listUsers: (): Promise<SafeUser[]> => ipcRenderer.invoke(IPC_CHANNELS.usersList),
  createUser: (input: CreateUserInput): Promise<SafeUser> => ipcRenderer.invoke(IPC_CHANNELS.usersCreate, input),
  verifyUserPin: (input: VerifyUserPinInput): Promise<SafeUser | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.usersVerifyPin, input),
  savePdfInvoice: (defaultFileName: string): Promise<string | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.invoiceSavePdf, defaultFileName),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.shellOpenExternal, url),
};

export type BusinessSuiteApi = typeof api;

contextBridge.exposeInMainWorld("api", api);
