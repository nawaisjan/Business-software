import { createRequire } from "node:module";
import type { Party, Item, Sale, Purchase, Account, AccountLedgerEntry, Business } from "@business-suite/db";
import type {
  AppContext,
  DashboardSummary,
  PartyWithBalance,
  ItemWithStock,
  AccountWithBalance,
  CreatePartyInput,
  CreateItemInput,
  CreateSaleInput,
  CreatePurchaseInput,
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
} from "@business-suite/core";
import { IPC_CHANNELS } from "./ipc-contract";
import type { backupNow, restoreFromBackup } from "./settings";

const require = createRequire(import.meta.url);
const { contextBridge, ipcRenderer } = require("electron") as typeof import("electron");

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
  listItems: (search?: string): Promise<ItemWithStock[]> => ipcRenderer.invoke(IPC_CHANNELS.itemsList, search),
  createItem: (input: CreateItemInput): Promise<Item> => ipcRenderer.invoke(IPC_CHANNELS.itemsCreate, input),
  getItemBySku: (sku: string): Promise<Item | null> => ipcRenderer.invoke(IPC_CHANNELS.itemsGetBySku, sku),
  assignItemSku: (itemId: string): Promise<Item> => ipcRenderer.invoke(IPC_CHANNELS.itemsAssignSku, itemId),
  bulkCreateItems: (rows: unknown[]): Promise<BulkCreateItemsResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.itemsBulkCreate, rows),
  bulkUpdateItems: (updates: BulkItemUpdate[]): Promise<number> =>
    ipcRenderer.invoke(IPC_CHANNELS.itemsBulkUpdate, updates),
  createSale: (input: CreateSaleInput & { amountReceived?: number }): Promise<Sale> =>
    ipcRenderer.invoke(IPC_CHANNELS.salesCreate, input),
  createPurchase: (input: CreatePurchaseInput & { amountPaid?: number }): Promise<Purchase> =>
    ipcRenderer.invoke(IPC_CHANNELS.purchasesCreate, input),
  listAccounts: (): Promise<AccountWithBalance[]> => ipcRenderer.invoke(IPC_CHANNELS.accountsList),
  createAccount: (input: CreateAccountInput): Promise<Account> =>
    ipcRenderer.invoke(IPC_CHANNELS.accountsCreate, input),
  recordAccountTransaction: (input: RecordAccountTransactionInput): Promise<AccountLedgerEntry> =>
    ipcRenderer.invoke(IPC_CHANNELS.accountsRecordTransaction, input),
  updateBusinessProfile: (input: UpdateBusinessProfileInput): Promise<Business> =>
    ipcRenderer.invoke(IPC_CHANNELS.settingsUpdateProfile, input),
  backupNow: (): ReturnType<typeof backupNow> => ipcRenderer.invoke(IPC_CHANNELS.settingsBackupNow),
  restoreBackup: (): ReturnType<typeof restoreFromBackup> => ipcRenderer.invoke(IPC_CHANNELS.settingsRestoreBackup),
  getSaleReport: (dateStart: number, dateEnd: number): Promise<SaleReportResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.reportsSale, dateStart, dateEnd),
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
