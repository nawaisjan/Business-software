import { ipcMain, shell } from "electron";
import type { DbClient } from "@business-suite/db";
import {
  getDashboardSummary,
  listPartiesWithBalance,
  createParty,
  listItemsWithStock,
  createItem,
  createSale,
  listAccountsWithBalance,
  createAccount,
  recordAccountTransaction,
  type CreatePartyInput,
  type CreateItemInput,
  type CreateSaleInput,
  type CreateAccountInput,
  type RecordAccountTransactionInput,
} from "@business-suite/core";
import { IPC_CHANNELS } from "./ipc-contract";
import type { AppContext } from "./bootstrap";

export function registerIpcHandlers(db: DbClient, ctx: AppContext) {
  ipcMain.handle(IPC_CHANNELS.dashboardSummary, async () => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const todayEnd = todayStart + 24 * 60 * 60 * 1000;
    return getDashboardSummary(db, { businessId: ctx.business.id, todayStart, todayEnd });
  });

  ipcMain.handle(IPC_CHANNELS.partiesList, async (_event, search?: string) => {
    return listPartiesWithBalance(db, { businessId: ctx.business.id, search });
  });

  ipcMain.handle(IPC_CHANNELS.partiesCreate, async (_event, input: CreatePartyInput) => {
    return createParty(db, { businessId: ctx.business.id }, input);
  });

  ipcMain.handle(IPC_CHANNELS.itemsList, async (_event, search?: string) => {
    return listItemsWithStock(db, { businessId: ctx.business.id, search });
  });

  ipcMain.handle(IPC_CHANNELS.itemsCreate, async (_event, input: CreateItemInput) => {
    return createItem(db, { businessId: ctx.business.id, warehouseId: ctx.warehouseId }, input);
  });

  ipcMain.handle(
    IPC_CHANNELS.salesCreate,
    async (_event, input: CreateSaleInput & { amountReceived?: number }) => {
      const invoiceNumber = String(Date.now());
      return createSale(
        db,
        {
          businessId: ctx.business.id,
          branchId: ctx.branchId,
          warehouseId: ctx.warehouseId,
          invoiceNumber,
          amountReceived: input.amountReceived,
        },
        input,
      );
    },
  );

  ipcMain.handle(IPC_CHANNELS.accountsList, async () => {
    return listAccountsWithBalance(db, { businessId: ctx.business.id });
  });

  ipcMain.handle(IPC_CHANNELS.accountsCreate, async (_event, input: CreateAccountInput) => {
    return createAccount(db, { businessId: ctx.business.id, branchId: ctx.branchId }, input);
  });

  ipcMain.handle(
    IPC_CHANNELS.accountsRecordTransaction,
    async (_event, input: RecordAccountTransactionInput) => {
      return recordAccountTransaction(db, { businessId: ctx.business.id }, input);
    },
  );

  ipcMain.handle(IPC_CHANNELS.shellOpenExternal, async (_event, url: string) => {
    if (!/^https:\/\/(wa\.me|api\.whatsapp\.com)\//.test(url)) {
      throw new Error("Only WhatsApp share links may be opened from the renderer.");
    }
    return shell.openExternal(url);
  });
}
