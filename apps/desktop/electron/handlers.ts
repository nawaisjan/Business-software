import { ipcMain, shell } from "electron";
import type { DbClient } from "@business-suite/db";
import {
  getOnboardingStatus,
  completeOnboarding,
  getDashboardSummary,
  listPartiesWithBalance,
  createParty,
  listItemsWithStock,
  getItemBySku,
  assignItemSku,
  createItem,
  bulkCreateItems,
  bulkUpdateItems,
  createSale,
  createPurchase,
  listAccountsWithBalance,
  createAccount,
  recordAccountTransaction,
  updateBusinessProfile,
  getSaleReport,
  getDayBook,
  getCashFlowReport,
  getPartyStatement,
  getStockSummary,
  listUsers,
  createUser,
  verifyUserPin,
  type AppContext,
  type CompleteOnboardingInput,
  type CreatePartyInput,
  type CreateItemInput,
  type CreateSaleInput,
  type CreatePurchaseInput,
  type CreateAccountInput,
  type RecordAccountTransactionInput,
  type UpdateBusinessProfileInput,
  type CreateUserInput,
  type VerifyUserPinInput,
  type BulkItemUpdate,
} from "@business-suite/core";
import { IPC_CHANNELS } from "./ipc-contract";
import { backupNow, restoreFromBackup } from "./settings";
import { printToPdfAndSave } from "./pdf";

function requireContext(ctx: AppContext | null): AppContext {
  if (!ctx) {
    throw new Error("Onboarding hasn't been completed yet — the renderer should never call this before then.");
  }
  return ctx;
}

/**
 * `ctx` starts out possibly null (first run, before onboarding) and is reassigned
 * once by the onboarding:complete handler. Every other handler reads the live
 * variable at call-time — via the same closure — so nothing here needs to be
 * re-registered when onboarding finishes.
 */
export async function registerIpcHandlers(db: DbClient) {
  let ctx: AppContext | null = await getOnboardingStatus(db);

  ipcMain.handle(IPC_CHANNELS.onboardingGetStatus, async () => ctx);

  ipcMain.handle(IPC_CHANNELS.onboardingComplete, async (_event, input: CompleteOnboardingInput) => {
    ctx = await completeOnboarding(db, input);
    return ctx;
  });

  ipcMain.handle(IPC_CHANNELS.dashboardSummary, async () => {
    const activeCtx = requireContext(ctx);
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const todayEnd = todayStart + 24 * 60 * 60 * 1000;
    return getDashboardSummary(db, { businessId: activeCtx.business.id, todayStart, todayEnd });
  });

  ipcMain.handle(IPC_CHANNELS.partiesList, async (_event, search?: string) => {
    return listPartiesWithBalance(db, { businessId: requireContext(ctx).business.id, search });
  });

  ipcMain.handle(IPC_CHANNELS.partiesCreate, async (_event, input: CreatePartyInput) => {
    return createParty(db, { businessId: requireContext(ctx).business.id }, input);
  });

  ipcMain.handle(IPC_CHANNELS.itemsList, async (_event, search?: string) => {
    return listItemsWithStock(db, { businessId: requireContext(ctx).business.id, search });
  });

  ipcMain.handle(IPC_CHANNELS.itemsGetBySku, async (_event, sku: string) => {
    return getItemBySku(db, { businessId: requireContext(ctx).business.id, sku });
  });

  ipcMain.handle(IPC_CHANNELS.itemsAssignSku, async (_event, itemId: string) => {
    return assignItemSku(db, { businessId: requireContext(ctx).business.id, itemId });
  });

  ipcMain.handle(IPC_CHANNELS.itemsCreate, async (_event, input: CreateItemInput) => {
    const activeCtx = requireContext(ctx);
    return createItem(db, { businessId: activeCtx.business.id, warehouseId: activeCtx.warehouseId }, input);
  });

  ipcMain.handle(IPC_CHANNELS.itemsBulkCreate, async (_event, rows: unknown[]) => {
    const activeCtx = requireContext(ctx);
    return bulkCreateItems(db, { businessId: activeCtx.business.id, warehouseId: activeCtx.warehouseId }, rows);
  });

  ipcMain.handle(IPC_CHANNELS.itemsBulkUpdate, async (_event, updates: BulkItemUpdate[]) => {
    const activeCtx = requireContext(ctx);
    return bulkUpdateItems(db, { businessId: activeCtx.business.id, warehouseId: activeCtx.warehouseId }, updates);
  });

  ipcMain.handle(
    IPC_CHANNELS.salesCreate,
    async (_event, input: CreateSaleInput & { amountReceived?: number }) => {
      const activeCtx = requireContext(ctx);
      const invoiceNumber = String(Date.now());
      return createSale(
        db,
        {
          businessId: activeCtx.business.id,
          branchId: activeCtx.branchId,
          warehouseId: activeCtx.warehouseId,
          invoiceNumber,
          amountReceived: input.amountReceived,
          receivingAccountId: activeCtx.cashAccountId,
        },
        input,
      );
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.purchasesCreate,
    async (_event, input: CreatePurchaseInput & { amountPaid?: number }) => {
      const activeCtx = requireContext(ctx);
      return createPurchase(
        db,
        {
          businessId: activeCtx.business.id,
          branchId: activeCtx.branchId,
          warehouseId: activeCtx.warehouseId,
          amountPaid: input.amountPaid,
          payingAccountId: activeCtx.cashAccountId,
        },
        input,
      );
    },
  );

  ipcMain.handle(IPC_CHANNELS.accountsList, async () => {
    return listAccountsWithBalance(db, { businessId: requireContext(ctx).business.id });
  });

  ipcMain.handle(IPC_CHANNELS.accountsCreate, async (_event, input: CreateAccountInput) => {
    const activeCtx = requireContext(ctx);
    return createAccount(db, { businessId: activeCtx.business.id, branchId: activeCtx.branchId }, input);
  });

  ipcMain.handle(
    IPC_CHANNELS.accountsRecordTransaction,
    async (_event, input: RecordAccountTransactionInput) => {
      return recordAccountTransaction(db, { businessId: requireContext(ctx).business.id }, input);
    },
  );

  ipcMain.handle(IPC_CHANNELS.settingsUpdateProfile, async (_event, input: UpdateBusinessProfileInput) => {
    const activeCtx = requireContext(ctx);
    const business = await updateBusinessProfile(db, activeCtx.business.id, input);
    ctx = { ...activeCtx, business };
    return business;
  });

  ipcMain.handle(IPC_CHANNELS.settingsBackupNow, async () => {
    requireContext(ctx);
    return backupNow(db);
  });

  ipcMain.handle(IPC_CHANNELS.settingsRestoreBackup, async () => {
    requireContext(ctx);
    return restoreFromBackup();
  });

  ipcMain.handle(IPC_CHANNELS.reportsSale, async (_event, dateStart: number, dateEnd: number) => {
    return getSaleReport(db, { businessId: requireContext(ctx).business.id, dateStart, dateEnd });
  });

  ipcMain.handle(IPC_CHANNELS.reportsDayBook, async (_event, dateStart: number, dateEnd: number) => {
    return getDayBook(db, { businessId: requireContext(ctx).business.id, dateStart, dateEnd });
  });

  ipcMain.handle(
    IPC_CHANNELS.reportsCashFlow,
    async (_event, accountId: string, dateStart: number, dateEnd: number) => {
      return getCashFlowReport(db, { businessId: requireContext(ctx).business.id, accountId, dateStart, dateEnd });
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.reportsPartyStatement,
    async (_event, partyId: string, dateStart: number, dateEnd: number) => {
      return getPartyStatement(db, { businessId: requireContext(ctx).business.id, partyId, dateStart, dateEnd });
    },
  );

  ipcMain.handle(IPC_CHANNELS.reportsStockSummary, async () => {
    return getStockSummary(db, requireContext(ctx).business.id);
  });

  ipcMain.handle(IPC_CHANNELS.usersList, async () => {
    return listUsers(db, requireContext(ctx).business.id);
  });

  ipcMain.handle(IPC_CHANNELS.usersCreate, async (_event, input: CreateUserInput) => {
    return createUser(db, { businessId: requireContext(ctx).business.id }, input);
  });

  ipcMain.handle(IPC_CHANNELS.usersVerifyPin, async (_event, input: VerifyUserPinInput) => {
    requireContext(ctx);
    return verifyUserPin(db, input);
  });

  ipcMain.handle(IPC_CHANNELS.invoiceSavePdf, async (event, defaultFileName: string) => {
    return printToPdfAndSave(event.sender, defaultFileName);
  });

  ipcMain.handle(IPC_CHANNELS.shellOpenExternal, async (_event, url: string) => {
    if (!/^https:\/\/(wa\.me|api\.whatsapp\.com)\//.test(url)) {
      throw new Error("Only WhatsApp share links may be opened from the renderer.");
    }
    return shell.openExternal(url);
  });
}
